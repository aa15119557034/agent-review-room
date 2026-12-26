import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

/**
 * issue #257：Windows 上 @electron/asar 按 path.sep 拆包内路径，verify-artifact.mjs 传正斜杠会误报缺文件。
 * 这里造一个最小的打包产物，让脚本在「asar 库看到的 path 是 Windows 版」的子进程里跑一遍；
 * 在 Windows 上这就是原样运行。
 */

const desktop = join(dirname(fileURLToPath(import.meta.url)), "..");
const script = join(desktop, "scripts", "verify-artifact.mjs");
const require = createRequire(import.meta.url);
const builderRequire = createRequire(require.resolve("electron-builder/package.json"));
const libraryRequire = createRequire(builderRequire.resolve("app-builder-lib/package.json"));
const asarPath = libraryRequire.resolve("@electron/asar");

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const put = (root: string, name: string, text: string) => {
  mkdirSync(dirname(join(root, name)), { recursive: true });
  writeFileSync(join(root, name), text);
};

/** 完整产物（omit 指定的那个包内文件不放进去） */
async function artifact(omit?: string): Promise<{ target: string; preload: string }> {
  const root = mkdtempSync(join(tmpdir(), "room-verify-artifact-"));
  dirs.push(root);
  const app = join(root, "app");
  const target = join(root, "win-unpacked");
  const files: Record<string, string> = {
    "package.json": JSON.stringify({ version: "1.2.3" }),
    "out/main/build-info.json": JSON.stringify({ dirty: false, version: "1.2.3", revision: "a".repeat(40) }),
    "out/main/index.js": "main",
    "out/preload/index.js": "preload",
    "out/renderer/index.html": "<html></html>",
  };
  for (const [name, text] of Object.entries(files)) if (name !== omit) put(app, name, text);
  put(target, "resources/python/transcribe.py", "x");
  put(target, "resources/tts/runner.py", "x");
  put(target, "resources/app.asar.unpacked/node_modules/better-sqlite3/build/better_sqlite3.node", "x");
  await libraryRequire("@electron/asar").createPackage(app, join(target, "resources", "app.asar"));

  // 先把库加载好，再把 path 换成 Windows 的行为。只改包内的相对路径：磁盘上的绝对路径（join / resolve 会经过 normalize）照常
  const preload = join(root, "windows-path.cjs");
  writeFileSync(
    preload,
    `const { createRequire, syncBuiltinESMExports } = require("node:module");
const path = require("node:path");
createRequire(${JSON.stringify(asarPath)})(${JSON.stringify(asarPath)});
const { sep, dirname, basename } = path.win32;
// 先存下原函数：Windows 上 path 和 path.win32 是同一个对象，替换后再取会递归到自己
const native = path.normalize;
const windows = path.win32.normalize;
const normalize = (p) => (p.startsWith("/") ? native(p) : windows(p));
Object.assign(path, { sep, normalize, dirname, basename });
syncBuiltinESMExports();
`,
  );
  return { target, preload };
}

const run = (a: { target: string; preload: string }) =>
  promisify(execFile)(process.execPath, ["--require", a.preload, script, a.target]);

describe("verify-artifact.mjs 在 Windows 的路径分隔符下（issue #257）", () => {
  it("完整产物通过", async () => {
    const { stdout } = await run(await artifact());
    assert.equal(JSON.parse(stdout).status, "PASS");
  });

  for (const missing of ["out/main/build-info.json", "out/preload/index.js"]) {
    it(`缺 ${missing} 仍然失败`, async () => {
      const file = missing.split("/").at(-1) as string;
      await assert.rejects(run(await artifact(missing)), (error: { stderr?: string }) =>
        new RegExp(`${file.replaceAll(".", "\\.")}" was not found`).test(error.stderr ?? ""),
      );
    });
  }
});
