import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import yazl from "yazl";

/**
 * C-68：录音转写的 Python 环境和模型做成可导入的包（asr-runtime / asr-model），
 * 导入后不用手写 userData/asr.json 就能用。
 */

const desktop = join(dirname(fileURLToPath(import.meta.url)), "..");
const packScript = new URL("../scripts/pack-asr.mjs", import.meta.url).href;
const PY_DIR = "cpython-3.11.13-windows-x86_64-none";

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});
function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), "room-asr-"));
  dirs.push(dir);
  return dir;
}
function put(path: string, content = "x"): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

/** 打包机上的源目录（假文件） */
function fakeSources(venvVersion = "3.11.9"): string {
  const source = temp();
  put(join(source, "pythons", PY_DIR, "python.exe"));
  put(join(source, "faster-whisper", "pyvenv.cfg"), `home = C:\\py\nversion = ${venvVersion}\n`);
  for (const name of ["faster_whisper", "ctranslate2", "av", "nvidia"]) {
    put(join(source, "faster-whisper", "Lib", "site-packages", name, "__init__.py"));
  }
  for (const name of ["model.bin", "config.json", "tokenizer.json"]) {
    put(join(source, "models", "faster-whisper-small", name));
  }
  return source;
}

interface PackScript {
  missingAsrSources(source: string): string[];
  stageAsrPacks(source: string, runtimeStage: string, modelStage: string): { dir: string; zipName: string }[];
}

async function zipDir(root: string): Promise<string> {
  const file = join(temp(), "pack.zip");
  const zip = new yazl.ZipFile();
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else zip.addFile(full, relative(root, full).split("\\").join("/"));
    }
  };
  walk(root);
  zip.end();
  await new Promise<void>((resolve, reject) => {
    zip.outputStream.pipe(createWriteStream(file)).on("close", resolve).on("error", reject);
  });
  return file;
}

async function importInto(local: string, zips: string[]) {
  const packsModule = await import("../src/main/packs");
  let next = "";
  const service = new packsModule.PacksService({
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [next] }) },
    installDir: temp(),
    resourcesPath: temp(),
    localAppData: local,
    registry: packsModule.PACK_REGISTRY,
    emit: () => undefined,
  });
  const results = [];
  for (const zip of zips) {
    next = zip;
    results.push(await service.import({ type: "packs.import", id: null, mode: "zip" }));
  }
  return { service, results };
}

async function builtZips(): Promise<string[]> {
  const script = (await import(packScript)) as PackScript;
  const stages = script.stageAsrPacks(fakeSources(), join(temp(), "rt"), join(temp(), "model"));
  return Promise.all(stages.map((stage) => zipDir(stage.dir)));
}

