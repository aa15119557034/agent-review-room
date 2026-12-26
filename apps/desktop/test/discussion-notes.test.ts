import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import type { AgentAdapter } from "@room/core";
import { openDatabase, WriteQueue } from "@room/db";
import type { AgentEvent } from "@room/schemas";
import { DiscussionService } from "../src/main/discussion";
import { createDispatcher } from "../src/main/ipc";
import { RunOrchestrator } from "../src/main/orchestrator";
import { QuotaService } from "../src/main/quota";
import { Repository } from "../src/main/repository";
import { SettingsStore } from "../src/main/settings";

/**
 * C-62：两轮之间用户说的话（新议题里的「想讨论什么」、「只发言」、下一轮补充）要进之后轮次的 Prompt。
 */

const dirs: string[] = [];
after(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const NODE_URL = "http://127.0.0.1:7420";
const SUMMARY_JSON = JSON.stringify({
  report: { points: [], risks: [], gaps: [], alternatives: [], extraInfoNotes: [] },
  planContent: "# 方案",
});

async function harness() {
  const dir = mkdtempSync(join(tmpdir(), "room-notes-"));
  dirs.push(dir);
  const db = openDatabase(join(dir, "test.db"));
  const queue = new WriteQueue();
  const repo = new Repository(db, queue);
  const settings = new SettingsStore(join(dir, "settings.json"), {
    isEncryptionAvailable: () => true,
    encryptString: (plain: string) => Buffer.from(plain, "utf8"),
    decryptString: (enc: Buffer) => enc.toString("utf8"),
  });
  settings.upsertNode("controller-local", { baseUrl: NODE_URL, token: "t".repeat(40) });
  const now = new Date().toISOString();
  db.prepare("INSERT INTO nodes (id, display_name, base_url, created_at) VALUES ('controller-local', '主控机', ?, ?)").run(NODE_URL, now);
  const addAgent = db.prepare(
    "INSERT INTO agents (id, display_name, color, role_note, can_discuss, can_summarize, node_id, profile_id, created_at, updated_at) " +
      "VALUES (?, ?, '#a0522d', '', 1, ?, 'controller-local', ?, ?, ?)",
  );
  addAgent.run("claude", "C酱", 1, "claude-review", now, now);
  addAgent.run("deepseek", "DeepSeek", 0, "deepseek-discuss", now, now);

  let service: DiscussionService | null = null;
  const orchestrator = new RunOrchestrator({
    db,
    queue,
    emit: () => undefined,
    getRun: (runId) => db.prepare("SELECT * FROM runs WHERE id = ?").get(runId) as never,
    adapterFactory: async (run): Promise<AgentAdapter> => ({
      id: "fake",
      kind: "api",
      initialize: async () => ({ streaming: true, permissionRequests: false, readOnly: true }),
      startSession: async () => ({ sessionId: "s", adapterId: "fake" }),
      closeSession: async () => undefined,
      run: async function* (_sessionId, runId) {
        const text = run.adapter_id === "remote:claude-review" ? SUMMARY_JSON : "我的回答";
        const base = { runId, ts: new Date().toISOString() };
        yield { ...base, eventId: "a0", seq: 0, type: "message_complete", text } as AgentEvent;
        yield { ...base, eventId: "a1", seq: 1, type: "completed" } as AgentEvent;
      },
    }),
    onDiscussionSettled: (settlement) => service?.settled(settlement),
  });
  service = new DiscussionService({
    db,
    queue,
    repo,
    settings,
    orchestrator,
    emit: () => undefined,
    probeNode: async () => ({ reachable: true, profiles: ["claude-review", "deepseek-discuss"] }),
    quota: new QuotaService({ fetch: async () => new Response("nope", { status: 500 }) }),
  });
  const dispatcher = createDispatcher({
    repo,
    orchestrator,
    db,
    queue,
    settings,
    emit: () => undefined,
    discussion: service,
  });
  const projectId = (await repo.createProject("议题")).id;

  const command = async (request: Record<string, unknown>): Promise<any> => {
    const result = (await dispatcher.handleCommand(request as never)) as any;
    assert.equal(result.ok, true, JSON.stringify(result));
    return result.data;
  };
  const waitState = async (roundId: string, state: string) => {
    for (let i = 0; i < 500; i += 1) {
      if (repo.getRound(roundId).state === state) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.fail(`round did not reach ${state}`);
  };
  const approve = (batch: { id: string; items: { approvalId: string; contentHash: string; model: unknown }[] }) =>
    command({
      type: "batch.approve",
      batchId: batch.id,
      expected: batch.items.map((item) => ({ approvalId: item.approvalId, contentHash: item.contentHash, model: item.model })),
    });
  /** 时间戳是毫秒精度：人不会在同一毫秒里又发言又盖章，测试里隔开一下 */
  const tick = () => new Promise((resolve) => setTimeout(resolve, 3));
  const note = async (content: string) => {
    await tick();
    await command({ type: "note.add", projectId, content });
    await tick();
  };
  const draft = (task: string, historyMode = "recent_with_summaries") =>
    command({ type: "round.draft", projectId, recipients: ["deepseek"], task, taskSource: "human", planVersionId: null, historyMode });
  const promptOf = (batch: { items: { approvalId: string }[] }) =>
    (db
      .prepare("SELECT s.content AS content, s.content_hash AS hash FROM approvals a JOIN prompt_snapshots s ON s.id = a.snapshot_id WHERE a.id = ?")
      .get(batch.items[0]!.approvalId) as { content: string; hash: string });
  const finish = async (roundId: string) => {
    await waitState(roundId, "AWAITING_SUMMARY");
    const batch = await command({ type: "round.summarize", roundId, summarizer: "claude" });
    const prompt = promptOf(batch).content;
    await approve(batch);
    await waitState(roundId, "SUMMARIZED");
    return prompt;
  };
  const close = async () => {
    db.close();
  };
  return { db, projectId, command, note, draft, approve, promptOf, finish, waitState, close };
}

const count = (text: string, part: string) => text.split(part).length - 1;

describe("C-62 两轮之间的话进之后轮次的 Prompt", () => {
  it("议题说明和两轮之间的话按时间顺序出现一次，作为边界内的用户发言", async () => {
    const h = await harness();
    await h.note("议题说明：想讨论离线同步");
    const first = await h.draft("第一轮任务甲");
    const firstPrompt = h.promptOf(first.batch).content;
    assert.equal(count(firstPrompt, "议题说明：想讨论离线同步"), 1);
    // 和历史里的用户发言同一套边界处理：在不可信边界里面
    const at = firstPrompt.indexOf("议题说明：想讨论离线同步");
    assert.ok(at < firstPrompt.lastIndexOf("</UNTRUSTED_DISCUSSION_DATA_"));
    assert.ok(!firstPrompt.includes("# 用户补充"));

    await h.approve(first.batch);
    const summaryPrompt = await h.finish(first.round.id);
    assert.equal(count(summaryPrompt, "议题说明：想讨论离线同步"), 1, "汇总者也要看到");

    await h.note("两轮之间：预算砍半");
    const second = await h.draft("第二轮任务乙");
    const secondPrompt = h.promptOf(second.batch).content;
    const order = ["议题说明：想讨论离线同步", "我的回答", "两轮之间：预算砍半"].map((part) => secondPrompt.indexOf(part));
    assert.ok(order.every((index) => index >= 0), String(order));
    assert.deepEqual(order, [...order].sort((a, b) => a - b));
    assert.equal(count(secondPrompt, "两轮之间：预算砍半"), 1);
    await h.close();
  });

  it("盖章后指纹不变；起草之后才说的话不进已起草的内容，重新起草和汇总才带上", async () => {
    const h = await harness();
    const created = await h.draft("任务");
    const before = h.promptOf(created.batch);
    await h.note("看过确认页之后才说的话");
    assert.deepEqual(h.promptOf(created.batch), before);

    const redrafted = await h.command({ type: "round.redraft", roundId: created.round.id });
    assert.equal(count(h.promptOf(redrafted.batch).content, "看过确认页之后才说的话"), 1);
    await h.approve(redrafted.batch);
    const summaryPrompt = await h.finish(created.round.id);
    assert.equal(count(summaryPrompt, "看过确认页之后才说的话"), 1);
    await h.close();
  });

  it("较早的轮换成摘要之后，轮外的原话照样带着", async () => {
    const h = await harness();
    await h.note("最早的议题说明");
    for (const task of ["一", "二", "三"]) {
      const created = await h.draft(task);
      await h.approve(created.batch);
      await h.finish(created.round.id);
    }
    const fourth = await h.draft("四");
    assert.ok(fourth.batch.compressedRounds.some((item: { roundIndex: number }) => item.roundIndex === 1));
    assert.equal(count(h.promptOf(fourth.batch).content, "最早的议题说明"), 1);
    await h.close();
  });
});
