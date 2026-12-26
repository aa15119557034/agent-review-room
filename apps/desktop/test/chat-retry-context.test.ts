import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { sha256Hex, type AgentAdapter } from "@room/core";
import {
  getChatMessage,
  getChatSnapshot,
  insertChatMessage,
  insertChatRun,
  insertChatSnapshot,
  insertChatSummary,
  insertFile,
  openDatabase,
  ulid,
  WriteQueue,
} from "@room/db";
import { ChatHistorySummary, ChatRun, ChatSnapshot, type AgentEvent } from "@room/schemas";
import { ChatService } from "../src/main/chat";
import { Repository } from "../src/main/repository";
import { SettingsStore } from "../src/main/settings";

/** C-62：单独重试拼出来的语境要和当初发送时看到的一致 */

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const NODE_URL = "http://192.168.1.20:7420";

async function harness() {
  const dir = mkdtempSync(join(tmpdir(), "room-chat-retry-"));
  dirs.push(dir);
  const db = openDatabase(join(dir, "test.db"));
  const queue = new WriteQueue();
  const repo = new Repository(db, queue);
  const settings = new SettingsStore(join(dir, "settings.json"), {
    isEncryptionAvailable: () => true,
    encryptString: (plain: string) => Buffer.from(plain, "utf8"),
    decryptString: (encrypted: Buffer) => encrypted.toString("utf8"),
  });
  let clock = Date.parse("2026-10-26T00:00:00.000Z");
  const now = () => new Date((clock += 1000)).toISOString();
  settings.upsertNode("controller-local", { baseUrl: NODE_URL, token: "t".repeat(40) });
  await repo.upsertNodeRow({ id: "controller-local", label: "主控机", baseUrl: NODE_URL });
  db.prepare(
    "INSERT INTO agents (id, display_name, color, role_note, can_discuss, can_summarize, can_execute, node_id, " +
      "profile_id, chat_profile_id, chat_persona, paused_by_user, created_at, updated_at) " +
      "VALUES ('deepseek', '汐', '#1f6b55', '人设', 1, 0, 0, 'controller-local', 'deepseek-review', 'deepseek-chat', '你是汐', 0, ?, ?)",
  ).run(now(), now());

  const fileTexts = new Map<string, string>();
  let fail = false;
  const chat = new ChatService({
    db,
    queue,
    repo,
    settings,
    emit: () => undefined,
    now,
    readFileText: (ref) => fileTexts.get(ref) ?? null,
    probe: async () => ({
      reachable: true,
      health: { protocol: 1, nodeId: "controller-local", profiles: ["deepseek-chat"], activeRuns: 0, maxConcurrentRuns: 4, leaseMs: 30_000, heartbeatMs: 5_000 },
      profileAvailable: true,
      latencyMs: 1,
    }),
    adapterFactory: async (): Promise<AgentAdapter> => ({
      id: "fake",
      kind: "api",
      initialize: async () => ({ streaming: true, permissionRequests: false, readOnly: true }),
      startSession: async () => ({ sessionId: "s", adapterId: "fake" }),
      closeSession: async () => undefined,
      run: async function* (_sessionId, runId) {
        const base = { runId, ts: now() };
        if (fail) {
          yield { ...base, eventId: "e0", seq: 0, type: "error", reason: "internal" } as AgentEvent;
          return;
        }
        yield { ...base, eventId: "e0", seq: 0, type: "message_complete", text: JSON.stringify({ kind: "reply", text: "好的" }) } as AgentEvent;
        yield { ...base, eventId: "e1", seq: 1, type: "completed" } as AgentEvent;
      },
    }),
  });
  const conversationId = (await chat.createConversation({
    type: "chat.conversation.create",
    members: { kind: "direct", agent: "deepseek" },
    title: null,
  } as never)).id;

  const settle = async () => {
    for (let i = 0; i < 500 && chat.activeCount() > 0; i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(chat.activeCount(), 0);
  };
  const send = async (n: number, text: string, options: { fail?: boolean; file?: string } = {}) => {
    fail = options.fail === true;
    const sent = await chat.send({
      type: "chat.send",
      conversationId,
      messageId: "cmsg_" + String(n).padStart(26, "0"),
      content: { kind: "text", text, attachments: options.file === undefined ? [] : [{ kind: "file", ref: options.file, name: "说明.md" }] },
      mentions: { kind: "none" },
      quoteMessageId: null,
      replacesMessageId: null,
    } as never);
    await settle();
    fail = false;
    return sent;
  };
  const retry = async (slotId: string) => {
    const retried = await chat.retry({ type: "chat.retry", slotId } as never);
    await settle();
    return getChatSnapshot(db, retried.run.snapshotId)!;
  };
  const addFile = (body: string) => {
    const ref = `file_${ulid()}`;
    insertFile(db, { ref: ref as never, sha256: sha256Hex(body), name: "说明.md", mime: "text/markdown", bytes: Buffer.byteLength(body), isText: true, createdAt: now() });
    fileTexts.set(ref, body);
    return ref;
  };
  /** 直接写库：一份覆盖 covered 的历史摘要（写于现在） */
  const addSummary = (covered: string[], text: string) => {
    const content = "历史资料\n" + text;
    const snapshot = ChatSnapshot.parse({
      id: "snap_" + ulid(), purpose: "history_summary", conversationId, userMessageId: null, agent: "deepseek",
      content, contentHash: sha256Hex(content), nonce: "0123456789abcdef", memorySlot: null,
      includedMessageIds: covered, includedSummaryIds: [], adapterVersion: "chat-v4", tokenEstimate: 10, createdAt: now(),
    });
    insertChatSnapshot(db, snapshot);
    const run = ChatRun.parse({
      id: "run_" + ulid(), kind: "chat", purpose: "history_summary", conversationId, slotId: null, agent: "deepseek",
      snapshotId: snapshot.id, snapshotHash: snapshot.contentHash, finalPromptHash: null, memoryManifest: null, model: null,
      adapterId: "remote:deepseek-chat", state: "QUEUED", substate: null, failureReason: null, createdAt: now(), startedAt: null, finishedAt: null,
    });
    insertChatRun(db, run);
    const summary = ChatHistorySummary.parse({
      id: "csum_" + ulid(), conversationId, sourceMessageIds: covered, content: text, contentHash: sha256Hex(text),
      state: "current", runId: run.id, agent: "deepseek", createdAt: now(),
    });
    insertChatSummary(db, summary);
    return summary;
  };
  return { db, chat, conversationId, send, retry, addFile, addSummary, now };
}

describe("C-62 chat.retry context", () => {
  it("带上原消息的文本附件，只带覆盖范围早于这条消息的摘要", async () => {
    const h = await harness();
    try {
      const first = await h.send(1, "第一句");
      const file = h.addFile("附件正文：部署步骤");
      const second = await h.send(2, "第二句", { fail: true, file });
      const third = await h.send(3, "第三句");
      const original = getChatSnapshot(h.db, second.runs[0]!.snapshotId)!;
      assert.ok(original.content.includes("附件正文：部署步骤"));

      const early = h.addSummary([first.message.id], "早先的摘要");
      h.addSummary([first.message.id, second.message.id], "盖到这条消息的摘要");
      h.addSummary([third.message.id], "后来内容的摘要");

      const snapshot = await h.retry(second.slots[0]!.id);
      assert.ok(snapshot.content.includes("[文件：说明.md]\n附件正文：部署步骤"), "重试要带附件正文");
      assert.ok(snapshot.content.includes("早先的摘要"));
      assert.ok(!snapshot.content.includes("盖到这条消息的摘要"));
      assert.ok(!snapshot.content.includes("后来内容的摘要"));
      assert.ok(!snapshot.content.includes("第三句"));
      assert.deepEqual(snapshot.includedSummaryIds, [early.id]);
    } finally {
      h.db.close();
    }
  });

  it("之后又聊了一百多条，重试仍能看到这条消息之前的历史", async () => {
    const h = await harness();
    try {
      await h.send(1, "很早的第一句");
      const second = await h.send(2, "要重试的这句", { fail: true });
      const template = getChatMessage(h.db, second.message.id)!;
      for (let i = 0; i < 101; i += 1) {
        insertChatMessage(h.db, {
          message: { ...template, id: "cmsg_" + String(1000 + i).padStart(26, "0"), createdAt: h.now() } as never,
        });
      }
      const snapshot = await h.retry(second.slots[0]!.id);
      assert.ok(snapshot.content.includes("很早的第一句"));
    } finally {
      h.db.close();
    }
  });
});
