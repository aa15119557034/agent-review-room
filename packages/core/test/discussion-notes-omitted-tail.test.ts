import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AgentProfile, Message, Round } from "@room/schemas";
import { assembleDiscussionPrompt } from "../src/discussion/prompt";

/** C-66：第一条轮外发言占满上限时，后面的虽然带不上，仍要说明省略了几条 */

const projectId = "proj_01" as Round["projectId"];
const note = (id: string, createdAt: string, content: string) =>
  ({ id, projectId, kind: "human_note", roundId: null, content, createdAt }) as Message;

describe("C-66 omitted trailing notes", () => {
  it("says how many later notes were left out when none of them fits", () => {
    const round = {
      id: "round_1", projectId, index: 1, task: "任务", taskSource: "human", state: "DRAFT",
      historyMode: "full", planVersionId: null, createdAt: "2026-01-02T00:00:00.000Z", finishedAt: null,
    } as Round;
    const prompt = assembleDiscussionPrompt({
      round, history: [], materials: [], plan: null, nonce: "a".repeat(32),
      notes: [
        note("msg_first", "2026-01-01T00:00:00.000Z", "议题说明" + "x".repeat(399_990)),
        note("msg_a", "2026-01-01T01:00:00.000Z", "后来的话甲".repeat(10)),
        note("msg_b", "2026-01-01T02:00:00.000Z", "后来的话乙".repeat(10)),
      ],
    }, { profile: { id: "codex", displayName: "codex", roleNote: "" } as AgentProfile, onBehalfOf: null, extraMaterials: [] });
    assert.ok(!prompt.content.includes("后来的话"));
    assert.match(prompt.content, /有 2 条之后的用户发言没有带上/);
    assert.ok(prompt.content.indexOf("议题说明") < prompt.content.indexOf("有 2 条之后的用户发言"));
  });
});
