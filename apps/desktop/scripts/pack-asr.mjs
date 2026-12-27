import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * 录音转写（faster-whisper）两个包的检查和暂存；pack.mjs 调用，不带副作用，测试可以直接 import。
 *
 * 源目录（和语音合成同一个根，默认 E:\AI\TTS）：
 *   pythons/cpython-3.11.13-windows-x86_64-none    base Python（和语音合成共用的那份可移植版）
 *   faster-whisper/Lib/site-packages               faster-whisper、ctranslate2、av、nvidia-*-cu12
 *   models/faster-whisper-small                    model.bin / config.json / tokenizer.json 等
 */
export const ASR_RUNTIME_VERSION = "1";
export const ASR_MODEL_VERSION = "faster-whisper-small";
const PYTHON_DIR = "cpython-3.11.13-windows-x86_64-none";
const PYTHON_SERIES = "3.11";

function sources(source) {
  return {
    python: join(source, "pythons", PYTHON_DIR),
    venv: join(source, "faster-whisper"),
    sitePackages: join(source, "faster-whisper", "Lib", "site-packages"),
    model: join(source, "models", "faster-whisper-small"),
  };
}

/** 打包前的检查：返回缺的东西 / 不能打的原因，空数组 = 可以打 */
export function missingAsrSources(source) {
  const from = sources(source);
  const problems = [
    join(from.python, "python.exe"),
    ...["faster_whisper", "ctranslate2", "av", "nvidia"].map((name) => join(from.sitePackages, name)),
    ...["model.bin", "config.json", "tokenizer.json"].map((name) => join(from.model, name)),
  ].filter((path) => !existsSync(path));

  // site-packages 里是按版本编译的扩展，和包里带的 Python 版本不一致时装到别的电脑上起不来
  const cfg = join(from.venv, "pyvenv.cfg");
  if (existsSync(cfg)) {
    const version = /^\s*version(?:_info)?\s*=\s*(\S+)/m.exec(readFileSync(cfg, "utf8"))?.[1];
    if (version !== undefined && version !== PYTHON_SERIES && !version.startsWith(PYTHON_SERIES + ".")) {
      problems.push(
        `${from.venv} 是用 Python ${version} 建的，包里带的是 ${PYTHON_SERIES}；请用 ${join(from.python, "python.exe")} -m venv 重建并装依赖`,
      );
    }
  }
  return problems;
}

function writeJson(path, value) {
  writeFileSync(path, JSON.stringify(value) + "\n");
}

/** 暂存成两个待压缩的目录，根下是 asr/...；返回 [{dir, zipName}] */
export function stageAsrPacks(source, runtimeStage, modelStage) {
  const from = sources(source);
  rmSync(runtimeStage, { recursive: true, force: true });
  rmSync(modelStage, { recursive: true, force: true });

  const runtime = join(runtimeStage, "asr");
  mkdirSync(runtime, { recursive: true });
  cpSync(from.python, join(runtime, "python"), { recursive: true });
  cpSync(from.sitePackages, join(runtime, "site-packages"), { recursive: true });
  writeJson(join(runtime, "runtime.json"), { version: ASR_RUNTIME_VERSION });
  writeJson(join(runtime, "pack.json"), { id: "asr-runtime", version: ASR_RUNTIME_VERSION });

  const model = join(modelStage, "asr");
  const modelDir = join(model, "models", "faster-whisper-small");
  mkdirSync(modelDir, { recursive: true });
  cpSync(from.model, modelDir, { recursive: true });
  writeJson(join(modelDir, "model.json"), { version: ASR_MODEL_VERSION });
  writeJson(join(model, "pack.json"), { id: "asr-model", version: ASR_MODEL_VERSION });

  return [
    { dir: runtimeStage, zipName: "asr-runtime-" + ASR_RUNTIME_VERSION + ".zip" },
    { dir: modelStage, zipName: "asr-model-faster-whisper-small.zip" },
  ];
}
