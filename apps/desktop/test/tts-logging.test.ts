import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { TtsRunner, type TtsConfig } from "../src/main/tts";

/** 语音引擎（第三方）打印的内容默认不能进日志文件：里面可能就是正在朗读的文字 */

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const tempDir = mkdtempSync(join(tmpdir(), "room-tts-log-"));
after(() => rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));

const voice = { id: "xiaoyu", displayName: "小雨", source: "reference", refAudio: "ref.wav" } as const;
// 用 node 冒充 python：一样是起一个子进程说行协议
const config: TtsConfig = {
  engine: "indextts2",
  engineVersion: "fake-1",
  python: process.execPath,
  script: join(fixtures, "tts-noisy.mjs"),
  modelDir: fixtures,
  voices: [voice],
  tempDir,
};

/** 起一次合成，把期间的 console.warn（也就是日志文件里那一份）收回来 */
async function warningsOfOneSynth(debug: string | undefined): Promise<string> {
  const seen: string[] = [];
  const original = console.warn;
  const previous = process.env["ROOM_TTS_DEBUG"];
  if (debug === undefined) delete process.env["ROOM_TTS_DEBUG"];
  else process.env["ROOM_TTS_DEBUG"] = debug;
  console.warn = (...args: unknown[]) => void seen.push(args.map(String).join(" "));
  const runner = new TtsRunner(config);
  try {
    await runner.synthesize({ text: "你好", voice: voice as never, speed: 1, signal: new AbortController().signal });
    // stderr 是另一路 pipe，等它送到
    for (let i = 0; i < 100 && !seen.some((line) => /引擎日志|ENGINE-STDERR/.test(line)); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  } finally {
    runner.dispose();
    console.warn = original;
    if (previous === undefined) delete process.env["ROOM_TTS_DEBUG"];
    else process.env["ROOM_TTS_DEBUG"] = previous;
  }
  return seen.join("\n");
}

describe("语音引擎的输出不进日志", () => {
  it("默认只记行数、字节数和长度：stderr、认不出的行、对不上号的回应都不带原文", async () => {
    const text = await warningsOfOneSynth(undefined);
    assert.match(text, /\[tts\] 引擎日志 \d+ 行 \/ \d+ 字节/);
    assert.match(text, /看不懂的一行输出：\d+ 字/);
    assert.match(text, /收到不认识的回应：\d+ 字/);
    assert.doesNotMatch(text, /ENGINE-|loading model/);
  });

  it("ROOM_TTS_DEBUG=1 才原样记（排查用）", async () => {
    const text = await warningsOfOneSynth("1");
    assert.match(text, /ENGINE-STDERR-TEXT/);
    assert.match(text, /ENGINE-PLAIN-TEXT/);
    assert.match(text, /ENGINE-REPLY-TEXT/);
  });

  it("ROOM_TTS_DEBUG 是别的值时不算打开", async () => {
    assert.doesNotMatch(await warningsOfOneSynth("true"), /ENGINE-/);
  });
});
