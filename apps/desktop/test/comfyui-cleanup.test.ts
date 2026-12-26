import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ComfyUiClient, ComfyUiError } from "../src/main/comfyui";

/**
 * issue #193 F6：画图超时后的收尾请求（GET /queue、POST /queue、POST /interrupt）必须有期限。
 * 假 ComfyUI：指定的那一个请求一直不回，只有带来的 signal abort 才结束。
 */

const workflow = {
  "3": { class_type: "KSampler", inputs: { seed: 0 } },
  "5": { class_type: "EmptyLatentImage", inputs: { width: 512, height: 512 } },
  "6": { class_type: "CLIPTextEncode", inputs: { text: "" } },
};
const mapping = {
  prompt: { node: "6", field: "text" },
  width: { node: "5", field: "width" },
  height: { node: "5", field: "height" },
  seed: { node: "3", field: "seed" },
};

function stuckServer(stuck: string): { fetch: typeof fetch; seen: string[] } {
  const seen: string[] = [];
  const fake = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const call = `${init?.method ?? "GET"} ${url.pathname}`;
    seen.push(call);
    if (call === stuck) {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    }
    if (call === "POST /prompt") return new Response(JSON.stringify({ prompt_id: "p1" }));
    if (call === "GET /queue") return new Response(JSON.stringify({ queue_running: [[0, "p1"]] }));
    return new Response("{}");
  }) as typeof fetch;
  return { fetch: fake, seen };
}

/** draw 在 2 秒内没结束就算卡死（返回 "hung"） */
async function outcomeOf(promise: Promise<unknown>): Promise<unknown> {
  let timer: NodeJS.Timeout | undefined;
  const hung = new Promise((resolve) => {
    timer = setTimeout(() => resolve("hung"), 2_000);
  });
  try {
    return await Promise.race([promise.then(() => "resolved", (error: unknown) => error), hung]);
  } finally {
    clearTimeout(timer);
  }
}

describe("ComfyUI 超时收尾有期限（issue #193 F6）", () => {
  for (const stuck of ["GET /queue", "POST /queue", "POST /interrupt"]) {
    it(`${stuck} 一直不回，draw 仍按超时结束`, async () => {
      const server = stuckServer(stuck);
      const client = new ComfyUiClient(
        {
          baseUrl: "http://127.0.0.1:8188",
          workflow,
          mapping,
          pollIntervalMs: 5,
          totalTimeoutMs: 40,
          cleanupTimeoutMs: 40,
        },
        server.fetch,
      );
      const outcome = await outcomeOf(client.draw({ prompt: "x", size: "1024x1024", seed: 1 }));
      assert.ok(outcome instanceof ComfyUiError, `draw 没有结束：${String(outcome)}`);
      assert.equal(outcome.code, "timeout");
      assert.ok(server.seen.includes(stuck), "确实走到了那个卡住的请求");
      // 删队列照做；只有读到「正在跑」才打断
      assert.ok(server.seen.includes("POST /queue"));
      assert.equal(server.seen.includes("POST /interrupt"), stuck !== "GET /queue");
    });
  }
});
