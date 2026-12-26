import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { describeRepairError } from "../src/main/startup-repair";

const FRAME = /\n\s+at .*startup-repair-edges/;

describe("启动修复日志：调用位置的边界", () => {
  it("原文是类型名的一部分时，不在头上对上，类型名里像调用栈的行不进日志", () => {
    const error = new Error("bad");
    error.name = "bad\n    at USER-CONTENT (x.ts:1:1)\n";
    const text = describeRepairError(error);
    assert.doesNotMatch(text, /USER-CONTENT/);
    assert.match(text, FRAME);
  });

  it("原文等于类型名、原文为空：调用位置照记", () => {
    assert.match(describeRepairError(new Error("Error")), FRAME);
    assert.match(describeRepairError(new Error("")), FRAME);
  });

  it("name 被改成非字符串也不抛错", () => {
    const error = new Error("boom");
    Object.defineProperty(error, "name", { value: undefined });
    assert.doesNotThrow(() => describeRepairError(error));
  });
});

// index.ts 依赖 electron，单测里跑不起来，只能看源码顺序
describe("主进程入口的启动顺序", () => {
  it("GitHub 后台同步在启动修复之后才拉起，且只拉起一次", () => {
    const source = readFileSync(new URL("../src/main/index.ts", import.meta.url), "utf8");
    const starts = [...source.matchAll(/github\.start\(\)/g)];
    assert.equal(starts.length, 1);
    assert.ok((starts[0]?.index ?? 0) > source.indexOf("await runStartupRepairs("));
  });
});
