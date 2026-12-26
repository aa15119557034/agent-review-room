import assert from "node:assert/strict";
import cp, { type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { syncBuiltinESMExports } from "node:module";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import type { StartRunRequest } from "@room/schemas";
import { ServerConfig } from "../src/config";
import { RemoteRun } from "../src/remote-run";

/** C-66：第一次没杀掉进程时，再次取消 / 节点关闭要重发杀进程，终态仍按第一次的原因、只有一个 */

class FakeChild extends EventEmitter {
  readonly pid = 2147483000;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
}

test("repeated cancel and shutdown resend the kill while the child is still alive", async (t) => {
  const child = new FakeChild();
  let kills = 0;
  t.mock.method(cp, "spawn", (() => child as unknown as ChildProcess) as unknown as typeof cp.spawn);
  // Windows 走 taskkill，其他平台走进程组信号；两条都拦下，不碰真实进程
  t.mock.method(cp, "execFile", ((_file: string, _args: string[], _options: unknown, callback: (error: Error) => void) => {
    kills++;
    callback(new Error("simulated kill failure"));
    return new EventEmitter();
  }) as unknown as typeof cp.execFile);
  t.mock.method(process, "kill", (() => { kills++; throw new Error("simulated kill failure"); }) as typeof process.kill);
  t.mock.method(console, "warn", () => {});
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });

  const cfg = ServerConfig.parse({
    nodeId: "kill-retry", port: 1, maxConcurrentRuns: 1,
    leaseMs: 30_000, heartbeatMs: 1000, killGraceMs: 200,
    profiles: { fake: { command: process.execPath, args: [], cwd: process.cwd() } },
  });
  let finished = 0;
  const run = new RemoteRun({
    protocol: 1, runId: "run_" + "0".repeat(26), profileId: "fake",
    snapshot: { id: "snap_" + "0".repeat(26), content: "x", contentHash: createHash("sha256").update("x").digest("hex") },
    limits: { idleTimeoutMs: 30_000, totalTimeoutMs: 60_000 },
  } as StartRunRequest, cfg.profiles["fake"]!, cfg, () => { finished++; });
  run.start();

  run.cancel("first");
  assert.equal(kills, 1);
  run.cancel("second");
  assert.equal(kills, 2);
  run.shutdown();
  assert.equal(kills, 3);
  assert.equal(run.isFinished, false);

  child.exitCode = 0;
  child.emit("close", 0);
  run.cancel();
  assert.equal(kills, 3, "结束后不再杀");
  assert.equal(finished, 1);
  const terminals: unknown[] = [];
  run.subscribe(-1, (event) => { if (event.type === "terminal") terminals.push(event.result); });
  assert.deepEqual(terminals, [{ outcome: "cancelled", reason: "first" }]);
});
