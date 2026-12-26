import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ComfyUiClient } from "../src/main/comfyui";

/**
 * C-66：用户取消时 draw() 可能比 cancelActive() 先结束，打断不能因此跳过；
 * 换了下一张才不打断。free() 随调用方的 signal 立刻返回。
 */

const config = {
  baseUrl: "http://127.0.0.1:8188",
  workflow: {
    "3": { inputs: { seed: 0 } },
    "5": { inputs: { width: 8, height: 8 } },
    "6": { inputs: { text: "" } },
  },
  mapping: {
    prompt: { node: "6", field: "text" },
    width: { node: "5", field: "width" },
    height: { node: "5", field: "height" },
    seed: { node: "3", field: "seed" },
  },
  pollIntervalMs: 1,
  cleanupTimeoutMs: 60_000,
};
const input = { prompt: "x", size: "1024x1024", seed: 1 };

/** GET /queue 由测试决定什么时候回 */
function fakeServer() {
  const seen: string[] = [];
  let prompts = 0;
  let answerQueue!: () => void;
  const queueAnswered = new Promise<void>((resolve) => (answerQueue = resolve));
  const fake = (async (request: string | URL | Request, init?: RequestInit) => {
    const call = `${init?.method ?? "GET"} ${new URL(String(request)).pathname}`;
    seen.push(call);
    if (call === "POST /prompt") return new Response(JSON.stringify({ prompt_id: `p${++prompts}` }));
    if (call === "GET /queue") {
      await queueAnswered;
      return new Response(JSON.stringify({ queue_running: [[0, "p1"]] }));
    }
    if (call === "POST /free") {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    }
    return new Response("{}");
  }) as typeof fetch;
  return { fetch: fake, seen, answerQueue };
}

async function until(done: () => boolean): Promise<void> {
  while (!done()) await new Promise((resolve) => setTimeout(resolve, 1));
}

async function cancelFirstDraw(server: ReturnType<typeof fakeServer>, client: ComfyUiClient) {
  const controller = new AbortController();
  const drawing = client.draw(input, { signal: controller.signal });
  await until(() => server.seen.includes("GET /history/p1"));
  controller.abort();
  const cancelling = client.cancelActive();
  await assert.rejects(drawing, { code: "cancelled" });
  return cancelling;
}

describe("C-66 ComfyUI 取消", () => {
  it("draw() 先结束，正在跑的任务仍被打断", async () => {
    const server = fakeServer();
    const client = new ComfyUiClient(config, server.fetch);
    const cancelling = cancelFirstDraw(server, client);
    await until(() => server.seen.includes("GET /queue"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    server.answerQueue();
    await cancelling;
    assert.ok(server.seen.includes("POST /interrupt"), String(server.seen));
  });

  it("期间开始了下一张就不打断", async () => {
    const server = fakeServer();
    const client = new ComfyUiClient(config, server.fetch);
    const cancelling = cancelFirstDraw(server, client);
    await until(() => server.seen.includes("GET /queue"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    const next = new AbortController();
    const drawing = client.draw(input, { signal: next.signal });
    await until(() => server.seen.includes("GET /history/p2"));
    server.answerQueue();
    await cancelling;
    assert.ok(!server.seen.includes("POST /interrupt"), String(server.seen));
    next.abort();
    await assert.rejects(drawing, { code: "cancelled" });
  });

  it("free() 被调用方取消时不等到期限", { timeout: 5_000 }, async () => {
    const server = fakeServer();
    const client = new ComfyUiClient(config, server.fetch);
    const controller = new AbortController();
    const freeing = client.free({ signal: controller.signal });
    controller.abort();
    assert.equal(await freeing, false);
  });
});
