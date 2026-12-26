import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AgentProfile, Message, Round, RoundSummary } from "@room/schemas";
import { assembleDiscussionPrompt, assembleSummaryPrompt, parseSummaryOutput, type DiscussionHistoryRound } from "../src/discussion/prompt";

/** C-62：汇总格式说明、宽松解析、解析失败的汇总不进后续 Prompt */

const projectId = "proj_01" as Round["projectId"];
const round = (index: number) => ({
  id: `round_${index}`,
  projectId,
  index,
  task: "任务",
  taskSource: "human",
  state: "SUMMARIZED",
  historyMode: "recent_with_summaries",
  planVersionId: null,
}) as Round;
const recipient = { profile: { id: "codex", displayName: "codex", roleNote: "" } as AgentProfile, onBehalfOf: null, extraMaterials: [] };

const historyRound = (index: number, parsed: boolean): DiscussionHistoryRound => {
  const reply = { id: `msg_${index}_r`, projectId, kind: "agent_reply", sourceAgent: "codex", roundId: `round_${index}`, content: `第 ${index} 轮回答` } as Message;
  const summary = {
    id: `msg_${index}_s`, projectId, kind: "summary", sourceAgent: "claude", roundId: `round_${index}`,
    content: parsed ? `第 ${index} 轮摘要正文` : `第 ${index} 轮坏掉的 JSON`,
  } as Extract<Message, { kind: "summary" }>;
  const report = parsed ? { points: [], risks: [], gaps: [], alternatives: [], extraInfoNotes: [] } : null;
  return {
    round: round(index),
    messages: [reply, summary],
    turns: [],
    summary: { message: summary, record: { roundId: round(index).id, messageId: summary.id, summarizer: "claude", report } as RoundSummary },
  };
};

describe("C-62 summary format", () => {
  it("tells the summarizer that risks and gaps are arrays of strings", () => {
    const prompt = assembleSummaryPrompt({ round: round(1), history: [], materials: [], plan: null, nonce: "a".repeat(32) }, recipient);
    assert.match(prompt.content, /risks、gaps、alternatives、extraInfoNotes 都是字符串数组/);
    const example = /最小完整示例：(\{.*\})/.exec(prompt.content)?.[1];
    assert.ok(example);
    const report = parseSummaryOutput(example)?.report;
    assert.ok(report && report.risks.length > 0 && report.gaps.length > 0, "示例要演示出 risks / gaps 的写法");
  });

  it("accepts objects with text in the string lists, omitted lists and omitted null fields", () => {
    const output = parseSummaryOutput(JSON.stringify({
      report: {
        points: [{ text: "要点", source: { kind: "human" }, stances: [{ agent: "codex", stance: "agree" }] }],
        risks: [{ text: "风险一", source: { kind: "summarizer" }, stances: [] }, "风险二"],
        gaps: null,
      },
      planContent: "# 方案",
    }));
    assert.deepEqual(output?.report.risks, ["风险一", "风险二"]);
    assert.deepEqual(output?.report.gaps, []);
    assert.deepEqual(output?.report.alternatives, []);
    assert.equal(output?.report.points[0]?.stances[0]?.note, null);
    assert.equal(output?.report.points[0]?.stances[0]?.bySubstituteFor, null);
    assert.equal(output?.planContent, "# 方案");
  });

  it("still rejects what cannot be read", () => {
    for (const report of [{ points: [], risks: [{ title: "没有 text" }] }, { points: [], risks: "一段话" }, { risks: [] }]) {
      assert.equal(parseSummaryOutput(JSON.stringify({ report })), null, JSON.stringify(report));
    }
  });

  it("leaves an unparsed summary out of later prompts and keeps that round in full", () => {
    const history = [historyRound(1, false), historyRound(2, true), historyRound(3, false)];
    const prompt = assembleDiscussionPrompt({ round: round(4), history, materials: [], plan: null, nonce: "b".repeat(32) }, recipient);
    assert.ok(!prompt.content.includes("坏掉的 JSON"));
    assert.ok(prompt.content.includes("第 1 轮回答"), "旧轮没有可用摘要时保留全文");
    assert.ok(prompt.content.includes("第 3 轮回答"));
    assert.ok(prompt.content.includes("第 2 轮摘要正文"));
    assert.deepEqual(prompt.compressedRounds, []);
  });
});
