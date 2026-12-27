import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";

/** issue #319：kaldifst 打不开含中文的路径。这里用假的 kaldifst 模拟「C++ 只认 ASCII」，验 runner.py 的包装 */
const python = ["python3", "python"].find((name) => spawnSync(name, ["--version"]).status === 0);
const runner = join(__dirname, "..", "tts", "runner.py");
const root = mkdtempSync(join(tmpdir(), "room-runner-"));
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));

const PROBE = `
import json, os, runpy, sys, types

def narrow_load(path):
    if not path.isascii():
        raise RuntimeError("Error opening input stream")
    with open(path, encoding="utf-8") as handle:
        return [path, handle.read()]

class StdVectorFst:
    read = staticmethod(narrow_load)

sys.modules["kaldifst"] = types.SimpleNamespace(TextNormalizer=narrow_load, StdVectorFst=StdVectorFst)
patch = runpy.run_path(sys.argv[1])["patch_kaldifst_paths"]
patch()
patch()
import kaldifst

cwd = os.getcwd()
chinese = os.path.join(sys.argv[2], "评审室", "tts", "a.fst")
result = {
    "normalizer": kaldifst.TextNormalizer(chinese),
    "vector": kaldifst.StdVectorFst.read(chinese),
    "ascii": kaldifst.TextNormalizer(os.path.join("plain", "b.fst")),
    "plain": os.path.join("plain", "b.fst"),
}
try:
    kaldifst.TextNormalizer(chinese + ".missing")
    result["missing"] = "loaded"
except FileNotFoundError:
    result["missing"] = "error"
result["cwdRestored"] = os.getcwd() == cwd
print(json.dumps(result))
`;

describe("语音合成：中文安装目录（#319）", () => {
  it("kaldifst 只拿到 ASCII 文件名，读完切回原目录；ASCII 路径原样传", { skip: python === undefined }, () => {
    mkdirSync(join(root, "评审室", "tts"), { recursive: true });
    writeFileSync(join(root, "评审室", "tts", "a.fst"), "A");
    mkdirSync(join(root, "plain"), { recursive: true });
    writeFileSync(join(root, "plain", "b.fst"), "B");
    const result = spawnSync(python!, ["-c", PROBE, runner, root], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, PYTHONUTF8: "1" },
    });
    assert.equal(result.status, 0, result.stderr);
    const { plain, ...output } = JSON.parse(result.stdout.trim()) as Record<string, unknown>;
    assert.deepEqual(output, {
      normalizer: ["a.fst", "A"],
      vector: ["a.fst", "A"],
      ascii: [plain, "B"],
      missing: "error",
      cwdRestored: true,
    });
  });
});
