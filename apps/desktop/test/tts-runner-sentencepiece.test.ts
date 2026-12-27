import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";

/**
 * SentencePiece 打不开含中文的 bpe.model。这里用假的 sentencepiece 模拟「C++ 只认 ASCII」，
 * 调用关系照 0.2.1 的 Python 层：构造 → Init → Load → LoadFromFile，load / load_from_file 是指着原函数的别名。
 */
const python = ["python3", "python"].find((name) => spawnSync(name, ["--version"]).status === 0);
const runner = join(__dirname, "..", "tts", "runner.py");
const root = mkdtempSync(join(tmpdir(), "room-runner-spm-"));
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));

const FAKE = `
import json, os, runpy, sys, types

class SentencePieceProcessor:
    def Init(self, model_file=None, model_proto=None):
        self.got = None
        if model_file or model_proto:
            self.Load(model_file=model_file, model_proto=model_proto)

    def LoadFromFile(self, arg):
        if not arg.isascii():
            raise OSError("Not found: " + arg)
        with open(arg, "rb") as handle:
            self.got = ["file", arg, handle.read().decode()]
        return True

    def LoadFromSerializedProto(self, serialized):
        self.got = ["proto", serialized.decode()]
        return True

    def Load(self, model_file=None, model_proto=None):
        if model_proto:
            return self.LoadFromSerializedProto(model_proto)
        return self.LoadFromFile(model_file)

    __init__ = Init
    load = Load
    load_from_file = LoadFromFile

sys.modules["sentencepiece"] = types.SimpleNamespace(SentencePieceProcessor=SentencePieceProcessor)
`;

const ENTRIES = `${FAKE}
module = runpy.run_path(sys.argv[1])
module["patch_sentencepiece_paths"]()
module["patch_sentencepiece_paths"]()

chinese = os.path.join(sys.argv[2], "评审室", "tts", "bpe.model")
plain = os.path.join("plain", "bpe.model")

def after_call(method, *args, **kwargs):
    processor = SentencePieceProcessor()
    getattr(processor, method)(*args, **kwargs)
    return processor.got

result = {
    "keyword": SentencePieceProcessor(model_file=chinese).got,
    "positional": SentencePieceProcessor(chinese).got,
    "Init": after_call("Init", model_file=chinese),
    "Load": after_call("Load", chinese),
    "load": after_call("load", model_file=chinese),
    "LoadFromFile": after_call("LoadFromFile", chinese),
    "load_from_file": after_call("load_from_file", chinese),
    "proto": SentencePieceProcessor(model_proto=b"P").got,
    "ascii": SentencePieceProcessor(model_file=plain).got,
    "plain": plain,
}
try:
    SentencePieceProcessor(model_file=chinese + ".missing")
    result["missing"] = "loaded"
except FileNotFoundError:
    result["missing"] = "error"
print(json.dumps(result))
`;

/** load_model 本身：Windows 上要在 IndexTTS 建分词器之前装好包装。torch 和 indextts 用假的 */
const LOAD_MODEL = `${FAKE}
torch = types.ModuleType("torch")
torch.cuda = types.SimpleNamespace(is_available=lambda: False)
sys.modules["torch"] = torch

class IndexTTS2:
    def __init__(self, model_dir, **kwargs):
        self.sp_model = SentencePieceProcessor(model_file=os.path.join(model_dir, "bpe.model"))

sys.modules["indextts"] = types.ModuleType("indextts")
sys.modules["indextts.infer_v2"] = types.SimpleNamespace(IndexTTS2=IndexTTS2)

os.environ["INDEXTTS_MODEL_DIR"] = os.path.join(sys.argv[2], "评审室", "tts")
module = runpy.run_path(sys.argv[1])
os.name = sys.argv[3]
try:
    result = module["load_model"]().sp_model.got
except OSError:
    result = "error"
print(json.dumps(result))
`;

function probe(script: string, ...args: string[]): unknown {
  mkdirSync(join(root, "评审室", "tts"), { recursive: true });
  writeFileSync(join(root, "评审室", "tts", "bpe.model"), "A");
  mkdirSync(join(root, "plain"), { recursive: true });
  writeFileSync(join(root, "plain", "bpe.model"), "B");
  const result = spawnSync(python!, ["-c", script, runner, root, ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, PYTHONUTF8: "1" },
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout.trim().split("\n").at(-1)!);
}

describe("语音合成：中文安装目录的 bpe.model", () => {
  it("中文路径由 Python 读字节交给 sentencepiece，各加载入口都一样；ASCII 路径和 model_proto 不变", { skip: python === undefined }, () => {
    const { plain, ...output } = probe(ENTRIES) as Record<string, unknown>;
    const bytes = ["proto", "A"];
    assert.deepEqual(output, {
      keyword: bytes,
      positional: bytes,
      Init: bytes,
      Load: bytes,
      load: bytes,
      LoadFromFile: bytes,
      load_from_file: bytes,
      proto: ["proto", "P"],
      ascii: ["file", plain, "B"],
      missing: "error",
    });
  });

  it("load_model 只在 Windows 上装包装", { skip: python === undefined }, () => {
    assert.deepEqual(probe(LOAD_MODEL, "nt"), ["proto", "A"]);
    // 在真 Windows 上跑时 os.name 本来就是 nt，这里改成别的值只影响 runner 的判断
    assert.equal(probe(LOAD_MODEL, "posix"), "error");
  });
});