describe("录音转写包（C-68）", () => {
  it("打包脚本的产物能按 pack.json 自动识别导入，装到 评审室\\asr", async () => {
    const local = temp();
    const { service, results } = await importInto(local, await builtZips());
    assert.deepEqual(results.map((r) => [r.packId, r.error]), [["asr-runtime", null], ["asr-model", null]]);
    const state = Object.fromEntries(service.list().map((p) => [p.id, p.state]));
    assert.deepEqual(state, { "tts-runtime": "missing", "tts-model": "missing", "asr-runtime": "installed", "asr-model": "installed" });
    assert.ok(existsSync(join(local, "评审室", "asr", "python", "python.exe")));
    assert.ok(existsSync(join(local, "评审室", "asr", "models", "faster-whisper-small", "model.bin")));
    assert.ok(!existsSync(join(local, "评审室", "tts", "python")), "不能混进语音合成的目录");
  });

  it("已经装了语音合成的包时，导入转写包不覆盖它的 python / site-packages", async () => {
    const local = temp();
    put(join(local, "评审室", "tts", "python", "python.exe"), "tts-python");
    await importInto(local, await builtZips());
    assert.equal(readFileSync(join(local, "评审室", "tts", "python", "python.exe"), "utf8"), "tts-python");
  });

  it("导入后不写 asr.json 就能解析出转写配置，且盖过手写配置；手写的调参保留", async () => {
    const { resolveAsrConfig } = await import("../src/main/asr-paths");
    const local = temp();
    const userData = temp();
    const script = join(temp(), "transcribe.py");
    put(script);
    const input = {
      configFile: join(userData, "asr.json"),
      script,
      bundle: { execPath: join(temp(), "app.exe"), resourcesPath: temp(), localAppData: local },
    };
    assert.equal(resolveAsrConfig(input).config, null);
    assert.match(resolveAsrConfig(input).problem!, /扩展包/);

    await importInto(local, await builtZips());
    const base = join(local, "评审室", "asr");
    const found = resolveAsrConfig(input).config!;
    assert.equal(found.python, join(base, "python", "python.exe"));
    assert.equal(found.sitePackages, join(base, "site-packages"));
    assert.equal(found.modelDir, join(base, "models", "faster-whisper-small"));
    assert.equal(found.script, script);
    assert.equal(found.modelName, "faster-whisper-small");

    put(input.configFile, JSON.stringify({ python: script, modelDir: userData, computeType: "int8_float16" }));
    const merged = resolveAsrConfig(input).config!;
    assert.equal(merged.python, found.python);
    assert.equal(merged.computeType, "int8_float16");
  });

  it("只装了一半 / 版本不对：说清原因；有能用的 asr.json 就退回它", async () => {
    const { resolveAsrConfig, ASR_RUNTIME_VERSION } = await import("../src/main/asr-paths");
    const local = temp();
    const base = join(local, "评审室", "asr");
    put(join(base, "python", "python.exe"));
    put(join(base, "site-packages", "x"));
    put(join(base, "runtime.json"), JSON.stringify({ version: ASR_RUNTIME_VERSION }));
    const script = join(temp(), "transcribe.py");
    put(script);
    const input = {
      configFile: join(temp(), "asr.json"),
      script,
      bundle: { execPath: join(temp(), "app.exe"), resourcesPath: temp(), localAppData: local },
    };
    assert.match(resolveAsrConfig(input).problem!, /不完整/);
    put(join(base, "models", "faster-whisper-small", "model.json"), JSON.stringify({ version: "old" }));
    assert.match(resolveAsrConfig(input).problem!, /版本不对/);
    put(input.configFile, JSON.stringify({ python: script, modelDir: local }));
    assert.equal(resolveAsrConfig(input).config!.python, script);
  });

  it("运行中导入包：不用重启，下一次请求就用新配置", async () => {
    const { ReloadableTranscriber } = await import("../src/main/voice-transcriber");
    const script = join(temp(), "fake-sidecar.cjs");
    put(
      script,
      `require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
        const { id } = JSON.parse(line);
        console.log(JSON.stringify({ id, ok: true, durationMs: 1, text: [process.env.ROOM_SITE_PACKAGES, process.env.PYTHONPATH, process.env.PYTHONNOUSERSITE].join("|") }));
      });`,
    );
    let installed = false;
    const transcriber = new ReloadableTranscriber(() =>
      installed ? { python: process.execPath, script, modelDir: temp(), modelName: "faster-whisper-small", sitePackages: "SP" } : null,
    );
    try {
      assert.equal(transcriber.available(), false);
      await assert.rejects(transcriber.probe("x.wav"), /还没配好/);
      installed = true;
      assert.equal(transcriber.available(), true);
      assert.equal((await transcriber.transcribe("x.wav")).text, "SP|SP|1");
      assert.equal(transcriber.modelName, "faster-whisper-small");
    } finally {
      transcriber.dispose();
    }
  });

  it("VoiceService：转写器说自己不可用时，导入录音明确拒绝", async () => {
    const { VoiceService } = await import("../src/main/voice");
    const service = new VoiceService({
      db: undefined as never,
      store: { add: async () => assert.fail("不该落库") } as never,
      transcriber: { available: () => false, probe: async () => 1, transcribe: async () => assert.fail("不该转写"), dispose: () => undefined },
      emit: () => undefined,
    });
    await assert.rejects(service.import({ type: "chat.voice.import", format: "webm", data: "AAAA" } as never), /还没配好/);
  });

  const python = ["python3", "python"].find((name) => spawnSync(name, ["--version"]).status === 0);
  it("transcribe.py 认包里的 site-packages（含 .pth）", { skip: python === undefined }, () => {
    const site = temp();
    // 模块放在只有 .pth 指到的子目录里：只靠 PYTHONPATH 找不到
    put(join(site, "room-test.pth"), "vendored\n");
    put(join(site, "vendored", "ctranslate2.py"), "def get_cuda_device_count():\n    return 1\n");
    put(join(site, "vendored", "av.py"), "class _C:\n    duration = 2500000\n    def __enter__(self): return self\n    def __exit__(self, *a): return False\ndef open(path): return _C()\n");
    const result = spawnSync(python!, ["-S", "-c", "import site,sys,runpy; sys.argv=sys.argv[1:]; runpy.run_path(sys.argv[0], run_name='__main__')", join(desktop, "python", "transcribe.py"), "--model", "m"], {
      input: JSON.stringify({ id: 1, cmd: "probe", path: "x" }) + "\n",
      encoding: "utf8",
      env: { ...process.env, ROOM_SITE_PACKAGES: site, PYTHONPATH: site, PYTHONDONTWRITEBYTECODE: "1" },
      timeout: 30_000,
    });
    assert.deepEqual(JSON.parse(result.stdout.trim().split("\n").at(-1)!), { ok: true, durationMs: 2500, id: 1 }, result.stderr);
  });

  it("打包机缺东西 / venv 的 Python 版本和自带的不一致：打包前报出来", async () => {
    const script = (await import(packScript)) as PackScript;
    assert.deepEqual(script.missingAsrSources(fakeSources()), []);
    assert.match(script.missingAsrSources(fakeSources("3.12.1")).join("\n"), /3\.12\.1/);
    const source = fakeSources();
    rmSync(join(source, "faster-whisper", "Lib", "site-packages", "nvidia"), { recursive: true });
    assert.match(script.missingAsrSources(source).join("\n"), /nvidia/);
  });

  it("打包脚本和程序要求的版本一致", async () => {
    const paths = await import("../src/main/asr-paths");
    const script = (await import(packScript)) as PackScript;
    const [runtime, model] = script.stageAsrPacks(fakeSources(), join(temp(), "rt"), join(temp(), "model"));
    const version = (path: string): string => (JSON.parse(readFileSync(path, "utf8")) as { version: string }).version;
    assert.equal(version(join(runtime!.dir, "asr", "runtime.json")), paths.ASR_RUNTIME_VERSION);
    assert.equal(version(join(model!.dir, "asr", "models", "faster-whisper-small", "model.json")), paths.ASR_MODEL_VERSION);
    assert.match(readFileSync(join(desktop, "scripts", "pack.mjs"), "utf8"), /stageAsrPacks\(/);
  });
});
