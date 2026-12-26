import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { openDatabase, WriteQueue } from "@room/db";
import { describeRepairError, runStartupRepairs, type StartupRepairDeps } from "../src/main/startup-repair";

const dir = mkdtempSync(join(tmpdir(), "room-startup-repair-"));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));

async function captureWarn<T>(run: () => Promise<T>): Promise<{ value: T; text: string }> {
  const seen: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => void seen.push(args.map(String).join(" "));
  try {
    return { value: await run(), text: seen.join("\n") };
  } finally {
    console.warn = original;
  }
}

/** JSON.parse 的报错原文会带上被解析的正文，正好模拟「脏数据里是用户的话」 */
function parseFailure(): never {
  JSON.parse("USER-CONTENT sk-abcdefghijklmnopqrstuvwx");
  throw new Error("unreachable");
}

type Step = "voice" | "media" | "chat" | "immersive";

function services(broken: readonly Step[], called: Step[]): Pick<StartupRepairDeps, "voice" | "jobs" | "chat"> {
  const step = (name: Step): number => {
    called.push(name);
    if (broken.includes(name)) parseFailure();
    return 2;
  };
  return {
    voice: { repairInterrupted: () => step("voice") },
    jobs: { repairInterrupted: async () => step("media") },
    chat: { repairInterrupted: async () => step("chat"), repairPendingImmersive: async () => step("immersive") },
  };
}

const ALL: readonly Step[] = ["voice", "media", "chat", "immersive"];

describe("启动修复失败不挡启动", () => {
  for (const broken of ALL) {
    it(`${broken} 这一项抛错：其余项照跑，日志里有这次失败、没有原文`, async () => {
      const db = openDatabase(join(dir, `one-${broken}.db`));
      try {
        const called: Step[] = [];
        const { value, text } = await captureWarn(() =>
          runStartupRepairs({ db, queue: new WriteQueue(), ...services([broken], called) }),
        );
        assert.deepEqual(called, ALL);
        assert.equal(value.recoveredRuns, broken === "chat" ? 0 : 2);
        assert.match(text, /失败，先继续启动：SyntaxError/);
        assert.match(text, /\n\s+at .*startup-repair/, "留下出错位置，方便定位");
        assert.doesNotMatch(text, /USER-CONTENT|sk-abc/);
      } finally {
        db.close();
      }
    });
  }

  it("发言和运行的修复真的查库失败：记下 SQLite 的原因，后面的聊天修复照跑", async () => {
    const db = openDatabase(join(dir, "broken.db"));
    try {
      db.pragma("foreign_keys = OFF");
      db.exec("DROP TABLE turns; DROP TABLE runs");
      const called: Step[] = [];
      const { value, text } = await captureWarn(() => runStartupRepairs({ db, queue: new WriteQueue(), ...services([], called) }));
      assert.deepEqual(called, ALL);
      assert.equal(value.recoveredRuns, 2);
      assert.match(text, /\[discussion\] .*失败，先继续启动：SqliteError SQLITE_ERROR：no such table/);
      assert.match(text, /\[run\] .*失败，先继续启动：SqliteError SQLITE_ERROR：no such table/);
    } finally {
      db.close();
    }
  });

  it("错误原文里长得像调用栈的行不会混进日志；抛字符串也不记内容", () => {
    const text = describeRepairError(new Error("bad row\n    at USER-CONTENT (x.ts:1:1)"));
    assert.doesNotMatch(text, /USER-CONTENT|bad row/);
    assert.doesNotMatch(describeRepairError("USER-CONTENT"), /USER-CONTENT/);
  });

  // index.ts 依赖 electron，单测里跑不起来；这里防的是有人又在启动流程里裸调修复
  it("主进程入口只经过兜错的路径调用启动修复", () => {
    const source = readFileSync(new URL("../src/main/index.ts", import.meta.url), "utf8");
    assert.doesNotMatch(source, /\brepair(Interrupted\w*|PendingImmersive)\s*\(/);
    assert.match(source, /runStartupRepairs\(\{ db, queue, voice, jobs, chat \}\)/);
    assert.match(source, /repairOrWarn\([^\n]*migrateLegacyReviewerNode\(db, settings\)/);
  });
});
