import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AgentProfile, Message, Round } from "@room/schemas";
import { assembleDiscussionPrompt, type DiscussionHistoryRound } from "../src/discussion/prompt";

/** C-62：轮外发言的位置和长度上限 */

const projectId = "proj_01" as Round["projectId"];
const round = (index: number, state = "SUMMARIZED") => ({
  id: `round_${index}`,
  projectId,
  index,
  task: "任务",
  taskSource: "human",
  state,
  historyMode: "full",
  planVersionId: null,
  createdAt: `2026-01-0${index}T00:00:00.000Z`,
  finishedAt: state === "SUMMARIZED" || state === "VOIDED" ? `2026-01-0${index}T12:00:00.000Z` : null,
}) as Round;
const note = (id: string, createdAt: string, content: string) =>
  ({ id, projectId, kind: "human_note", roundId: null, content, createdAt }) as Message;
const historyRound = (index: number, state = "SUMMARIZED"): DiscussionHistoryRound => ({
  round: round(index, state),
  messages: [{ id: `msg_${index}`, projectId, kind: "agent_reply", sourceAgent: "codex", roundId: `round_${index}`, content: `第 ${index} 轮回答` } as Message],
  turns: [],
  summary: null,
});
const recipient = { profile: { id: "codex", displayName: "codex", roleNote: "" } as AgentProfile, onBehalfOf: null, extraMaterials: [] };
const assemble = (notes: Message[], history = [historyRound(1), historyRound(3)]) =>
  assembleDiscussionPrompt({ round: round(4, "DRAFT"), history, materials: [], notes, plan: null, nonce: "a".repeat(32) }, recipient);

describe("C-62 between-round notes", () => {
  it("interleaves notes with rounds by time, carries them past a voided round, and hashes deterministically", () => {
    const notes = [
      note("msg_a", "2026-01-01T06:00:00.000Z", "开头的话"),
      note("msg_b", "2026-01-02T06:00:00.000Z", "作废那轮前的话"),
      note("msg_c", "2026-01-03T18:00:00.000Z", "最后的话"),
    ];
    const history = [historyRound(1), historyRound(2, "VOIDED"), historyRound(3)];
    const prompt = assemble(notes, history);
    const order = ["开头的话", "第 1 轮回答", "作废那轮前的话", "第 3 轮回答", "最后的话"].map((part) => prompt.content.indexOf(part));
    assert.ok(order.every((index) => index >= 0), String(order));
    assert.deepEqual(order, [...order].sort((a, b) => a - b));
    assert.ok(!prompt.content.includes("第 2 轮回答"));
    assert.equal(assemble(notes, history).contentHash, prompt.contentHash);
  });

  it("keeps the first and newest notes within the budget and says how many were left out", () => {
    const big = (index: number) => note(`msg_${index}`, `2026-01-05T0${index}:00:00.000Z`, `发言${index}：` + "x".repeat(150_000));
    const prompt = assemble([note("msg_first", "2026-01-01T00:00:00.000Z", "议题说明"), big(1), big(2), big(3), big(4)]);
    assert.ok(prompt.content.includes("议题说明"));
    assert.ok(prompt.content.includes("发言4："));
    assert.ok(prompt.content.includes("发言3："));
    assert.ok(!prompt.content.includes("发言1："));
    assert.ok(!prompt.content.includes("发言2："));
    assert.match(prompt.content, /有 2 条较早的用户发言没有带上/);
    assert.ok(prompt.content.length < 500_000);
  });

  it("rejects a note that belongs to a round", () => {
    assert.throws(() => assemble([{ ...note("msg_x", "2026-01-01T00:00:00.000Z", "轮内"), roundId: "round_1" } as Message]), /between-round notes/);
  });
});
