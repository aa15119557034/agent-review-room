import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import {
  createConversation,
  getMediaJob,
  insertChatMessage,
  insertChatRun,
  insertChatSlot,
  insertChatSnapshot,
  openDatabase,
  ulid,
  WriteQueue,
} from "@room/db";
import type { ChatMessage, ChatReplySlot, ChatRun, ChatSnapshot } from "@room/schemas";
import sharp from "sharp";
import { ComfyUiClient } from "../src/main/comfyui";
import { MediaJobsService } from "../src/main/media-jobs";
import { MediaStore } from "../src/main/media-store";
import type { TtsRunner } from "../src/main/tts";

/**
 * 画图之后接语音的显存交接（issue #163）：合成前 POST /free 让 ComfyUI 卸模型。
 * 用真的 ComfyUiClient + 假 fetch，看请求和合成的先后；free 不成（500 / 连不上 / 不回）语音照样成功。
 */

const T = "2026-11-02T00:00:00.000Z";
const WAV = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(2044, 7)]);

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      // Windows 上句柄释放有延迟
    }
  }
});

type FreeMode = "ok" | "http500" | "refused" | "hang";

async function makeHarness(free: FreeMode) {
  const root = mkdtempSync(join(tmpdir(), "room-gpu-handoff-"));
  dirs.push(root);
  const db = openDatabase(join(root, "room.db"));
  const queue = new WriteQueue();
  const store = new MediaStore(join(root, "images"), join(root, "files"), join(root, "audio"), db);
  const order: string[] = [];
  const freeBodies: unknown[] = [];
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 1, g: 2, b: 3 } } })
    .png()
    .toBuffer();
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const { pathname } = new URL(String(input));
    if (pathname === "/prompt") {
      order.push("draw");
      return new Response(JSON.stringify({ prompt_id: "p1" }));
    }
    if (pathname === "/history/p1") {
      return new Response(
        JSON.stringify({ p1: { status: { completed: true }, outputs: { "9": { images: [{ filename: "o.png" }] } } } }),
      );
    }
    if (pathname === "/view") return new Response(png);
    if (pathname === "/free") {
      order.push("free");
      freeBodies.push(JSON.parse(String(init?.body)));
      if (free === "refused") throw new Error("ECONNREFUSED");
      if (free === "http500") return new Response("boom", { status: 500 });
      if (free === "hang") {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        });
      }
      return new Response("");
    }
    return new Response("{}");
  }) as typeof fetch;
  const comfy = new ComfyUiClient(
    {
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
      cleanupTimeoutMs: 40,
    },
    fakeFetch,
  );
  const runner = {
    engine: "indextts2",
    engineVersion: "test",
    available: () => true,
    voice: () => ({ id: "xiaoyu", displayName: "小雨", source: "reference", refAudio: "ref.wav" }),
    unload: async () => undefined,
    synthesize: async () => {
      order.push("synth");
      return { bytes: WAV, mime: "audio/wav", durationMs: 1200, sampleRate: 22050, ms: 5 };
    },
    dispose: () => undefined,
  } as unknown as TtsRunner;
  const service = new MediaJobsService({
    db,
    queue,
    store,
    emit: () => undefined,
    comfy: () => comfy,
    tts: () => runner,
    agentOf: () => ({ voice: { voiceId: "xiaoyu", speed: 1 } }),
    now: () => T,
  });

  const conversation = await createConversation(db, queue, {
    members: { kind: "direct", agent: "deepseek" },
    title: null,
    createdAt: T,
  });
  const userMessage: ChatMessage = {
    id: "cmsg_" + ulid(),
    conversationId: conversation.id,
    createdAt: T,
    sender: "user",
    content: { kind: "text", text: "今天外面怎么样", attachments: [] },
    mentions: { kind: "none" },
    quoteMessageId: null,
    replacesMessageId: null,
    state: "sent",
    retractedAt: null,
  };
  insertChatMessage(db, { message: userMessage });

  const slot: ChatReplySlot = {
    id: "slot_" + ulid(),
    conversationId: conversation.id,
    userMessageId: userMessage.id,
    agent: "deepseek",
    required: true,
    outcome: "running",
    runId: "run_" + ulid(),
    attempt: 1,
    replyMessageId: null,
    failure: null,
    unavailableReason: null,
    createdAt: T,
    finishedAt: null,
  };
  const snapshot: ChatSnapshot = {
    id: "snap_" + ulid(),
    purpose: "reply",
    conversationId: conversation.id,
    userMessageId: userMessage.id,
    agent: "deepseek",
    content: "当前消息：今天外面怎么样",
    contentHash: "a".repeat(64),
    nonce: "0123456789abcdef",
    memorySlot: null,
    includedMessageIds: [userMessage.id],
    includedSummaryIds: [],
    adapterVersion: "chat-v4",
    tokenEstimate: 8,
    createdAt: T,
  };
  const run: ChatRun = {
    id: slot.runId as string,
    kind: "chat",
    purpose: "reply",
    conversationId: conversation.id,
    slotId: slot.id,
    agent: "deepseek",
    snapshotId: snapshot.id,
    snapshotHash: snapshot.contentHash,
    finalPromptHash: null,
    memoryManifest: null,
    model: null,
    adapterId: "remote:deepseek-chat",
    state: "QUEUED",
    substate: null,
    failureReason: null,
    attempt: 1,
    createdAt: T,
    startedAt: null,
    finishedAt: null,
  };
  insertChatSnapshot(db, snapshot);
  insertChatSlot(db, slot);
  insertChatRun(db, run);
  const answer: ChatMessage = {
    id: "cmsg_" + ulid(),
    conversationId: conversation.id,
    createdAt: T,
    sender: "agent",
    agent: "deepseek",
    text: "今天外面起了点风，出门记得系围巾。",
    inReplyTo: userMessage.id,
    slotId: slot.id,
    runId: slot.runId as string,
    memoryEntriesUsed: null,
  };
  insertChatMessage(db, { message: answer });

  const source = { kind: "chat", conversationId: conversation.id, messageId: answer.id, agent: "deepseek" } as const;
  return { service, db, order, freeBodies, source };
}

async function settle(service: MediaJobsService): Promise<void> {
  for (let i = 0; i < 400; i += 1) {
    if (!service.busy()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("media queue did not settle");
}

describe("画图之后接语音的显存交接（issue #163）", () => {
  it("合成之前先让 ComfyUI 卸模型", async () => {
    const h = await makeHarness("ok");
    try {
      const drawn = await h.service.start({ prompt: "鲸鱼", size: "1024x1024", backend: "comfyui" }, h.source, false);
      const spoken = await h.service.play(h.source);
      assert.equal(spoken.cached, false);
      await settle(h.service);
      assert.equal(getMediaJob(h.db, drawn.id)?.state, "succeeded");
      assert.deepEqual(h.order, ["draw", "free", "synth"]);
      assert.deepEqual(h.freeBodies, [{ unload_models: true, free_memory: true }]);
    } finally {
      await settle(h.service);
      h.db.close();
    }
  });

  for (const mode of ["http500", "refused", "hang"] as const) {
    it(`free 不成（${mode}）语音照样成功`, async () => {
      const h = await makeHarness(mode);
      try {
        const spoken = await h.service.play(h.source);
        assert.equal(spoken.cached, false);
        await settle(h.service);
        if (spoken.cached) return;
        assert.equal(getMediaJob(h.db, spoken.job.id)?.state, "succeeded");
        assert.deepEqual(h.order, ["free", "synth"]);
      } finally {
        await settle(h.service);
        h.db.close();
      }
    });
  }
});
