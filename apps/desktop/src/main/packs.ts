import {
  copyFileSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import yauzl from "yauzl";
import type { CommandRequest, ControlEvent, PackErrorCode, PackId, PackProgress, PackStatus, Packs } from "@room/schemas";
import { ASR_MODEL_VERSION, ASR_RUNTIME_VERSION } from "./asr-paths";
import { TTS_MODEL_VERSION, TTS_RUNTIME_VERSION } from "./tts-paths";

/**
 * 包的应用内导入（#209，契约 #214）。
 *
 * - packs.list：按登记表扫描安装目录 / LOCALAPPDATA / resources 下的 tts、asr 目录，报 installed / missing / incomplete / version_mismatch。
 * - packs.import：main 弹选择框；zip 或文件夹 → 暂存到 staging → 读 pack.json 认包 → 校验必需项和版本 → 原子移动到 tts 或 asr 目录。
 * - 进度与结果走 packs.updated；失败给原因码，不抛原始异常。
 *
 * 包目录布局：zip 根（或它下面一层 tts/、asr/）里放 pack.json {id, version} 和包内容：
 *   tts-runtime: python/ site-packages/ index-tts/ runtime.json
 *   tts-model:   models/IndexTTS-2/（含 model.json）
 *   asr-runtime: python/ site-packages/ runtime.json
 *   asr-model:   models/faster-whisper-small/（含 model.json）
 * 语音合成装到 tts/，录音转写装到 asr/（两边都有 python/ 和 site-packages/，不能混放）。
 */
export interface PackDefinition {
  id: PackId;
  /** 装在哪个目录（评审室\<dir>），也是 zip 里可以多套的那一层 */
  dir: "tts" | "asr";
  label: string;
  description: string;
  expectedVersion: string | null;
  required: readonly string[];
  versionFile: string;
}

const TTS_PACKS: readonly PackDefinition[] = [
  {
    id: "tts-runtime",
    dir: "tts",
    label: "语音运行环境",
    description: "语音合成用的 Python、依赖和 IndexTTS2 代码",
    expectedVersion: TTS_RUNTIME_VERSION,
    required: ["python", "site-packages", "index-tts"],
    versionFile: "runtime.json",
  },
  {
    id: "tts-model",
    dir: "tts",
    label: "语音模型",
    description: "语音合成的 IndexTTS2 模型文件",
    expectedVersion: TTS_MODEL_VERSION,
    required: [join("models", "IndexTTS-2")],
    versionFile: join("models", "IndexTTS-2", "model.json"),
  },
];

/** 应用的包登记表（index.ts 传给 PacksService） */
export const PACK_REGISTRY: readonly PackDefinition[] = [
  ...TTS_PACKS,
  {
    id: "asr-runtime",
    dir: "asr",
    label: "录音转写运行环境",
    description: "把录音转成文字用的 Python 和依赖（需要 NVIDIA 显卡）",
    expectedVersion: ASR_RUNTIME_VERSION,
    required: ["python", "site-packages"],
    versionFile: "runtime.json",
  },
  {
    id: "asr-model",
    dir: "asr",
    label: "录音转写模型",
    description: "faster-whisper small 模型文件",
    expectedVersion: ASR_MODEL_VERSION,
    required: [join("models", "faster-whisper-small")],
    versionFile: join("models", "faster-whisper-small", "model.json"),
  },
];

export interface PackDialog {
  showOpenDialog(options: {
    title: string;
    properties: readonly ("openFile" | "openDirectory")[];
    filters?: readonly { name: string; extensions: readonly string[] }[];
  }): Promise<{ canceled: boolean; filePaths: string[] }>;
}

export interface PacksServiceDeps {
  dialog: PackDialog;
  installDir: string;
  resourcesPath: string;
  localAppData: string | undefined;
  emit: (event: ControlEvent) => void;
  /** 覆盖装好的文件前调：停掉占着这个目录的后台进程（#319） */
  release?: (dir: PackDefinition["dir"]) => Promise<void>;
  /** 不给时只登记语音合成的两个包；应用传 PACK_REGISTRY */
  registry?: readonly PackDefinition[];
}

class PackImportError extends Error {
  constructor(
    readonly code: PackErrorCode,
    readonly packId: PackId | null,
    message: string,
  ) {
    super(message);
    this.name = "PackImportError";
  }
}

const REPORT_INTERVAL_MS = 150;
const ZIP_PREFIXES = ["tts/", "asr/"];

function readVersionFile(path: string): string | null {
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as { version?: unknown };
    return typeof raw.version === "string" ? raw.version : null;
  } catch {
    return null;
  }
}

