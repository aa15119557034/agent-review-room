import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { PacksService } from "../src/main/packs";
import { TtsRunner } from "../src/main/tts";
import { SidecarTranscriber } from "../src/main/voice-transcriber";

/** issue #319：换包前先停掉占着文件的空闲后台进程 */
const dirs: string[] = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), "room-release-"));
  dirs.push(dir);
  return dir;
}

function write(path: string, content: string): void {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, content);
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** 冒充 transcribe.py：回自己的 pid（放在 durationMs 里）；路径是 hang 时不回 */
function fakeSidecar(): SidecarTranscriber {
  const script = join(temp(), "sidecar.cjs");
  writeFileSync(
    script,
    `require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const request = JSON.parse(line);
  if (request.path !== "hang") console.log(JSON.stringify({ id: request.id, ok: true, durationMs: process.pid }));
});`,
  );
  return new SidecarTranscriber({ python: process.execPath, script, modelDir: temp(), modelName: "fake" });
}

describe("换包前释放占用（#319）", () => {
  it("覆盖之前调 release(dir)，这时旧文件还原样在；校验不过的包不调", async () => {
    const local = temp();
    const installed = join(local, "评审室", "asr", "models", "faster-whisper-small", "model.json");
    write(installed, JSON.stringify({ version: "old" }));
    const pack = (version: string): string => {
      const source = temp();
      write(join(source, "pack.json"), JSON.stringify({ id: "asr-model", version }));
      write(join(source, "models", "faster-whisper-small", "model.json"), JSON.stringify({ version }));
      return source;
    };
    let source = pack("wrong");
    const calls: [string, string][] = [];
    const service = new PacksService({
      dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [source] }) },
      installDir: temp(),
      resourcesPath: temp(),
      localAppData: local,
      emit: () => undefined,
      release: async (dir) => {
        calls.push([dir, readFileSync(installed, "utf8")]);
      },
      registry: [
        {
          id: "asr-model",
          dir: "asr",
          label: "模型",
          description: "",
          expectedVersion: "new",
          required: [join("models", "faster-whisper-small")],
          versionFile: join("models", "faster-whisper-small", "model.json"),
        },
      ],
    });
    const bad = await service.import({ type: "packs.import", id: null, mode: "folder" });
    assert.equal(bad.error, "PACK_VERSION_MISMATCH");
    assert.deepEqual(calls, []);
    source = pack("new");
    const good = await service.import({ type: "packs.import", id: null, mode: "folder" });
    assert.equal(good.error, null);
    assert.deepEqual(calls, [["asr", JSON.stringify({ version: "old" })]]);
    assert.ok(existsSync(installed));
    assert.equal(readFileSync(installed, "utf8"), JSON.stringify({ version: "new" }));
  });

  it("转写 sidecar：空闲的停掉并等它退出，下次请求重新起", async () => {
    const sidecar = fakeSidecar();
    const first = await sidecar.probe("a");
    assert.ok(alive(first));
    await sidecar.release();
    assert.equal(alive(first), false);
    assert.notEqual(await sidecar.probe("a"), first);
    sidecar.dispose();
  });

  it("转写 sidecar：手头有请求时不停", async () => {
    const sidecar = fakeSidecar();
    const pid = await sidecar.probe("a");
    const pending = sidecar.probe("hang");
    const rejected = assert.rejects(pending, /转写进程已关闭/);
    await sidecar.release();
    assert.ok(alive(pid));
    sidecar.dispose();
    await rejected;
  });

  it("语音合成：空闲的引擎进程停掉，下次合成重新起", async () => {
    const script = join(__dirname, "fixtures", "tts-ok.mjs");
    const runner = new TtsRunner({
      engine: "indextts2",
      engineVersion: "test",
      python: process.execPath,
      script,
      modelDir: temp(),
      tempDir: temp(),
      voices: [],
    });
    const synth = () =>
      runner.synthesize({ text: "好", voice: { id: "v" as never, displayName: "v", source: "preset" }, speed: 1, signal: new AbortController().signal });
    await runner.release(); // 还没起进程：什么也不做
    await synth();
    await runner.release();
    await synth();
    await runner.release();
    runner.dispose();
  });
});
