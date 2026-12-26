import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { loadAsrConfigFile, type AsrConfig } from "./voice-transcriber";

/**
 * 录音转写包（asr-runtime / asr-model）的定位与版本，做法同语音合成（tts-paths.ts）。
 *
 * 导入后是 `asr/{python,site-packages,models/faster-whisper-small,runtime.json}`；
 * transcribe.py 跟程序本体走（`<resources>/python/transcribe.py`），不在包里。
 *
 * 查找顺序（第一个「完整」的生效）：<安装目录>/asr → <LOCALAPPDATA>/评审室/asr → <resources>/asr
 * 版本号要和 scripts/pack-asr.mjs 一致。
 */
export const ASR_RUNTIME_VERSION = "1";
export const ASR_MODEL_VERSION = "faster-whisper-small";

export interface AsrBundleInput {
  execPath: string;
  resourcesPath: string;
  localAppData: string | undefined;
}

export interface AsrBundle {
  python: string;
  sitePackages: string;
  modelDir: string;
}

function readVersion(path: string): string | null {
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as { version?: unknown };
    return typeof raw.version === "string" ? raw.version : null;
  } catch {
    return null;
  }
}

/** bundle = null 且 reason = null 表示根本没装包 */
export function findAsrBundle(input: AsrBundleInput): { bundle: AsrBundle | null; reason: string | null } {
  const candidates = [join(dirname(input.execPath), "asr")];
  if (input.localAppData !== undefined && input.localAppData !== "") candidates.push(join(input.localAppData, "评审室", "asr"));
  candidates.push(join(input.resourcesPath, "asr"));

  let incomplete: string | null = null;
  for (const base of candidates) {
    const bundle: AsrBundle = {
      python: join(base, "python", "python.exe"),
      sitePackages: join(base, "site-packages"),
      modelDir: join(base, "models", "faster-whisper-small"),
    };
    const missing = Object.values(bundle).filter((path) => !existsSync(path));
    if (missing.length === 3) continue;
    const runtimeVersion = readVersion(join(base, "runtime.json"));
    const modelVersion = readVersion(join(bundle.modelDir, "model.json"));
    if (missing.length > 0 || runtimeVersion === null || modelVersion === null) {
      incomplete ??= "录音转写包不完整（" + base + "），把 asr-runtime 和 asr-model 两个 zip 都导入一遍";
      continue;
    }
    if (runtimeVersion !== ASR_RUNTIME_VERSION || modelVersion !== ASR_MODEL_VERSION) {
      return {
        bundle: null,
        reason:
          `录音转写包版本不对（runtime=${runtimeVersion}，model=${modelVersion}；` +
          `需要 runtime=${ASR_RUNTIME_VERSION}，model=${ASR_MODEL_VERSION}），重新导入对应的 zip`,
      };
    }
    return { bundle, reason: null };
  }
  return { bundle: null, reason: incomplete };
}

/**
 * 实际用哪份转写配置：导入的包优先（asr.json 能用时只取它的调参项），没有包才用手写的 asr.json。
 * bundle = null（开发态）时只看 asr.json。
 */
export function resolveAsrConfig(input: {
  configFile: string;
  script: string;
  bundle: AsrBundleInput | null;
}): { config: AsrConfig | null; problem: string | null } {
  const manual = loadAsrConfigFile(input.configFile, input.script);
  const found = input.bundle === null ? null : findAsrBundle(input.bundle);
  if (found?.bundle != null) {
    const tuning = manual.config;
    return {
      config: {
        ...found.bundle,
        script: input.script,
        modelName: "faster-whisper-small",
        device: tuning?.device ?? "auto",
        computeType: tuning?.computeType,
        transcribeTimeoutMs: tuning?.transcribeTimeoutMs,
        idleMs: tuning?.idleMs,
      },
      problem: null,
    };
  }
  if (manual.config !== null) return manual;
  return {
    config: null,
    problem: found?.reason ?? `录音转写还没装：在「设置 › 扩展包」里导入 asr-runtime 和 asr-model（${manual.problem}）`,
  };
}