function readManifest(path: string): { id?: string; version?: string } | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as { id?: string; version?: string };
  } catch {
    return null;
  }
}

function copyTree(source: string, destination: string, onBytes: (bytes: number) => void): void {
  const info = statSync(source);
  if (info.isDirectory()) {
    mkdirSync(destination, { recursive: true });
    for (const name of readdirSync(source)) copyTree(join(source, name), join(destination, name), onBytes);
    return;
  }
  mkdirSync(dirname(destination), { recursive: true });
  // 不能用 readFileSync：模型权重很容易 >2 GiB（Node 会抛 ERR_FS_FILE_TOO_LARGE）
  copyFileSync(source, destination);
  onBytes(info.size);
}

function openZip(file: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true, autoClose: true }, (error, zip) => {
      if (error !== null || zip === undefined) reject(error ?? new Error("zip open failed"));
      else resolve(zip);
    });
  });
}

export class PacksService {
  #busy = false;
  #lastReport = 0;
  readonly #progress = new Map<PackId, PackProgress>();

  readonly #registry: readonly PackDefinition[];

  constructor(private readonly deps: PacksServiceDeps) {
    this.#registry = deps.registry ?? TTS_PACKS;
  }

  list(): Packs {
    return this.#registry.map((definition) => this.#status(definition));
  }

  readonly #targets = new Map<PackDefinition["dir"], string>();

  /**
   * 安装目录：优先 %LOCALAPPDATA%\评审室\<dir>；这个位置写不了（受限令牌 / 安全软件）就退到 exe 旁边。
   * findTtsBundle / findAsrBundle 本来就会先找 exe 旁边，所以退回去也能用上。
   */
  #targetBase(dir: PackDefinition["dir"]): string {
    const known = this.#targets.get(dir);
    if (known !== undefined) return known;
    const preferred = this.#preferredBase(dir);
    for (const candidate of [preferred, this.#installDirBase(dir)]) {
      try {
        mkdirSync(candidate, { recursive: true });
        const probe = join(candidate, ".write-test");
        writeFileSync(probe, "1");
        rmSync(probe, { force: true });
        this.#targets.set(dir, candidate);
        return candidate;
      } catch {
        // 换下一个
      }
    }
    this.#targets.set(dir, preferred);
    return preferred;
  }

