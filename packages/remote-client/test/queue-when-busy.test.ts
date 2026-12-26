import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomInt } from "node:crypto";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AgentAdapter } from "@room/core";
import type { AgentEvent } from "@room/schemas";
import { ServerConfig } from "../../../apps/agent-server/src/config";
import { createAgentServer } from "../../../apps/agent-server/src/server";
import { HttpRemoteAgentAdapter, queueWhenBusy } from "../src/index";

/** C-62：节点并发为 1 时，后来的 Run 排队而不是直接 node_busy 失败（真实 AgentServer） */

const here = dirname(fileURLToPath(import.meta.url));
const FAKE = join(here, "../../../apps/agent-server/test/fixtures/fake-claude.mjs");
const TOKEN = "t".repeat(48);
const ULID = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const ulid = () => Array.from({ length: 26 }, () => ULID[randomInt(32)]).join("");
const newRunId = () => ("run_" + ulid()) as `run_${string}`;
const TERMINAL = ["completed", "error", "cancelled", "timed_out"];

const cleanups: (() => Promise<void>)[] = [];
after(async () => {
  for (const cleanup of cleanups) await cleanup();
});

async function setup() {
  const cfg = ServerConfig.parse({
    nodeId: "node-busy",
    leaseMs: 1500,
    heartbeatMs: 150,
    killGraceMs: 200,
    maxConcurrentRuns: 1,
    profiles: {
      "claude-slow": { command: process.execPath, args: [FAKE], cwd: here, parser: "claude-stream-json", env: { FAKE_MODE: "slow", FAKE_CHUNKS: "5", FAKE_DELAY_MS: "80" } },
      "claude-long": { command: process.execPath, args: [FAKE], cwd: here, parser: "claude-stream-json", env: { FAKE_MODE: "slow", FAKE_CHUNKS: "200", FAKE_DELAY_MS: "100" } },
    },
  });
  const agent = createAgentServer(cfg, TOKEN);
  await new Promise<void>((resolve) => agent.server.listen(0, "127.0.0.1", () => resolve()));
  cleanups.push(() => agent.close());
  const baseUrl = `http://127.0.0.1:${(agent.server.address() as AddressInfo).port}`;

  const posts: string[] = [];
  const adapter = (profileId: string) =>
    new HttpRemoteAgentAdapter({
      nodeId: "node-busy",
      baseUrl,
      profileId,
      token: TOKEN,
      heartbeatTimeoutMs: 600,
      reconnectGraceMs: 3000,
      requestTimeoutMs: 2000,
      fetchImpl: async (url, init) => {
        const response = await fetch(url, init);
        if (init?.method === "POST" && String(url).endsWith("/v1/runs")) posts.push(`${response.status}`);
        return response;
      },
    });
  const queued = (profileId: string, extra: Parameters<typeof queueWhenBusy>[1] = {}) =>
    queueWhenBusy(adapter(profileId), { firstDelayMs: 40, maxDelayMs: 100, ...extra });
  return { queued, posts };
}

async function collect(adapter: AgentAdapter, signal = new AbortController().signal, onEvent?: (event: AgentEvent) => void) {
  const content = "请审查这段代码";
  const events: AgentEvent[] = [];
  const runId = newRunId();
  for await (const event of adapter.run("s", runId, { snapshotId: "snap_" + ulid(), content, contentHash: createHash("sha256").update(content).digest("hex") }, {
    signal,
    onPermissionRequest: async () => ({ decision: "deny", decidedBy: "system" }),
    idleTimeoutMs: 10_000,
    totalTimeoutMs: 30_000,
  })) {
    events.push(event);
    onEvent?.(event);
  }
  events.forEach((event, index) => assert.equal(event.seq, index));
  assert.equal(events.filter((event) => TERMINAL.includes(event.type)).length, 1, "恰好一个终止事件");
  assert.ok(TERMINAL.includes(events.at(-1)!.type));
  return events;
}

/** 起一个长 Run 占住唯一的并发槽，返回放掉它的方法 */
async function occupy(queued: Awaited<ReturnType<typeof setup>>["queued"]) {
  const controller = new AbortController();
  let started!: () => void;
  const running = new Promise<void>((resolve) => (started = resolve));
  const done = collect(queued("claude-long"), controller.signal, (event) => {
    if (event.type === "message_delta") started();
  });
  await running;
  return async () => {
    controller.abort();
    await done;
  };
}

describe("queueWhenBusy", () => {
  it("三个 Run 同时发给并发为 1 的节点，全部跑完，节点只接受三次", async () => {
    const h = await setup();
    const results = await Promise.all([1, 2, 3].map(() => collect(h.queued("claude-slow"))));
    for (const events of results) assert.equal(events.at(-1)!.type, "completed", JSON.stringify(events.at(-1)));
    assert.equal(h.posts.filter((status) => status === "202").length, 3);
    assert.equal(h.posts.filter((status) => status === "200").length, 0, "没有对同一个 Run 的重复创建");
    assert.ok(h.posts.includes("429"), "确实排过队");
  });

  it("排队时取消立即结束，之后不再向节点发请求", async () => {
    const h = await setup();
    const release = await occupy(h.queued);
    const controller = new AbortController();
    const waiting = collect(h.queued("claude-slow", { firstDelayMs: 60_000, maxDelayMs: 60_000 }), controller.signal);
    while (!h.posts.includes("429")) await new Promise((resolve) => setTimeout(resolve, 10));
    const posted = h.posts.length;
    const at = Date.now();
    controller.abort();
    const events = await waiting;
    assert.deepEqual(events.map((event) => event.type), ["cancelled"]);
    assert.ok(Date.now() - at < 2_000);
    await release();
    assert.equal(h.posts.length, posted);
  });

  it("超过排队期限仍然忙：以节点正忙结束", async () => {
    const h = await setup();
    const release = await occupy(h.queued);
    const events = await collect(h.queued("claude-slow", { maxWaitMs: 250 }));
    assert.equal(events.length, 1);
    const [last] = events;
    assert.ok(last?.type === "error" && last.reason === "remote_rejected" && /正忙/.test(last.message ?? ""));
    assert.ok(h.posts.filter((status) => status === "429").length >= 2, "期限内重试过");
    await release();
  });
});