  #installDirBase(dir: PackDefinition["dir"]): string {
    return join(this.deps.installDir, dir);
  }

  /** 首选位置：只读查询用这个，不建目录、不探测 */
  #preferredBase(dir: PackDefinition["dir"]): string {
    return this.deps.localAppData !== undefined && this.deps.localAppData !== ""
      ? join(this.deps.localAppData, "评审室", dir)
      : this.#installDirBase(dir);
  }

  #bases(dir: PackDefinition["dir"]): string[] {
    const bases = [this.#installDirBase(dir), this.#preferredBase(dir), join(this.deps.resourcesPath, dir)];
    return bases.filter((base, index) => bases.indexOf(base) === index);
  }

  /**
   * 同一个 dir 的包按同一个 base 判断：和 findTtsBundle / findAsrBundle 的搜索顺序一致。
   * 运行环境和模型分在两个目录时，只认第一个有内容的 base，另一个包显示「没装」——和真正朗读时的结果一致。
   */
  #sharedBase(dir: PackDefinition["dir"]): string | null {
    for (const base of this.#bases(dir)) {
      const any = this.#registry.some(
        (definition) =>
          definition.dir === dir &&
          (definition.required.some((item) => existsSync(join(base, item))) ||
            existsSync(join(base, definition.versionFile))),
      );
      if (any) return base;
    }
    return null;
  }

  #status(definition: PackDefinition): PackStatus {
    const base = this.#sharedBase(definition.dir);
    const progress = this.#progress.get(definition.id) ?? null;
    if (base === null) {
      return {
        id: definition.id,
        label: definition.label,
        description: definition.description,
        state: "missing",
        version: null,
        expectedVersion: definition.expectedVersion,
        path: null,
        missing: [],
        totalBytes: null,
        progress,
      };
    }
    const anyPresent =
      definition.required.some((item) => existsSync(join(base, item))) || existsSync(join(base, definition.versionFile));
    if (!anyPresent) {
      return {
        id: definition.id,
        label: definition.label,
        description: definition.description,
        state: "missing",
        version: null,
        expectedVersion: definition.expectedVersion,
        path: null,
        missing: [],
        totalBytes: null,
        progress,
      };
    }
    const missing = definition.required.filter((item) => !existsSync(join(base, item)));
    const version = readVersionFile(join(base, definition.versionFile));
    const state: PackStatus["state"] =
      missing.length > 0
        ? "incomplete"
        : version === null
          ? "incomplete"
          : definition.expectedVersion !== null && version !== definition.expectedVersion
            ? "version_mismatch"
            : "installed";
    return {
      id: definition.id,
      label: definition.label,
      description: definition.description,
      state,
      version,
      expectedVersion: definition.expectedVersion,
      path: base,
      missing: missing.length > 0 ? missing : version === null ? [definition.versionFile] : [],
      totalBytes: null,
      progress,
    };
  }

  async import(command: CommandRequest<"packs.import">): Promise<{
    cancelled: boolean;
    packId: PackId | null;
    error: PackErrorCode | null;
    packs: Packs;
  }> {
    if (this.#busy) {
      return { cancelled: false, packId: command.id, error: "PACK_BUSY", packs: this.list() };
    }
    this.#busy = true;
    let stagingRoot: string | null = null;
    try {
      const picked = await this.deps.dialog.showOpenDialog({
        title: command.mode === "zip" ? "选择包（zip）" : "选择包（文件夹）",
        properties: command.mode === "zip" ? ["openFile"] : ["openDirectory"],
        ...(command.mode === "zip" ? { filters: [{ name: "zip", extensions: ["zip"] }] } : {}),
      });
      const source = picked.filePaths[0];
      if (picked.canceled || source === undefined) {
        return { cancelled: true, packId: null, error: null, packs: this.list() };
      }
      const staged = command.mode === "zip" ? await this.#stageZip(source, command.id) : this.#stageFolder(source, command.id);
      stagingRoot = staged.root;
      const definition = staged.definition;
      this.#progress.set(definition.id, { phase: "checking", doneBytes: staged.bytes, totalBytes: staged.bytes, error: null });
      this.#publish();
      this.#validate(definition, staged.root);
      await this.deps.release?.(definition.dir);
      this.#install(staged.root, this.#targetBase(definition.dir));
      this.#progress.delete(definition.id);
      this.#publish();
      return { cancelled: false, packId: definition.id, error: null, packs: this.list() };
    } catch (error) {
      const code: PackErrorCode =
        error instanceof PackImportError ? error.code : (error as { code?: string }).code === "ENOSPC" ? "PACK_NO_SPACE" : "PACK_ARCHIVE_INVALID";
      const packId = error instanceof PackImportError ? error.packId : command.id;
      if (!(error instanceof PackImportError)) {
        // 只记错误代号：原始 message 带本机路径
        const cause = (error as { code?: string }).code;
        const hint = cause === "EBUSY" || cause === "EPERM" ? "：装好的文件可能正被占用，重启应用后再导一次" : "";
        console.warn(`[packs] 导入失败（${cause ?? "无错误代号"}）${hint}`);
      }
      if (packId !== null) this.#progress.set(packId, { phase: "failed", doneBytes: 0, totalBytes: null, error: code });
      this.#publish();
      return { cancelled: false, packId, error: code, packs: this.list() };
    } finally {
      if (stagingRoot !== null) rmSync(stagingRoot, { recursive: true, force: true });
      this.#busy = false;
    }
  }

  #publish(): void {
    this.deps.emit({ type: "packs.updated", packs: this.list() });
  }

  #definitionById(id: PackId | null): PackDefinition {
    if (id === null) throw new PackImportError("PACK_UNKNOWN", null, "没有指定包");
    const found = this.#registry.find((item) => item.id === id);
    if (found === undefined) throw new PackImportError("PACK_UNKNOWN", null, "未知的包 id");
    return found;
  }

  #manifestOf(staging: string, requested: PackId | null): PackDefinition {
    const manifestPath = join(staging, "pack.json");
    const manifest = existsSync(manifestPath) ? readManifest(manifestPath) : null;
    const id = manifest?.id ?? null;
    if (requested === null && id === null) {
      throw new PackImportError("PACK_UNKNOWN", null, "压缩包里没有 pack.json，认不出是哪个包");
    }
    if (id !== null && requested !== null && id !== requested) {
      throw new PackImportError("PACK_UNKNOWN", id as PackId, "压缩包里的包和选的不一致");
    }
    return this.#definitionById((requested ?? id) as PackId);
  }

  async #stageZip(source: string, requested: PackId | null): Promise<{ definition: PackDefinition; root: string; bytes: number }> {
    const staging = this.#stagingDir();
    let bytes = 0;
    try {
      const zip = await openZip(source);
      await new Promise<void>((done, reject) => {
        zip.on("entry", (entry: yauzl.Entry) => {
          if (entry.fileName.endsWith("/")) {
            zip.readEntry();
            return;
          }
          const prefix = ZIP_PREFIXES.find((item) => entry.fileName.startsWith(item));
          const name = prefix === undefined ? entry.fileName : entry.fileName.slice(prefix.length);
          const destination = name === "" ? staging : resolve(staging, name);
          if (name === "" || (destination !== staging && !destination.startsWith(staging + sep))) {
            reject(new PackImportError("PACK_ARCHIVE_INVALID", requested, "压缩包里有不安全的路径"));
            return;
          }
          mkdirSync(dirname(destination), { recursive: true });
          zip.openReadStream(entry, (error, stream) => {
            if (error !== null || stream === undefined) {
              reject(error ?? new Error("zip read failed"));
              return;
            }
            const out = createWriteStream(destination);
            stream.on("data", (chunk: Buffer) => {
              bytes += chunk.byteLength;
              this.#report(requested, bytes);
            });
            stream.on("error", reject);
            out.on("error", reject);
            out.on("close", () => zip.readEntry());
            stream.pipe(out);
          });
        });
        zip.on("end", done);
        zip.on("error", reject);
        zip.readEntry();
      });
      const definition = this.#manifestOf(staging, requested);
      return { definition, root: staging, bytes };
    } catch (error) {
      rmSync(staging, { recursive: true, force: true });
      throw error;
    }
  }

  #stageFolder(source: string, requested: PackId | null): { definition: PackDefinition; root: string; bytes: number } {
    const nested = ZIP_PREFIXES.map((prefix) => join(source, prefix.slice(0, -1))).find((dir) => existsSync(join(dir, "pack.json")));
    const root = existsSync(join(source, "pack.json")) ? source : (nested ?? source);
    const definition = this.#manifestOf(root, requested);
    const staging = this.#stagingDir();
    let bytes = 0;
    for (const name of readdirSync(root)) {
      if (name === "pack.json") continue;
      copyTree(join(root, name), join(staging, name), (count) => {
        bytes += count;
        this.#report(definition.id, bytes);
      });
    }
    return { definition, root: staging, bytes };
  }

  #report(id: PackId | null, doneBytes: number): void {
    if (id === null) return;
    const now = Date.now();
    this.#progress.set(id, { phase: "extracting", doneBytes, totalBytes: null, error: null });
    if (now - this.#lastReport < REPORT_INTERVAL_MS) return;
    this.#lastReport = now;
    this.#publish();
  }

  /** 解压前还不知道是哪个包，暂存放在第一个目录里；跨盘时 #install 会退回逐个复制 */
  #stagingDir(): string {
    const base = this.#targetBase("tts");
    const staging = join(base, ".staging-" + Date.now());
    rmSync(staging, { recursive: true, force: true });
    mkdirSync(staging, { recursive: true });
    return staging;
  }

  #validate(definition: PackDefinition, root: string): void {
    const missing = definition.required.filter((item) => !existsSync(join(root, item)));
    if (missing.length > 0) throw new PackImportError("PACK_INCOMPLETE", definition.id, "包不完整：" + missing.join("、"));
    const version = readVersionFile(join(root, definition.versionFile));
    if (version === null) throw new PackImportError("PACK_INCOMPLETE", definition.id, "缺少版本文件 " + definition.versionFile);
    if (definition.expectedVersion !== null && version !== definition.expectedVersion) {
      throw new PackImportError("PACK_VERSION_MISMATCH", definition.id, "版本不对：" + version);
    }
  }

  /** 逐项「旧 → .bak → 新 → 删 .bak」；失败把 .bak 改回去，不把用户原来能用的包弄丢 */
  #install(root: string, base: string): void {
    mkdirSync(base, { recursive: true });
    for (const name of readdirSync(root)) {
      if (name === "pack.json") continue;
      const destination = join(base, name);
      const backup = destination + ".bak-" + Date.now();
      const hadOld = existsSync(destination);
      if (hadOld) renameSync(destination, backup);
      try {
        try {
          renameSync(join(root, name), destination);
        } catch {
          copyTree(join(root, name), destination, () => undefined);
          rmSync(join(root, name), { recursive: true, force: true });
        }
        if (hadOld) rmSync(backup, { recursive: true, force: true });
      } catch (error) {
        rmSync(destination, { recursive: true, force: true });
        if (hadOld) renameSync(backup, destination);
        throw error;
      }
    }
    rmSync(root, { recursive: true, force: true });
  }
}
