import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import type { AgentAdapter } from "@room/core";
import { createRoundDraft, insertChatMessage, insertProjectNote, openDatabase, retractChatMessage, RoundDraftError, type RunRow, ulid, WriteQueue } from "@room/db";
import { sha256Hex } from "@room/core";
import { NotesService } from "../src/main/notes";
import { ControlEvent, DEFAULT_AGENT_MODEL_SETTINGS, type AgentEvent, type BatchModel, type ModelOption, type ProfileModels } from "@room/schemas";
import { DiscussionService, type NodeProbeResult } from "../src/main/discussion";
import { createDispatcher } from "../src/main/ipc";
import { QuotaService } from "../src/main/quota";
import { RunOrchestrator } from "../src/main/orchestrator";
import { Repository } from "../src/main/repository";
import { SettingsStore, type SafeStorageLike } from "../src/main/settings";

/**
 * DiscussionService 的接线（D-22 / PR B）：
 * round.draft → batch.approve →（Run 真跑）→ round.summarize → 再盖章 → summary。
 *
 * 用真实的 RunOrchestrator + 假适配器，这样「盖章 → 起跑 → 收尾推事件」整条链都会被走到；
 * 节点健康检查用注入的 probeNode，不打网络。
 */

const dirs: string[] = [];
after(() => {
  for (const d of dirs) {
    try {
      rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      // Windows 句柄延迟
    }
  }
});

const NODE_URL = "http://127.0.0.1:7420";
const ANSWER = [{ type: "message_complete", text: "我的回答" }, { type: "completed" }];
/** 汇总者按 X-20 的约定输出一个 JSON；解析出来要有 report 和方案草稿 */
const SUMMARY_JSON = JSON.stringify({
  report: {
    points: [
      {
        text: "要点一",
        source: { kind: "human" },
        stances: [{ agent: "deepseek", stance: "agree", note: null, bySubstituteFor: null }],
      },
    ],
    risks: ["风险一"],
    gaps: [],
    alternatives: [],
    extraInfoNotes: [],
  },
  planContent: "# 方案 v1\n第一版",
});

const fakeSafeStorage: SafeStorageLike = {
  isEncryptionAvailable: () => true,
  encryptString: (plain) => Buffer.from("enc:" + plain, "utf8"),
  decryptString: (enc) => enc.toString("utf8").slice(4),
};

const event = (runId: string, seq: number, rest: Record<string, unknown>): AgentEvent =>
  ({ eventId: "adapter-" + seq, runId, seq, ts: new Date().toISOString(), ...rest }) as AgentEvent;

function fakeAdapter(run: AgentAdapter["run"]): AgentAdapter {
  return {
    id: "fake",
    kind: "api",
    initialize: async () => ({ streaming: true, permissionRequests: false, readOnly: true }),
    startSession: async () => ({ sessionId: "sess_1", adapterId: "fake" }),
    closeSession: async () => undefined,
    run,
  };
}

const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

interface Harness {
  db: ReturnType<typeof openDatabase>;
  dispatcher: ReturnType<typeof createDispatcher>;
  repo: Repository;
  orchestrator: RunOrchestrator;
  events: ControlEvent[];
  started: RunRow[];
  /** 节点探针被调用了几次、探的哪个 profile（用来验证按节点去重） */
  probeCalls: string[];
  settings: SettingsStore;
  queue: WriteQueue;
  projectId: string;
}

async function makeHarness(options: {
  probe?: (params: { baseUrl: string; token: string; profileId: string }) => Promise<NodeProbeResult>;
  scripts?: Map<string, Record<string, unknown>[]>;
  /** 这些 adapter_id 的 Run 不自己结束，一直等到被 abort（测暂停 / 打断 / 结束本轮用） */
  holdProfiles?: string[];
  /** C-40：节点 health 上报的 profileModels；不传 = 老节点 */
  profileModels?: ProfileModels[];
  /** D-32：节点额度端点返回什么；不传 = 读不到（未知） */
  quota?: "ok" | "exhausted" | "unknown" | "missing";
  /** D-32：按 profile 覆盖（没列到的用 quota 或「未知」） */
  quotaByProfile?: Record<string, "ok" | "exhausted" | "unknown" | "missing">;
  /** C-42c：voices.list 返回的声音；不传 = 不校验 */
  voices?: VoiceOption[];
} = {}): Promise<Harness> {
  const dir = mkdtempSync(join(tmpdir(), "room-discussion-ipc-"));
  dirs.push(dir);
  const db = openDatabase(join(dir, "test.db"));
  const queue = new WriteQueue();
  const repo = new Repository(db, queue);
  const settings = new SettingsStore(join(dir, "settings.json"), fakeSafeStorage);
  settings.updateReviewerNode({ baseUrl: NODE_URL, profileId: "claude-review", token: "t".repeat(40) });
  // 多节点（D-22c）：agents 都在 controller-local 上，凭据按节点存
  settings.upsertNode("controller-local", { baseUrl: NODE_URL, token: "t".repeat(40) });

  const now = new Date().toISOString();
  db.prepare("INSERT INTO nodes (id, display_name, base_url, created_at) VALUES (?, ?, ?, ?)").run(
    "controller-local",
    "主控机",
    NODE_URL,
    now,
  );
  const addAgent = db.prepare(
    "INSERT INTO agents (id, display_name, color, role_note, can_discuss, can_summarize, node_id, profile_id, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, 'controller-local', ?, ?, ?)",
  );
  addAgent.run("claude", "C酱", "#a0522d", "汇总者：找出一致、分歧和遗漏", 1, 1, "claude-review", now, now);
  addAgent.run("deepseek", "DeepSeek", "#2f5aa0", "后端视角：关注一致性", 1, 0, "deepseek-discuss", now, now);
  addAgent.run("codex", "Codex", "#1f6b55", "务实派：关注实现成本", 1, 0, "codex-discuss", now, now);

  const events: ControlEvent[] = [];
  // 每条 emit 都过一次契约校验：事件形状不对，测试立刻失败
  const record = (e: ControlEvent): void => {
    events.push(ControlEvent.parse(e));
  };
  const started: RunRow[] = [];
  const scripts = options.scripts ?? new Map<string, Record<string, unknown>[]>();
  const probeCalls: string[] = [];
  const nodeProbe =
    options.probe ??
    (async () => ({
      reachable: true,
      profiles: ["claude-review", "deepseek-discuss", "codex-discuss"],
      ...(options.profileModels === undefined ? {} : { profileModels: options.profileModels }),
    }));
  const probe = async (params: { baseUrl: string; token: string; profileId: string }): Promise<NodeProbeResult> => {
    probeCalls.push(params.profileId);
    return nodeProbe(params);
  };

  let service: DiscussionService | null = null;
  const orchestrator = new RunOrchestrator({
    db,
    queue,
    emit: record,
    getRun: (runId) => db.prepare("SELECT * FROM runs WHERE id = ?").get(runId) as never,
    adapterFactory: async (run) => {
      started.push(run);
      if ((options.holdProfiles ?? []).includes(run.adapter_id)) {
        return fakeAdapter(async function* (_sessionId, runId, _input, opts) {
          let seq = 0;
          // 先吐脚本里的内容（测试里用 message_delta 模拟"已经写了半页"），再挂住等 abort
          for (const part of scripts.get(run.adapter_id) ?? []) yield event(runId, seq++, part);
          if (!opts.signal.aborted) {
            await new Promise<void>((resolve) => {
              opts.signal.addEventListener("abort", () => resolve(), { once: true });
            });
          }
          yield event(runId, seq++, { type: "cancelled", reason: "aborted" });
        });
      }
      const script = scripts.get(run.adapter_id) ?? ANSWER;
      return fakeAdapter(async function* (_sessionId, runId) {
        let seq = 0;
        for (const part of script) yield event(runId, seq++, part);
      });
    },
    onDiscussionSettled: (settlement) => service?.settled(settlement),
  });

  const quotaReadAt = new Date().toISOString();
  const quotaBody =
    options.quota === "exhausted"
      ? { fiveHour: { usedPercent: 100, windowMinutes: 300, resetsAt: null }, weekly: null, creditsInUse: null, readAt: quotaReadAt }
      : { fiveHour: { usedPercent: 12, windowMinutes: 300, resetsAt: null }, weekly: null, creditsInUse: null, readAt: quotaReadAt };
  const quotaService = new QuotaService({
    fetch: async (input: string | URL | Request) => {
      const url = String(input);
      const profileId = /\/v1\/profiles\/([^/]+)\/quota$/.exec(url)?.[1] ?? "";
      const mode = options.quotaByProfile?.[profileId] ?? options.quota;
      if (mode === "missing") return new Response("not configured", { status: 404 });
      if (mode === undefined || mode === "unknown") return new Response("nope", { status: 500 });
      const body =
        mode === "exhausted"
          ? { ...quotaBody, fiveHour: { usedPercent: 100, windowMinutes: 300, resetsAt: null } }
          : quotaBody;
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  service = new DiscussionService({ db, queue, repo, settings, orchestrator, emit: record, probeNode: probe, quota: quotaService, notes: new NotesService({ db, queue, emit: record }), voices: options.voices === undefined ? undefined : () => options.voices! });

  const dispatcher = createDispatcher({
    repo,
    settings,
    orchestrator,
    discussion: service,
    appVersion: "0.0.0-test",
    recoveredRuns: 0,
    emit: record,
  });

  const project = await dispatcher.handleCommand({ type: "project.create", name: "议题" });
  const projectId = (project as { data: { id: string } }).data.id;
  return { db, dispatcher, repo, orchestrator, events, started, probeCalls, settings, queue, projectId };
}

function draft(
  h: Harness,
  recipients: string[],
  extra: Partial<{
    projectId: string;
    task: string;
    planVersionId: string | null;
    historyMode: "recent_with_summaries" | "full";
    substitutes: { absent: string; substitute: string }[];
  }> = {},
) {
  return h.dispatcher.handleCommand({
    type: "round.draft",
    projectId: extra.projectId ?? h.projectId,
    recipients,
    task: extra.task ?? "各自说说怎么做",
    taskSource: "human",
    planVersionId: extra.planVersionId ?? null,
    historyMode: extra.historyMode ?? "recent_with_summaries",
    ...(extra.substitutes === undefined ? {} : { substitutes: extra.substitutes }),
  });
}

function failure(result: { ok: boolean }): { error: string; message: string } {
  return result.ok ? { error: "ok", message: "" } : (result as unknown as { error: string; message: string });
}

async function waitFor(check: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + 4_000;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("timeout waiting for " + what);
}

/** 后台 Run 还在收尾时关库会撞上 "connection is not open"，所以先等它跑完 */
async function close(h: Harness): Promise<void> {
  await waitFor(() => h.orchestrator.activeCount() === 0, "orchestrator idle");
  h.db.close();
}

interface BatchLike {
  id: string;
  items: { approvalId: string; contentHash: string; model: BatchModel | null }[];
}

const expectedOf = (item: BatchLike["items"][number]) => ({
  approvalId: item.approvalId,
  contentHash: item.contentHash,
  model: item.model === null ? null : { model: item.model.model, effort: item.model.effort },
});

async function approveBatchOf(h: Harness, batch: BatchLike) {
  return h.dispatcher.handleCommand({
    type: "batch.approve",
    batchId: batch.id,
    expected: batch.items.map((item) => ({
      approvalId: item.approvalId,
      contentHash: item.contentHash,
      model: item.model === null ? null : { model: item.model.model, effort: item.model.effort },
    })),
  });
}

async function summarizeOf(h: Harness, roundId: string, summarizer: string) {
  return h.dispatcher.handleCommand({ type: "round.summarize", roundId, summarizer });
}

/** 走完「起草 → 盖章 → 汇总 → 盖章」，拿到汇总产出的方案 v1 */
async function makePlan(h: Harness): Promise<{ planId: string; contentHash: string }> {
  const created = (await draft(h, ["deepseek"])) as unknown as { data: { round: { id: string }; batch: BatchLike } };
  const roundId = created.data.round.id;
  await approveBatchOf(h, created.data.batch);
  await waitFor(
    () => (h.db.prepare("SELECT state FROM rounds WHERE id = ?").get(roundId) as { state: string }).state === "AWAITING_SUMMARY",
    "awaiting summary",
  );
  const requested = (await summarizeOf(h, roundId, "claude")) as unknown as { data: BatchLike };
  await approveBatchOf(h, requested.data);
  await waitFor(
    () => (h.db.prepare("SELECT state FROM rounds WHERE id = ?").get(roundId) as { state: string }).state === "SUMMARIZED",
    "summarized",
  );
  const plans = (await h.dispatcher.handleQuery({ type: "plans.list", projectId: h.projectId })) as {
    data: { id: string; contentHash: string }[];
  };
  return { planId: plans.data[0]!.id, contentHash: plans.data[0]!.contentHash };
}

describe("round.draft：起草一轮", () => {
  it("两个收件人 → 一份待盖章的 initial 批次，Prompt 由 core 拼好并带不可信边界", async () => {
    const h = await makeHarness();
    const result = await draft(h, ["deepseek", "codex"]);

    assert.equal(result.ok, true, JSON.stringify(result));
    const data = (result as unknown as { data: { round: any; batch: any } }).data;
    assert.equal(data.round.state, "DRAFT");
    assert.equal(data.round.index, 1);
    assert.deepEqual(data.round.recipients, ["deepseek", "codex"]);
    assert.equal(data.batch.kind, "initial");
    assert.equal(data.batch.state, "READY_FOR_REVIEW");
    assert.equal(data.batch.items.length, 2);

    const snapshots = h.db
      .prepare("SELECT content, content_hash, reviewer_agent, nonce FROM prompt_snapshots ORDER BY reviewer_agent")
      .all() as { content: string; content_hash: string; reviewer_agent: string; nonce: string }[];
    assert.deepEqual(snapshots.map((s) => s.reviewer_agent), ["codex", "deepseek"]);
    for (const snapshot of snapshots) {
      assert.equal(snapshot.content_hash, sha(snapshot.content));
      assert.match(snapshot.content, /# 不可信资料/);
      assert.match(snapshot.content, /各自说说怎么做/);
    }
    assert.match(snapshots[0]!.content, /Codex/);
    assert.match(snapshots[1]!.content, /DeepSeek/);
    // 两个收件人在同一个节点上：只探一次
    assert.equal(h.probeCalls.length, 1, "同一个节点只探一次");

    // 事件：轮、批次、每个 Turn、每个 Approval
    assert.ok(h.events.some((e) => e.type === "round.updated"));
    assert.equal(h.events.filter((e) => e.type === "turn.updated").length, 2);
    assert.equal(h.events.filter((e) => e.type === "approval.updated").length, 2);
    assert.ok(h.events.some((e) => e.type === "batch.updated"));
    await close(h);
  });

  it("已经有一轮没结束时返回 invalid_state", async () => {
    const h = await makeHarness();
    assert.equal((await draft(h, ["deepseek"])).ok, true);

    const second = await draft(h, ["codex"]);
    assert.equal(second.ok, false);
    assert.equal(failure(second).error, "invalid_state");
    await close(h);
  });
});

describe("round.draft：收件人不可用", () => {
  it("没配置的参与者", async () => {
    const h = await makeHarness();
    const result = await draft(h, ["ghost"]);
    assert.equal(failure(result).error, "agent_unavailable");
    assert.match(failure(result).message, /ghost/);
    await close(h);
  });

  it("被手动暂停的参与者", async () => {
    const h = await makeHarness();
    h.db.prepare("UPDATE agents SET paused_by_user = 1 WHERE id = 'codex'").run();
    const result = await draft(h, ["deepseek", "codex"]);
    assert.equal(failure(result).error, "agent_unavailable");
    assert.match(failure(result).message, /Codex/);
    await close(h);
  });

  it("节点离线", async () => {
    const h = await makeHarness({
      probe: async () => ({ reachable: false, profiles: [], message: "connection refused" }),
    });
    const result = await draft(h, ["deepseek"]);
    assert.equal(failure(result).error, "agent_unavailable");
    assert.match(failure(result).message, /离线/);
    await close(h);
  });

  it("节点上没有这个 profile", async () => {
    const h = await makeHarness({ probe: async () => ({ reachable: true, profiles: ["claude-review"] }) });
    const result = await draft(h, ["deepseek"]);
    assert.equal(failure(result).error, "agent_unavailable");
    assert.match(failure(result).message, /profile/);
    await close(h);
  });

  it("上一轮额度缺席过、之后读不到额度 → 下一轮恢复参加；再撞上用尽照常记缺席、可让替补重试（C-69）", async () => {
    const h = await makeHarness({
      scripts: new Map([["remote:deepseek-discuss", [{ type: "error", reason: "quota_exhausted" }]]]),
    });
    const created = await draft(h, ["deepseek"]);
    const data = (created as unknown as { data: { batch: { items: { approvalId: string; contentHash: string }[] } } }).data;
    const approved = await h.dispatcher.handleCommand({
      type: "batch.approve",
      batchId: (created as unknown as { data: { batch: { id: string } } }).data.batch.id,
      expected: data.batch.items.map((item) => (expectedOf(item))),
    });
    assert.equal(approved.ok, true);

    await waitFor(
      () => (h.db.prepare("SELECT outcome FROM turns").get() as { outcome: string }).outcome === "absent_quota",
      "quota turn",
    );
    // 这一轮结束（模拟汇总过 / 作废）。节点读不到额度：换一个议题起草，他照样参加
    h.db.prepare("UPDATE rounds SET state = 'SUMMARIZED'").run();
    const other = await h.dispatcher.handleCommand({ type: "project.create", name: "另一个议题" });
    const otherProjectId = (other as { data: { id: string } }).data.id;
    const next = (await draft(h, ["deepseek"], { projectId: otherProjectId })) as unknown as {
      ok: boolean;
      data: { round: { id: string }; batch: BatchLike };
    };
    assert.equal(next.ok, true, JSON.stringify(next));

    // 又撞上用尽：照常记缺席，可以让替补代答
    const roundId = next.data.round.id;
    await approveBatchOf(h, next.data.batch);
    await waitFor(
      () => (h.db.prepare("SELECT outcome FROM turns WHERE round_id = ?").get(roundId) as { outcome: string }).outcome === "absent_quota",
      "second quota turn",
    );
    const retried = (await h.dispatcher.handleCommand({ type: "round.retry", roundId, agent: "deepseek", substitute: "claude" })) as any;
    assert.equal(retried.ok, true, JSON.stringify(retried));
    assert.equal(retried.data.items[0].onBehalfOf, "deepseek");
    await close(h);
  });

  it("汇总时撞过用尽、之后读不到额度也恢复参加（C-69）", async () => {
    const h = await makeHarness();
    const now = new Date().toISOString();
    const roundId = "rnd_" + ulid();
    const snapshotId = "snap_" + ulid();
    const approvalId = "apr_" + ulid();
    const batchId = "bat_" + ulid();
    h.db
      .prepare(
        "INSERT INTO prompt_snapshots (id, project_id, content, content_hash, nonce, contribution_ids, task_instruction, " +
          "reviewer_agent, adapter_version, token_estimate, created_at) " +
          "VALUES (?, ?, '汇总 Prompt', ?, '0123456789abcdef', '[]', '旧任务', 'claude', 'discussion-v2', 1, ?)",
      )
      .run(snapshotId, h.projectId, sha("汇总 Prompt"), now);
    h.db
      .prepare("INSERT INTO approvals (id, project_id, snapshot_id, state, created_at) VALUES (?, ?, ?, 'APPROVED', ?)")
      .run(approvalId, h.projectId, snapshotId, now);
    h.db
      .prepare(
        "INSERT INTO rounds (id, project_id, round_index, state, task, task_source, recipients, history_mode, created_at) " +
          "VALUES (?, ?, 1, 'SUMMARIZED', '上一轮', 'human', '[\"deepseek\"]', 'recent_with_summaries', ?)",
      )
      .run(roundId, h.projectId, now);
    h.db
      .prepare(
        "INSERT INTO batches (id, project_id, round_id, kind, state, created_at) VALUES (?, ?, ?, 'summary', 'APPROVED', ?)",
      )
      .run(batchId, h.projectId, roundId, now);
    h.db
      .prepare(
        "INSERT INTO turns (id, round_id, batch_id, agent, is_summary, approval_id, run_id, outcome, created_at, finished_at) " +
          "VALUES (?, ?, ?, 'claude', 1, ?, NULL, 'absent_quota', ?, ?)",
      )
      .run("turn_" + ulid(), roundId, batchId, approvalId, now, now);

    const statuses = (await h.dispatcher.handleQuery({ type: "agents.status" })) as any;
    const claude = statuses.data.find((status: any) => status.agent === "claude");
    assert.equal(claude.availability, "available");

    const result = await draft(h, ["claude"]);
    assert.equal(result.ok, true, JSON.stringify(result));
    await close(h);
  });

  it("额度缺席不粘住：读不到或读到 ok 都恢复，读到用尽仍缺席（C-69）", async () => {
    const old = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
    for (const quota of ["unknown", "ok"] as const) {
      const recovered = await makeHarness({ quota });
      seedAbsentTurn(recovered, "deepseek", old);
      const allowed = await draft(recovered, ["deepseek"]);
      assert.equal(allowed.ok, true, quota + ": " + JSON.stringify(allowed));
      await close(recovered);
    }

    const stuck = await makeHarness({ quota: "exhausted" });
    seedAbsentTurn(stuck, "deepseek", old);
    const refused = await draft(stuck, ["deepseek"]);
    assert.equal(failure(refused).error, "agent_unavailable", JSON.stringify(refused));
    assert.match(failure(refused).message, /额度用尽/);
    await close(stuck);
  });

  it("撞上用尽后丢掉缓存的读数，下一次按节点现在报的算（C-69）", async () => {
    const quotaByProfile: Record<string, "ok" | "exhausted"> = { "deepseek-discuss": "ok" };
    const h = await makeHarness({
      quotaByProfile,
      scripts: new Map([["remote:deepseek-discuss", [{ type: "error", reason: "quota_exhausted" }]]]),
    });
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { batch: BatchLike } };
    await approveBatchOf(h, created.data.batch);
    await waitFor(
      () => (h.db.prepare("SELECT outcome FROM turns").get() as { outcome: string }).outcome === "absent_quota",
      "quota turn",
    );
    h.db.prepare("UPDATE rounds SET state = 'SUMMARIZED'").run();

    // Run 之前缓存的是 ok；节点现在报用尽，不能等缓存过期才认
    quotaByProfile["deepseek-discuss"] = "exhausted";
    const refused = await draft(h, ["deepseek"]);
    assert.equal(failure(refused).error, "agent_unavailable", JSON.stringify(refused));
    assert.match(failure(refused).message, /额度用尽/);
    await close(h);
  });
});

describe("batch.approve：一次盖章 = N 个 Run", () => {
  it("整批批准、起 Run、收尾后推 message.created / turn.updated / round.updated", async () => {
    const h = await makeHarness();
    const created = (await draft(h, ["deepseek", "codex"])) as unknown as {
      data: { round: { id: string }; batch: { id: string; items: { approvalId: string; contentHash: string }[] } };
    };

    const result = await h.dispatcher.handleCommand({
      type: "batch.approve",
      batchId: created.data.batch.id,
      expected: created.data.batch.items.map((item) => (expectedOf(item))),
    });

    assert.equal(result.ok, true, JSON.stringify(result));
    const approved = (result as unknown as { data: { batch: any; turns: any[] } }).data;
    assert.equal(approved.batch.state, "APPROVED");
    assert.equal(approved.turns.length, 2);
    assert.ok(approved.turns.every((turn) => turn.outcome === "running" && turn.runId !== null));

    const round = (h.db.prepare("SELECT state FROM rounds WHERE id = ?").get(created.data.round.id) as { state: string }).state;
    assert.equal(round, "RUNNING");
    await waitFor(() => h.started.length === 2, "two runs started");
    assert.equal(h.started.length, 2, "每个 Run 都交给 Orchestrator");

    await waitFor(
      () =>
        (h.db.prepare("SELECT count(*) AS n FROM turns WHERE outcome = 'answered'").get() as { n: number }).n === 2,
      "two answered turns",
    );

    assert.equal(
      (h.db.prepare("SELECT state FROM rounds WHERE id = ?").get(created.data.round.id) as { state: string }).state,
      "AWAITING_SUMMARY",
    );
    const messages = h.db.prepare("SELECT kind, content FROM messages WHERE kind = 'agent_reply'").all() as {
      kind: string;
      content: string;
    }[];
    assert.deepEqual(messages.map((m) => m.content), ["我的回答", "我的回答"]);
    assert.equal(h.events.filter((e) => e.type === "message.created").length, 2);
    assert.ok(h.events.some((e) => e.type === "round.updated" && (e as any).round.state === "AWAITING_SUMMARY"));
    await close(h);
  });

  it("指纹对不上就整批不发（stale_snapshot），一个 Run 都不起", async () => {
    const h = await makeHarness();
    const created = (await draft(h, ["deepseek"])) as unknown as {
      data: { batch: { id: string; items: { approvalId: string; contentHash: string }[] } };
    };

    const result = await h.dispatcher.handleCommand({
      type: "batch.approve",
      batchId: created.data.batch.id,
      expected: [{ ...expectedOf(created.data.batch.items[0]!), contentHash: "b".repeat(64) }],
    });

    assert.equal(failure(result).error, "stale_snapshot");
    assert.equal(h.started.length, 0);
    assert.equal((h.db.prepare("SELECT count(*) AS n FROM runs").get() as { n: number }).n, 0);
    await close(h);
  });

  it("重复盖章返回 already_decided", async () => {
    const h = await makeHarness();
    const created = (await draft(h, ["deepseek"])) as unknown as {
      data: { batch: { id: string; items: { approvalId: string; contentHash: string }[] } };
    };
    const expected = created.data.batch.items.map((item) => (expectedOf(item)));
    assert.equal((await h.dispatcher.handleCommand({ type: "batch.approve", batchId: created.data.batch.id, expected })).ok, true);

    const again = await h.dispatcher.handleCommand({ type: "batch.approve", batchId: created.data.batch.id, expected });
    assert.equal(failure(again).error, "already_decided");
    await close(h);
  });
});

describe("round.summarize：汇总也要盖章", () => {
  it("先挡掉不能汇总的人；盖章后写 summary 消息与 RoundSummary，轮变 SUMMARIZED", async () => {
    const h = await makeHarness({
      scripts: new Map([["remote:claude-review", [{ type: "message_complete", text: SUMMARY_JSON }, { type: "completed" }]]]),
    });
    const created = (await draft(h, ["deepseek"])) as unknown as {
      data: { round: { id: string }; batch: { id: string; items: { approvalId: string; contentHash: string }[] } };
    };
    const roundId = created.data.round.id;
    await h.dispatcher.handleCommand({
      type: "batch.approve",
      batchId: created.data.batch.id,
      expected: created.data.batch.items.map((item) => (expectedOf(item))),
    });
    await waitFor(
      () => (h.db.prepare("SELECT state FROM rounds WHERE id = ?").get(roundId) as { state: string }).state === "AWAITING_SUMMARY",
      "awaiting summary",
    );

    // 没有开启「可以做汇总」的人
    const unavailable = await h.dispatcher.handleCommand({ type: "round.summarize", roundId, summarizer: "deepseek" });
    assert.equal(failure(unavailable).error, "agent_unavailable");

    const requested = await h.dispatcher.handleCommand({ type: "round.summarize", roundId, summarizer: "claude" });
    assert.equal(requested.ok, true, JSON.stringify(requested));
    const batch = (requested as unknown as { data: any }).data;
    assert.equal(batch.kind, "summary");
    assert.equal(batch.state, "READY_FOR_REVIEW");
    assert.equal(batch.items.length, 1);
    assert.equal(
      (h.db.prepare("SELECT is_summary FROM turns WHERE batch_id = ?").get(batch.id) as { is_summary: number }).is_summary,
      1,
    );

    const approved = await h.dispatcher.handleCommand({
      type: "batch.approve",
      batchId: batch.id,
      expected: batch.items.map((item: any) => (expectedOf(item))),
    });
    assert.equal(approved.ok, true, JSON.stringify(approved));

    await waitFor(
      () => (h.db.prepare("SELECT state FROM rounds WHERE id = ?").get(roundId) as { state: string }).state === "SUMMARIZED",
      "summarized",
    );
    const summaryMessage = h.db.prepare("SELECT kind, content FROM messages WHERE kind = 'summary'").get() as {
      kind: string;
      content: string;
    };
    // 全文照存（JSON 也是原文），结构化部分另存
    assert.equal(summaryMessage.content, SUMMARY_JSON);
    const summary = h.db.prepare("SELECT summarizer, answered, expected, report, plan_version_id FROM round_summaries").get() as {
      summarizer: string;
      answered: number;
      expected: number;
      report: string;
      plan_version_id: string;
    };
    assert.equal(summary.summarizer, "claude");
    assert.equal(summary.answered, 1);
    assert.equal(summary.expected, 1);
    assert.deepEqual(JSON.parse(summary.report).risks, ["风险一"]);
    assert.ok(h.events.some((e) => e.type === "summary.created"));

    // 汇总顺带产生的方案草稿 + plan.updated
    const plan = h.db.prepare("SELECT version, state, content, based_on_round_id FROM plan_versions WHERE id = ?").get(
      summary.plan_version_id,
    ) as { version: number; state: string; content: string; based_on_round_id: string };
    assert.deepEqual(plan, {
      version: 1,
      state: "DRAFT",
      content: "# 方案 v1\n第一版",
      based_on_round_id: roundId,
    });
    assert.ok(h.events.some((e) => e.type === "plan.updated"));

    // 下一轮起草时，第 1 轮的记录会进 Prompt（最近两轮发全文）
    const next = await draft(h, ["codex"]);
    assert.equal(next.ok, true, JSON.stringify(next));
    const prompt = h.db
      .prepare("SELECT content FROM prompt_snapshots ORDER BY created_at DESC LIMIT 1")
      .get() as { content: string };
    assert.match(prompt.content, /第 1 轮/);
    assert.match(prompt.content, /我的回答/);
    await close(h);
  });

  it("轮不在待汇总 / 没有任何回答时返回 invalid_state", async () => {
    const h = await makeHarness();
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { round: { id: string } } };
    const roundId = created.data.round.id;

    const draftState = await h.dispatcher.handleCommand({ type: "round.summarize", roundId, summarizer: "claude" });
    assert.equal(failure(draftState).error, "invalid_state");

    h.db.prepare("UPDATE rounds SET state = 'AWAITING_SUMMARY' WHERE id = ?").run(roundId);
    const noAnswers = await h.dispatcher.handleCommand({ type: "round.summarize", roundId, summarizer: "claude" });
    assert.equal(failure(noAnswers).error, "invalid_state");
    assert.match(failure(noAnswers).message, /没有任何回答/);
    await close(h);
  });
});

describe("讨论室读取（rounds.list / rounds.get / batches.get / plans.list / agents.status）", () => {
  async function approveBatchOf(h: Harness, batch: { id: string; items: { approvalId: string; contentHash: string }[] }) {
    return h.dispatcher.handleCommand({
      type: "batch.approve",
      batchId: batch.id,
      expected: batch.items.map((item) => (expectedOf(item))),
    });
  }

  it("起草之后：rounds.list / rounds.get / batches.get 都能读出轮、批次、Turn 和逐字 Snapshot", async () => {
    const h = await makeHarness();
    const created = (await draft(h, ["deepseek", "codex"])) as unknown as {
      data: { round: { id: string }; batch: { id: string; items: { approvalId: string; contentHash: string }[] } };
    };
    const { round, batch } = created.data;

    const listed = (await h.dispatcher.handleQuery({ type: "rounds.list", projectId: h.projectId })) as any;
    assert.equal(listed.ok, true, JSON.stringify(listed));
    assert.equal(listed.data.length, 1);
    assert.equal(listed.data[0].id, round.id);
    assert.equal(listed.data[0].state, "DRAFT");

    const got = (await h.dispatcher.handleQuery({ type: "rounds.get", roundId: round.id })) as any;
    assert.equal(got.ok, true, JSON.stringify(got));
    assert.equal(got.data.round.id, round.id);
    assert.equal(got.data.batches.length, 1);
    assert.equal(got.data.batches[0].id, batch.id);
    assert.equal(got.data.turns.length, 2);
    assert.equal(got.data.summary, null);

    const batchView = (await h.dispatcher.handleQuery({ type: "batches.get", batchId: batch.id })) as any;
    assert.equal(batchView.ok, true, JSON.stringify(batchView));
    assert.equal(batchView.data.batch.id, batch.id);
    assert.equal(batchView.data.snapshots.length, 2);
    const hashes = new Set(batchView.data.batch.items.map((item: any) => item.contentHash));
    for (const snapshot of batchView.data.snapshots) {
      assert.equal(snapshot.contentHash, sha(snapshot.content), "逐字查看的内容要能对上指纹");
      assert.equal(hashes.has(snapshot.contentHash), true);
    }
    await close(h);
  });

  it("汇总之后：rounds.get.summary 与 plans.list 能读到 RoundSummary 和方案 v1", async () => {
    const h = await makeHarness({
      scripts: new Map([["remote:claude-review", [{ type: "message_complete", text: SUMMARY_JSON }, { type: "completed" }]]]),
    });
    const created = (await draft(h, ["deepseek"])) as unknown as {
      data: { round: { id: string }; batch: { id: string; items: { approvalId: string; contentHash: string }[] } };
    };
    const roundId = created.data.round.id;
    await approveBatchOf(h, created.data.batch);
    await waitFor(
      () => (h.db.prepare("SELECT state FROM rounds WHERE id = ?").get(roundId) as { state: string }).state === "AWAITING_SUMMARY",
      "awaiting summary",
    );

    const requested = (await h.dispatcher.handleCommand({ type: "round.summarize", roundId, summarizer: "claude" })) as any;
    assert.equal(requested.ok, true, JSON.stringify(requested));
    await approveBatchOf(h, requested.data);
    await waitFor(
      () => (h.db.prepare("SELECT state FROM rounds WHERE id = ?").get(roundId) as { state: string }).state === "SUMMARIZED",
      "summarized",
    );

    const plans = (await h.dispatcher.handleQuery({ type: "plans.list", projectId: h.projectId })) as any;
    assert.equal(plans.ok, true, JSON.stringify(plans));
    assert.equal(plans.data.length, 1);
    assert.equal(plans.data[0].version, 1);
    assert.equal(plans.data[0].state, "DRAFT");
    assert.equal(plans.data[0].content, "# 方案 v1\n第一版");

    const got = (await h.dispatcher.handleQuery({ type: "rounds.get", roundId })) as any;
    assert.equal(got.ok, true, JSON.stringify(got));
    assert.ok(got.data.summary, "汇总之后 rounds.get 里要有 summary");
    assert.deepEqual(got.data.summary.report.risks, ["风险一"]);
    await close(h);
  });

  it("agents.status：可用 / 未配置 / 暂停", async () => {
    const h = await makeHarness();
    const statuses = (await h.dispatcher.handleQuery({ type: "agents.status" })) as any;
    assert.equal(statuses.ok, true, JSON.stringify(statuses));
    assert.deepEqual(
      statuses.data.map((s: any) => [s.agent, s.availability]),
      [
        ["claude", "available"],
        ["codex", "available"],
        ["deepseek", "available"],
      ],
    );
    // 1A 读不到的字段一律 null，不猜
    assert.equal(statuses.data[0].billing, "unknown");
    assert.equal(statuses.data[0].fiveHour, null);
    assert.equal(statuses.data[0].model, null);

    h.db.prepare("UPDATE agents SET paused_by_user = 1 WHERE id = 'codex'").run();
    h.db.prepare("UPDATE agents SET node_id = NULL WHERE id = 'claude'").run();
    const changed = (await h.dispatcher.handleQuery({ type: "agents.status" })) as any;
    const byAgent = Object.fromEntries(changed.data.map((s: any) => [s.agent, s.availability]));
    assert.equal(byAgent["claude"], "unconfigured");
    assert.equal(byAgent["codex"], "paused_by_user");
    await close(h);
  });

  it("agents.status：节点离线", async () => {
    const h = await makeHarness({ probe: async () => ({ reachable: false, profiles: [], message: "down" }) });
    const statuses = (await h.dispatcher.handleQuery({ type: "agents.status" })) as any;
    assert.equal(statuses.ok, true, JSON.stringify(statuses));
    assert.deepEqual(
      statuses.data.map((s: any) => s.availability),
      ["offline", "offline", "offline"],
    );
    await close(h);
  });

  it("agents.status：刚撞过用尽但读不到额度 = available；读到用尽 = absent_quota（C-69）", async () => {
    const h = await makeHarness();
    const now = new Date().toISOString();
    const roundId = "rnd_" + ulid();
    const snapshotId = "snap_" + ulid();
    const approvalId = "apr_" + ulid();
    const batchId = "bat_" + ulid();
    h.db
      .prepare(
        "INSERT INTO prompt_snapshots (id, project_id, content, content_hash, nonce, contribution_ids, task_instruction, " +
          "reviewer_agent, adapter_version, token_estimate, created_at) " +
          "VALUES (?, ?, '旧 Prompt', ?, '0123456789abcdef', '[]', '旧任务', 'deepseek', 'discussion-v2', 1, ?)",
      )
      .run(snapshotId, h.projectId, sha("旧 Prompt"), now);
    h.db
      .prepare("INSERT INTO approvals (id, project_id, snapshot_id, state, created_at) VALUES (?, ?, ?, 'APPROVED', ?)")
      .run(approvalId, h.projectId, snapshotId, now);
    h.db
      .prepare(
        "INSERT INTO rounds (id, project_id, round_index, state, task, task_source, recipients, history_mode, created_at) " +
          "VALUES (?, ?, 1, 'SUMMARIZED', '上一轮', 'human', '[\"deepseek\"]', 'recent_with_summaries', ?)",
      )
      .run(roundId, h.projectId, now);
    h.db
      .prepare("INSERT INTO batches (id, project_id, round_id, kind, state, created_at) VALUES (?, ?, ?, 'initial', 'APPROVED', ?)")
      .run(batchId, h.projectId, roundId, now);
    h.db
      .prepare(
        "INSERT INTO turns (id, round_id, batch_id, agent, is_summary, approval_id, run_id, outcome, created_at, finished_at) " +
          "VALUES (?, ?, ?, 'deepseek', 0, ?, NULL, 'absent_quota', ?, ?)",
      )
      .run("turn_" + ulid(), roundId, batchId, approvalId, now, now);

    const statuses = (await h.dispatcher.handleQuery({ type: "agents.status" })) as any;
    const byAgent = Object.fromEntries(statuses.data.map((s: any) => [s.agent, s.availability]));
    assert.equal(byAgent["deepseek"], "available");
    await close(h);

    const exhausted = await makeHarness({ quotaByProfile: { "deepseek-discuss": "exhausted" } });
    const after = (await exhausted.dispatcher.handleQuery({ type: "agents.status" })) as any;
    assert.equal(after.data.find((s: any) => s.agent === "deepseek").availability, "absent_quota");
    await close(exhausted);
  });
});

describe("agent.update：把参与者配到各自节点", () => {
  it("改已有 Agent 的节点 / profile，并推 agent.status", async () => {
    const h = await makeHarness();
    const now = new Date().toISOString();
    h.db.prepare("INSERT INTO nodes (id, display_name, base_url, created_at) VALUES (?, ?, ?, ?)").run(
      "user-pc",
      "你的电脑",
      "http://192.168.190.10:7420",
      now,
    );
    h.settings.upsertNode("user-pc", { baseUrl: "http://192.168.190.10:7420", token: "t".repeat(40) });

    const updated = await h.dispatcher.handleCommand({
      type: "agent.update",
      id: "claude",
      nodeId: "user-pc",
      profileId: "claude-review",
    });
    assert.equal(updated.ok, true, JSON.stringify(updated));
    const profile = (updated as unknown as { data: { nodeId: string; profileId: string; canSummarize: boolean } }).data;
    assert.equal(profile.nodeId, "user-pc");
    assert.equal(profile.profileId, "claude-review");
    assert.equal(profile.canSummarize, true, "只改传进来的字段");

    const listed = (await h.dispatcher.handleQuery({ type: "agents.list" })) as any;
    const claude = listed.data.find((agent: any) => agent.id === "claude");
    assert.equal(claude.nodeId, "user-pc");
    assert.ok(
      h.events.some((e) => e.type === "agent.status" && (e as any).status.agent === "claude"),
      "agent.update 之后要推 agent.status",
    );
    await close(h);
  });

  it("改已有 Agent 的声音：对象要 JSON.stringify，不能直接绑 SQL（#218 评审 1）", async () => {
    const h = await makeHarness();
    const updated = await h.dispatcher.handleCommand({
      type: "agent.update",
      id: "claude",
      voice: { voiceId: "xiaoyu", speed: 1 },
    });
    assert.equal(updated.ok, true, JSON.stringify(updated));
    const profile = (updated as unknown as { data: { voice: { voiceId: string; speed: number } } }).data;
    assert.deepEqual(profile.voice, { voiceId: "xiaoyu", speed: 1 });
    await close(h);

  });

  it("voiceId 不在 voices.list 里、或列表为空 → validation_failed", async () => {
    const voice: VoiceOption = { id: "xiaoyu" as never, displayName: "小雨", engine: "indextts2", source: "reference", sampleRef: null };
    const h = await makeHarness({ voices: [voice] });
    const bad = await h.dispatcher.handleCommand({ type: "agent.update", id: "claude", voice: { voiceId: "nope" as never, speed: 1 } });
    assert.equal(bad.ok, false, JSON.stringify(bad));
    assert.equal((bad as unknown as { error: string }).error, "validation_failed");
    const empty = await makeHarness({ voices: [] });
    const none = await empty.dispatcher.handleCommand({ type: "agent.update", id: "claude", voice: { voiceId: "xiaoyu" as never, speed: 1 } });
    assert.equal(none.ok, false, JSON.stringify(none));
    assert.equal((none as unknown as { error: string }).error, "validation_failed");
    await close(h);
    await close(empty);

  });

  it("新建 Agent（契约没有 create，第一条靠它建）", async () => {
    const h = await makeHarness();
    const created = await h.dispatcher.handleCommand({
      type: "agent.update",
      id: "gemini",
      displayName: "Gemini",
      color: "#123456",
      canDiscuss: true,
      nodeId: "controller-local",
      profileId: "deepseek-discuss",
    });
    assert.equal(created.ok, true, JSON.stringify(created));
    const profile = (created as unknown as { data: { id: string; displayName: string; pausedByUser: boolean } }).data;
    assert.equal(profile.id, "gemini");
    assert.equal(profile.displayName, "Gemini");
    assert.equal(profile.pausedByUser, false);

    const listed = (await h.dispatcher.handleQuery({ type: "agents.list" })) as any;
    assert.equal(listed.data.length, 4);
    await close(h);
  });

  it("C-34：聊天人设 / 聊天 profile / 记忆来源存下来、读回来；老行用默认值", async () => {
    const h = await makeHarness();
    const updated = await h.dispatcher.handleCommand({
      type: "agent.update",
      id: "claude",
      chatPersona: "你是 C酱，说话直接。",
      chatProfileId: "claude-chat",
      memorySource: { nodeFolder: true },
    });
    assert.equal(updated.ok, true, JSON.stringify(updated));
    const profile = (updated as unknown as { data: Record<string, unknown> }).data;
    assert.equal(profile["chatPersona"], "你是 C酱，说话直接。");
    assert.equal(profile["chatProfileId"], "claude-chat");
    assert.deepEqual(profile["memorySource"], { nodeFolder: true });

    const listed = (await h.dispatcher.handleQuery({ type: "agents.list" })) as any;
    const claude = listed.data.find((agent: any) => agent.id === "claude");
    assert.equal(claude.chatProfileId, "claude-chat", "改完再读回来");
    assert.deepEqual(claude.memorySource, { nodeFolder: true });

    // 没设置过的参与者：空人设 + 默认记忆来源（v5 加列时旧行是 NULL）
    const codex = listed.data.find((agent: any) => agent.id === "codex");
    assert.equal(codex.chatPersona, "");
    assert.equal(codex.chatProfileId, null);
    assert.deepEqual(codex.memorySource, { nodeFolder: false });
    await close(h);
  });

  it("新建时缺 displayName / color、替补不存在、节点不存在、替补是自己，都按 validation_failed 拒绝", async () => {
    const h = await makeHarness();
    const attempts = [
      { type: "agent.update", id: "gemini", displayName: "Gemini" },
      { type: "agent.update", id: "gemini", displayName: "Gemini", color: "#123456", substitute: "nobody" },
      { type: "agent.update", id: "gemini", displayName: "Gemini", color: "#123456", nodeId: "ghost-node" },
      { type: "agent.update", id: "gemini", displayName: "Gemini", color: "#123456", substitute: "gemini" },
    ];
    for (const attempt of attempts) {
      const result = await h.dispatcher.handleCommand(attempt);
      assert.equal(failure(result).error, "validation_failed", JSON.stringify(result));
    }
    assert.equal((h.db.prepare("SELECT count(*) AS n FROM agents").get() as { n: number }).n, 3);
    await close(h);
  });
});

describe("batch.reject：只作废这一批", () => {
  it("批次 / Approval / pending Turn 一起作废，轮留在 DRAFT", async () => {
    const h = await makeHarness();
    const created = (await draft(h, ["deepseek", "codex"])) as unknown as {
      data: { round: { id: string }; batch: BatchLike };
    };
    const rejected = await h.dispatcher.handleCommand({ type: "batch.reject", batchId: created.data.batch.id, reason: "再想想" });
    assert.equal(rejected.ok, true, JSON.stringify(rejected));
    const batch = (rejected as unknown as { data: { state: string } }).data;
    assert.equal(batch.state, "REJECTED");

    assert.equal((h.db.prepare("SELECT state FROM rounds WHERE id = ?").get(created.data.round.id) as { state: string }).state, "DRAFT");
    assert.equal((h.db.prepare("SELECT count(*) AS n FROM approvals WHERE state = 'REJECTED'").get() as { n: number }).n, 2);
    assert.equal((h.db.prepare("SELECT count(*) AS n FROM turns WHERE outcome = 'rejected'").get() as { n: number }).n, 2);
    assert.ok(h.events.some((e) => e.type === "batch.updated"));
    assert.ok(h.events.some((e) => e.type === "turn.updated" && (e as any).turn.outcome === "rejected"));
    await close(h);
  });

  it("重复拒绝返回 already_decided；不存在的批次返回 not_found", async () => {
    const h = await makeHarness();
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { batch: BatchLike } };
    assert.equal((await h.dispatcher.handleCommand({ type: "batch.reject", batchId: created.data.batch.id })).ok, true);

    const again = await h.dispatcher.handleCommand({ type: "batch.reject", batchId: created.data.batch.id });
    assert.equal(failure(again).error, "already_decided");

    const missing = await h.dispatcher.handleCommand({ type: "batch.reject", batchId: "bat_" + ulid() });
    assert.equal(failure(missing).error, "not_found");
    await close(h);
  });
});

describe("plan.confirm / plan.finalize", () => {
  it("草稿 → 当前 → 定稿，两步都推 plan.updated", async () => {
    const h = await makeHarness({
      scripts: new Map([["remote:claude-review", [{ type: "message_complete", text: SUMMARY_JSON }, { type: "completed" }]]]),
    });
    const { planId, contentHash } = await makePlan(h);

    const confirmed = await h.dispatcher.handleCommand({ type: "plan.confirm", planVersionId: planId });
    assert.equal(confirmed.ok, true, JSON.stringify(confirmed));
    assert.equal((confirmed as unknown as { data: { state: string } }).data.state, "CURRENT");
    assert.ok(h.events.some((e) => e.type === "plan.updated" && (e as any).plan.state === "CURRENT"));

    // 再看一次，定稿；指纹必须和确认页看到的一致
    const plans = (await h.dispatcher.handleQuery({ type: "plans.list", projectId: h.projectId })) as any;
    assert.equal(plans.data[0].contentHash, contentHash);

    const wrong = await h.dispatcher.handleCommand({
      type: "plan.finalize",
      planVersionId: planId,
      expectedContentHash: "b".repeat(64),
    });
    assert.equal(failure(wrong).error, "stale_snapshot");

    const finalized = await h.dispatcher.handleCommand({
      type: "plan.finalize",
      planVersionId: planId,
      expectedContentHash: contentHash,
    });
    assert.equal(finalized.ok, true, JSON.stringify(finalized));
    assert.equal((finalized as unknown as { data: { state: string } }).data.state, "FINAL");
    assert.ok(h.events.some((e) => e.type === "plan.updated" && (e as any).plan.state === "FINAL"));
    await close(h);
  });

  it("不是草稿不能确认，不是当前不能定稿", async () => {
    const h = await makeHarness({
      scripts: new Map([["remote:claude-review", [{ type: "message_complete", text: SUMMARY_JSON }, { type: "completed" }]]]),
    });
    const { planId, contentHash } = await makePlan(h);

    // 还没确认就定稿
    const early = await h.dispatcher.handleCommand({ type: "plan.finalize", planVersionId: planId, expectedContentHash: contentHash });
    assert.equal(failure(early).error, "invalid_state");

    assert.equal((await h.dispatcher.handleCommand({ type: "plan.confirm", planVersionId: planId })).ok, true);
    const again = await h.dispatcher.handleCommand({ type: "plan.confirm", planVersionId: planId });
    assert.equal(failure(again).error, "invalid_state");
    await close(h);
  });
});



describe("round.pause / round.resume：先落库再 abort", () => {
  it("暂停 → 恢复复用同一 Snapshot（内容与指纹不变）", async () => {
    const h = await makeHarness({ holdProfiles: ["remote:deepseek-discuss"] });
    const created = (await draft(h, ["deepseek"])) as unknown as {
      data: { round: { id: string }; batch: BatchLike };
    };
    const roundId = created.data.round.id;
    await approveBatchOf(h, created.data.batch);
    await waitFor(
      () => (h.db.prepare("SELECT outcome FROM turns").get() as { outcome: string }).outcome === "running",
      "turn running",
    );

    const paused = (await h.dispatcher.handleCommand({ type: "round.pause", roundId })) as any;
    assert.equal(paused.ok, true, JSON.stringify(paused));
    assert.equal(paused.data.state, "PAUSED");
    assert.equal(
      (h.db.prepare("SELECT state FROM runs").get() as { state: string }).state,
      "CANCELLED",
      "先落库：Run 已经是 CANCELLED",
    );
    assert.equal((h.db.prepare("SELECT outcome FROM turns").get() as { outcome: string }).outcome, "paused");

    const originalSnapshot = (h.db.prepare("SELECT snapshot_id FROM batch_items ORDER BY recipient LIMIT 1").get() as {
      snapshot_id: string;
    }).snapshot_id;
    const resumed = (await h.dispatcher.handleCommand({ type: "round.resume", roundId })) as any;
    assert.equal(resumed.ok, true, JSON.stringify(resumed));
    assert.equal(resumed.data.round.state, "PAUSED", "盖章前轮还是暂停中");
    assert.equal(resumed.data.batch.kind, "resume");
    assert.equal(resumed.data.batch.items[0].snapshotId, originalSnapshot, "复用原来的 Snapshot");
    assert.equal(
      (h.db.prepare("SELECT state FROM batches WHERE id = ?").get(resumed.data.batch.id) as { state: string }).state,
      "READY_FOR_REVIEW",
    );

    await approveBatchOf(h, resumed.data.batch);
    assert.equal(
      (h.db.prepare("SELECT state FROM rounds WHERE id = ?").get(roundId) as { state: string }).state,
      "RUNNING",
    );
    h.orchestrator.cancelAll();
    await close(h);
  });

  it("暂停时把 run_events 里的 message_delta 拼进 partial_text（已写部分保留）", async () => {
    const h = await makeHarness({
      holdProfiles: ["remote:deepseek-discuss"],
      scripts: new Map([
        [
          "remote:deepseek-discuss",
          [
            { type: "message_delta", text: "第一段，" },
            { type: "message_delta", text: "第二段" },
          ],
        ],
      ]),
    });
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { round: { id: string }; batch: BatchLike } };
    const roundId = created.data.round.id;
    await approveBatchOf(h, created.data.batch);
    await waitFor(
      () =>
        (h.db.prepare("SELECT count(*) AS n FROM run_events WHERE type = 'message_delta'").get() as { n: number }).n === 2,
      "two message deltas",
    );

    const paused = (await h.dispatcher.handleCommand({ type: "round.pause", roundId })) as any;
    assert.equal(paused.ok, true, JSON.stringify(paused));
    const turn = h.db.prepare("SELECT partial_text FROM turns").get() as { partial_text: string | null };
    assert.equal(turn.partial_text, "第一段，第二段", "已写部分要按 seq 拼起来落库");
    h.orchestrator.cancelAll();
    await close(h);
  });

  it("结束本轮把没答完的标 round_ended；再结束返回 invalid_state", async () => {
    const h = await makeHarness({ holdProfiles: ["remote:deepseek-discuss"] });
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { round: { id: string }; batch: BatchLike } };
    const roundId = created.data.round.id;
    await approveBatchOf(h, created.data.batch);
    await waitFor(
      () => (h.db.prepare("SELECT outcome FROM turns").get() as { outcome: string }).outcome === "running",
      "turn running",
    );

    const ended = (await h.dispatcher.handleCommand({ type: "round.end", roundId })) as any;
    assert.equal(ended.ok, true, JSON.stringify(ended));
    assert.equal(ended.data.state, "AWAITING_SUMMARY");
    assert.equal((h.db.prepare("SELECT outcome FROM turns").get() as { outcome: string }).outcome, "round_ended");
    assert.equal((h.db.prepare("SELECT state FROM runs").get() as { state: string }).state, "CANCELLED");

    const again = await h.dispatcher.handleCommand({ type: "round.end", roundId });
    assert.equal(failure(again).error, "invalid_state");
    h.orchestrator.cancelAll();
    await close(h);
  });
});

describe("round.supplement / round.retry / round.void", () => {
  it("restart_now：打断正在答的人，旧 Turn interrupted、新批次 supplement", async () => {
    const h = await makeHarness({ holdProfiles: ["remote:deepseek-discuss"] });
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { round: { id: string }; batch: BatchLike } };
    const roundId = created.data.round.id;
    await approveBatchOf(h, created.data.batch);
    await waitFor(
      () => (h.db.prepare("SELECT outcome FROM turns").get() as { outcome: string }).outcome === "running",
      "turn running",
    );

    const result = (await h.dispatcher.handleCommand({
      type: "round.supplement",
      roundId,
      content: "再补一句：先看失败路径",
      mode: "restart_now",
      targets: ["deepseek"],
    })) as any;
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.data.note.kind, "human_note");
    assert.equal(result.data.note.roundId, roundId);
    assert.equal(result.data.batch.kind, "supplement");

    const turns = h.db.prepare("SELECT id, outcome, superseded_by FROM turns ORDER BY rowid").all() as {
      id: string;
      outcome: string;
      superseded_by: string | null;
    }[];
    assert.equal(turns[0]!.outcome, "interrupted");
    assert.ok(turns[0]!.superseded_by, "旧 Turn 接到新 Turn");
    assert.equal(turns[1]!.outcome, "pending");

    const prompt = h.db
      .prepare("SELECT content FROM prompt_snapshots ORDER BY created_at DESC LIMIT 1")
      .get() as { content: string };
    assert.match(prompt.content, /再补一句：先看失败路径/);
    // 补充走可信通道：在最后一个 </UNTRUSTED...> 之后，而不是边界里的资料
    const boundaryEnd = prompt.content.lastIndexOf("</UNTRUSTED");
    const trusted = prompt.content.indexOf("# 用户补充");
    assert.ok(trusted > boundaryEnd, "补充正文要出现在不可信边界之外");
    assert.match(prompt.content.slice(trusted), /再补一句：先看失败路径/);
    h.orchestrator.cancelAll();
    await close(h);
  });

  it("only：只发给一个人，标 differsFromOthers", async () => {
    const h = await makeHarness();
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { round: { id: string }; batch: BatchLike } };
    const roundId = created.data.round.id;
    await approveBatchOf(h, created.data.batch);
    await waitFor(
      () => (h.db.prepare("SELECT state FROM rounds WHERE id = ?").get(roundId) as { state: string }).state === "AWAITING_SUMMARY",
      "awaiting summary",
    );

    const result = (await h.dispatcher.handleCommand({
      type: "round.supplement",
      roundId,
      content: "只给 Codex 看",
      mode: "only",
      targets: ["codex"],
    })) as any;
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.data.batch.kind, "supplement");
    assert.equal(result.data.batch.items.length, 1);
    assert.equal(result.data.batch.items[0].recipient, "codex");
    assert.equal(result.data.batch.items[0].differsFromOthers, true);

    const prompt = h.db
      .prepare("SELECT content FROM prompt_snapshots ORDER BY created_at DESC LIMIT 1")
      .get() as { content: string };
    const boundaryEnd = prompt.content.lastIndexOf("</UNTRUSTED");
    const trusted = prompt.content.indexOf("# 用户补充");
    assert.ok(trusted > boundaryEnd, "only 模式的补充也要在边界之外");
    assert.match(prompt.content.slice(trusted), /只给 Codex 看/);
    await close(h);
  });

  it("retry：只重试失败的人，旧 Turn 被新 Turn 接上", async () => {
    const h = await makeHarness({
      scripts: new Map([["remote:deepseek-discuss", [{ type: "error", reason: "internal" }]]]),
    });
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { round: { id: string }; batch: BatchLike } };
    const roundId = created.data.round.id;
    await approveBatchOf(h, created.data.batch);
    await waitFor(
      () => (h.db.prepare("SELECT outcome FROM turns").get() as { outcome: string }).outcome === "failed",
      "failed turn",
    );

    const retried = (await h.dispatcher.handleCommand({ type: "round.retry", roundId, agent: "deepseek" })) as any;
    assert.equal(retried.ok, true, JSON.stringify(retried));
    assert.equal(retried.data.kind, "retry");
    assert.equal(retried.data.items[0].recipient, "deepseek");
    assert.ok(
      (h.db.prepare("SELECT superseded_by FROM turns ORDER BY rowid LIMIT 1").get() as { superseded_by: string })
        .superseded_by,
    );
    await close(h);
  });

  it("retry：额度缺席的人也能重试（不被 round.draft 的缺席判断挡住）", async () => {
    const h = await makeHarness({
      scripts: new Map([["remote:deepseek-discuss", [{ type: "error", reason: "quota_exhausted" }]]]),
    });
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { round: { id: string }; batch: BatchLike } };
    const roundId = created.data.round.id;
    await approveBatchOf(h, created.data.batch);
    await waitFor(
      () => (h.db.prepare("SELECT outcome FROM turns").get() as { outcome: string }).outcome === "absent_quota",
      "quota turn",
    );

    const retried = (await h.dispatcher.handleCommand({ type: "round.retry", roundId, agent: "deepseek" })) as any;
    assert.equal(retried.ok, true, JSON.stringify(retried));
    assert.equal(retried.data.kind, "retry");
    await close(h);
  });

  it("void：轮到 VOIDED（记录保留），再操作返回 invalid_state", async () => {
    const h = await makeHarness();
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { round: { id: string }; batch: BatchLike } };
    const roundId = created.data.round.id;
    const approved = await approveBatchOf(h, created.data.batch);
    assert.equal(approved.ok, true);
    await waitFor(
      () => (h.db.prepare("SELECT state FROM rounds WHERE id = ?").get(roundId) as { state: string }).state === "AWAITING_SUMMARY",
      "awaiting summary",
    );

    const voided = (await h.dispatcher.handleCommand({ type: "round.void", roundId, reason: "方向变了" })) as any;
    assert.equal(voided.ok, true, JSON.stringify(voided));
    assert.equal(voided.data.state, "VOIDED");
    assert.equal(voided.data.voidReason, "方向变了");
    assert.equal((h.db.prepare("SELECT count(*) AS n FROM messages").get() as { n: number }).n > 0, true, "记录保留");

    const again = await h.dispatcher.handleCommand({ type: "round.void", roundId, reason: "再作废一次" });
    assert.equal(failure(again).error, "invalid_state");
    await close(h);
  });
});

describe("round.redraft / note.add", () => {
  it("redraft：改任务和收件人，旧批次 CANCELLED，新 initial 批次", async () => {
    const h = await makeHarness();
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { round: { id: string }; batch: BatchLike } };
    const roundId = created.data.round.id;

    const redrafted = (await h.dispatcher.handleCommand({
      type: "round.redraft",
      roundId,
      recipients: ["codex"],
      task: "换个问题",
      historyMode: "full",
    })) as any;
    assert.equal(redrafted.ok, true, JSON.stringify(redrafted));
    assert.equal(redrafted.data.round.task, "换个问题");
    assert.deepEqual(redrafted.data.round.recipients, ["codex"]);
    assert.equal(redrafted.data.round.historyMode, "full");
    assert.equal(redrafted.data.batch.kind, "initial");
    assert.equal(redrafted.data.batch.items[0].recipient, "codex");

    const old = h.db.prepare("SELECT state FROM batches WHERE id = ?").get(created.data.batch.id) as { state: string };
    assert.equal(old.state, "CANCELLED");
    await close(h);
  });

  it("note.add：写进时间线；轮进行中带 roundId，否则为 null", async () => {
    const h = await makeHarness();
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { round: { id: string }; batch: BatchLike } };
    const roundId = created.data.round.id;

    const before = (await h.dispatcher.handleCommand({ type: "note.add", projectId: h.projectId, content: "先记一句" })) as any;
    assert.equal(before.ok, true, JSON.stringify(before));
    assert.equal(before.data.kind, "human_note");
    assert.equal(before.data.roundId, null);

    await approveBatchOf(h, created.data.batch);
    await waitFor(
      () => (h.db.prepare("SELECT state FROM rounds WHERE id = ?").get(roundId) as { state: string }).state === "AWAITING_SUMMARY",
      "awaiting summary",
    );
    const during = (await h.dispatcher.handleCommand({ type: "note.add", projectId: h.projectId, content: "进行中记一句" })) as any;
    assert.equal(during.data.roundId, roundId);
    assert.ok(h.events.some((e) => e.type === "message.created" && (e as any).message.kind === "human_note"));
    await close(h);
  });
});

describe("方案：定稿 → 派生 → 确认 → 再定稿（C-26），edit / derive", () => {
  it("派生版本定稿时旧 FINAL 变 SUPERSEDED；edit 生成新草稿", async () => {
    const h = await makeHarness({
      scripts: new Map([["remote:claude-review", [{ type: "message_complete", text: SUMMARY_JSON }, { type: "completed" }]]]),
    });
    const { planId: v1Id, contentHash: v1Hash } = await makePlan(h);

    assert.equal((await h.dispatcher.handleCommand({ type: "plan.confirm", planVersionId: v1Id })).ok, true);
    const v1Final = (await h.dispatcher.handleCommand({
      type: "plan.finalize",
      planVersionId: v1Id,
      expectedContentHash: v1Hash,
    })) as any;
    assert.equal(v1Final.ok, true, JSON.stringify(v1Final));
    assert.equal(v1Final.data.state, "FINAL");

    const derived = (await h.dispatcher.handleCommand({ type: "plan.derive", planVersionId: v1Id })) as any;
    assert.equal(derived.ok, true, JSON.stringify(derived));
    assert.equal(derived.data.version, 2);
    assert.equal(derived.data.state, "DRAFT");
    assert.equal(derived.data.parentId, v1Id);
    assert.equal(derived.data.content, "# 方案 v1\n第一版", "派生内容不变");

    assert.equal((await h.dispatcher.handleCommand({ type: "plan.confirm", planVersionId: derived.data.id })).ok, true);
    const v2Final = (await h.dispatcher.handleCommand({
      type: "plan.finalize",
      planVersionId: derived.data.id,
      expectedContentHash: derived.data.contentHash,
    })) as any;
    assert.equal(v2Final.ok, true, JSON.stringify(v2Final));
    assert.equal(v2Final.data.state, "FINAL");

    const v1Row = h.db.prepare("SELECT state, superseded_reason FROM plan_versions WHERE id = ?").get(v1Id) as {
      state: string;
      superseded_reason: string | null;
    };
    assert.equal(v1Row.state, "SUPERSEDED");
    assert.ok(v1Row.superseded_reason);
    assert.ok(
      h.events.some(
        (e) => e.type === "plan.updated" && (e as any).plan.id === v1Id && (e as any).plan.state === "SUPERSEDED",
      ),
      "旧 FINAL 的 plan.updated 也要推",
    );

    const edited = (await h.dispatcher.handleCommand({
      type: "plan.edit",
      parentId: derived.data.id,
      content: "# 方案 v3",
      changeNote: "再补一条",
    })) as any;
    assert.equal(edited.ok, true, JSON.stringify(edited));
    assert.equal(edited.data.version, 3);
    assert.equal(edited.data.state, "DRAFT");
    assert.equal(edited.data.parentId, derived.data.id);
    assert.equal(
      (h.db.prepare("SELECT state FROM plan_versions WHERE id = ?").get(derived.data.id) as { state: string }).state,
      "FINAL",
      "从 FINAL 编辑不会把 FINAL 变成别的",
    );
    await close(h);
  });
});

describe("batch.reject：拒绝原因落库", () => {
  it("Approval.reason 记下用户填的原因", async () => {
    const h = await makeHarness();
    const created = (await draft(h, ["deepseek", "codex"])) as unknown as { data: { batch: BatchLike } };
    const rejected = await h.dispatcher.handleCommand({
      type: "batch.reject",
      batchId: created.data.batch.id,
      reason: "先补背景",
    });
    assert.equal(rejected.ok, true, JSON.stringify(rejected));

    const reasons = h.db.prepare("SELECT reason FROM approvals WHERE state = 'REJECTED'").all() as { reason: string | null }[];
    assert.equal(reasons.length, 2);
    assert.ok(reasons.every((row) => row.reason === "先补背景"));
    await close(h);
  });
});

describe("plan.create：用户写第一版（C-28）", () => {
  it("议题没有方案时生成 v1 DRAFT（human）并推 plan.updated；再次调用 invalid_state", async () => {
    const h = await makeHarness();
    const created = (await h.dispatcher.handleCommand({
      type: "plan.create",
      projectId: h.projectId,
      content: "# 你写的第一版\n1. 先把讨论室跑通",
      changeNote: "你写的第一版",
    })) as any;
    assert.equal(created.ok, true, JSON.stringify(created));
    assert.equal(created.data.version, 1);
    assert.equal(created.data.state, "DRAFT");
    assert.equal(created.data.parentId, null);
    assert.equal(created.data.draftedBy.kind, "human");
    assert.ok(h.events.some((e) => e.type === "plan.updated" && (e as any).plan.id === created.data.id));

    const again = await h.dispatcher.handleCommand({
      type: "plan.create",
      projectId: h.projectId,
      content: "# 第二版",
      changeNote: "",
    });
    assert.equal(failure(again).error, "invalid_state");
    assert.equal(
      (h.db.prepare("SELECT count(*) AS n FROM plan_versions WHERE project_id = ?").get(h.projectId) as { n: number }).n,
      1,
    );
    await close(h);
  });
});

describe("C-40 模型选择", () => {
  const levels = [
    { id: "low", displayName: "低", note: null },
    { id: "medium", displayName: "中等", note: null },
    { id: "high", displayName: "高", note: null },
  ];
  const deepseekFlash = { id: "deepseek-flash", displayName: "DeepSeek Flash", efforts: levels, defaultEffort: "medium" };
  const modelOf = (h: Harness, batchId: string, recipient: string): BatchModel | null => {
    const row = h.db
      .prepare("SELECT model FROM batch_items WHERE batch_id = ? AND recipient = ?")
      .get(batchId, recipient) as { model: string | null };
    return row.model === null ? null : (JSON.parse(row.model) as BatchModel);
  };
  it("没设置过的参与者读回默认值，保存后整份替换", async () => {
    const h = await makeHarness();
    assert.deepEqual(h.repo.getAgent("deepseek").modelSettings, DEFAULT_AGENT_MODEL_SETTINGS);
    await setModelSettings(h, "deepseek-flash", null, "high");
    assert.deepEqual(h.repo.getAgent("deepseek").modelSettings, {
      primaryModel: "deepseek-flash",
      fallbackModel: null,
      effort: { chat: null, discussion: "high", summary: null },
    });
    await close(h);
  });

  const setModelSettings = async (h: Harness, primaryModel: string | null, fallbackModel: string | null, discussion: string | null) => {
    const updated = await h.dispatcher.handleCommand({
      type: "agent.update",
      id: "deepseek",
      modelSettings: { primaryModel, fallbackModel, effort: { chat: null, discussion, summary: null } },
    });
    assert.equal(updated.ok, true, JSON.stringify(updated));
  };

  it("跟随 profile 的四条路径都得到 model = null", async () => {
    const cases: { name: string; options: Parameters<typeof makeHarness>[0] }[] = [
      { name: "节点没报 profileModels", options: {} },
      {
        name: "没有这个 profile",
        options: { profileModels: [{ profileId: "codex-discuss", models: [deepseekFlash] }] },
      },
      { name: "models 为空", options: { profileModels: [{ profileId: "deepseek-discuss", models: [] }] } },
      { name: "首选为 null", options: { profileModels: [{ profileId: "deepseek-discuss", models: [deepseekFlash] }] } },
    ];
    for (const item of cases) {
      const h = await makeHarness(item.options);
      if (item.name !== "首选为 null") await setModelSettings(h, "deepseek-flash", null, "high");
      const created = (await draft(h, ["deepseek"])) as unknown as { data: { batch: BatchLike } };
      assert.equal(modelOf(h, created.data.batch.id, "deepseek"), null, item.name);
      await close(h);
    }
  });

  it("首选可用：configured 强度", async () => {
    const h = await makeHarness({ profileModels: [{ profileId: "deepseek-discuss", models: [deepseekFlash] }] });
    await setModelSettings(h, "deepseek-flash", null, "high");
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { batch: BatchLike } };
    assert.deepEqual(modelOf(h, created.data.batch.id, "deepseek"), {
      model: "deepseek-flash",
      effort: "high",
      usedFallback: false,
      effortSource: "configured",
    });
    await close(h);
  });

  it("首选不可用、备选可用：usedFallback + node_default 强度", async () => {
    const limited = { id: "deepseek-flash", displayName: "DeepSeek Flash", efforts: levels.slice(0, 2), defaultEffort: "medium" };
    const h = await makeHarness({ profileModels: [{ profileId: "deepseek-discuss", models: [limited] }] });
    await setModelSettings(h, "deepseek-pro", "deepseek-flash", "high");
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { batch: BatchLike } };
    assert.deepEqual(modelOf(h, created.data.batch.id, "deepseek"), {
      model: "deepseek-flash",
      effort: "medium",
      usedFallback: true,
      effortSource: "node_default",
    });
    await close(h);
  });

  it("首选和备选都不可用：agent_unavailable，整批不生成", async () => {
    const h = await makeHarness({ profileModels: [{ profileId: "deepseek-discuss", models: [deepseekFlash] }] });
    await setModelSettings(h, "deepseek-pro", "deepseek-ultra", "medium");
    const result = await draft(h, ["deepseek"]);
    assert.equal(failure(result).error, "agent_unavailable");
    assert.match(failure(result).message, /deepseek-pro/);
    assert.equal((h.db.prepare("SELECT count(*) AS n FROM batches").get() as { n: number }).n, 0);
    await close(h);
  });

  it("模型没有档位：effort = null，effortSource = none", async () => {
    const bare = { id: "deepseek-flash", displayName: "DeepSeek Flash", efforts: [], defaultEffort: null };
    const h = await makeHarness({ profileModels: [{ profileId: "deepseek-discuss", models: [bare] }] });
    await setModelSettings(h, "deepseek-flash", null, "high");
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { batch: BatchLike } };
    assert.deepEqual(modelOf(h, created.data.batch.id, "deepseek"), {
      model: "deepseek-flash",
      effort: null,
      usedFallback: false,
      effortSource: "none",
    });
    await close(h);
  });

  it("盖章时模型 / 强度不一致：整批 stale_snapshot，一个 Run 都不起", async () => {
    const h = await makeHarness({ profileModels: [{ profileId: "deepseek-discuss", models: [deepseekFlash] }] });
    await setModelSettings(h, "deepseek-flash", null, "high");
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { batch: BatchLike } };
    const batch = created.data.batch;
    const good = expectedOf(batch.items[0]!);

    for (const wrong of [
      { ...good, model: { model: "deepseek-other", effort: "high" } },
      { ...good, model: { model: "deepseek-flash", effort: "low" } },
      { ...good, model: null },
    ]) {
      const result = await h.dispatcher.handleCommand({ type: "batch.approve", batchId: batch.id, expected: [wrong] });
      assert.equal(failure(result).error, "stale_snapshot", JSON.stringify(wrong));
      assert.equal((h.db.prepare("SELECT count(*) AS n FROM runs").get() as { n: number }).n, 0);
      assert.equal((h.db.prepare("SELECT state FROM batches WHERE id = ?").get(batch.id) as { state: string }).state, "READY_FOR_REVIEW");
    }

    const ok = await approveBatchOf(h, batch);
    assert.equal(ok.ok, true, JSON.stringify(ok));
    await close(h);
  });

  it("重试沿用原模型", async () => {
    const h = await makeHarness({
      scripts: new Map([["remote:deepseek-discuss", [{ type: "error", reason: "internal" }]]]),
      probe: async () => ({
        reachable: true,
        profiles: ["claude-review", "deepseek-discuss", "codex-discuss"],
        profileModels: [{ profileId: "deepseek-discuss", models: [deepseekFlash] }],
      }),
    });
    await setModelSettings(h, "deepseek-flash", null, "high");
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { round: { id: string }; batch: BatchLike } };
    const roundId = created.data.round.id;
    const first = modelOf(h, created.data.batch.id, "deepseek");
    await approveBatchOf(h, created.data.batch);
    await waitFor(
      () => (h.db.prepare("SELECT outcome FROM turns WHERE round_id = ? AND is_summary = 0 ORDER BY rowid DESC LIMIT 1").get(roundId) as { outcome: string }).outcome === "failed",
      "failed",
    );

    const retried = (await h.dispatcher.handleCommand({ type: "round.retry", roundId, agent: "deepseek" })) as {
      ok: boolean;
      data: BatchLike;
    };
    assert.equal(retried.ok, true, JSON.stringify(retried));
    assert.deepEqual(modelOf(h, retried.data.id, "deepseek"), first, "重试沿用原模型");
    await close(h);
  });

  it("重试时原模型不可用：重选", async () => {
    let models: ModelOption[] = [deepseekFlash];
    const h = await makeHarness({
      scripts: new Map([["remote:deepseek-discuss", [{ type: "error", reason: "internal" }]]]),
      probe: async () => ({
        reachable: true,
        profiles: ["claude-review", "deepseek-discuss", "codex-discuss"],
        profileModels: [{ profileId: "deepseek-discuss", models }],
      }),
    });
    await setModelSettings(h, "deepseek-flash", null, "high");
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { round: { id: string }; batch: BatchLike } };
    const roundId = created.data.round.id;
    await approveBatchOf(h, created.data.batch);
    await waitFor(
      () => (h.db.prepare("SELECT outcome FROM turns WHERE round_id = ? AND is_summary = 0 ORDER BY rowid DESC LIMIT 1").get(roundId) as { outcome: string }).outcome === "failed",
      "failed",
    );

    models = [];
    const retried = (await h.dispatcher.handleCommand({ type: "round.retry", roundId, agent: "deepseek" })) as {
      ok: boolean;
      data: BatchLike;
    };
    assert.equal(retried.ok, true, JSON.stringify(retried));
    assert.equal(modelOf(h, retried.data.id, "deepseek"), null, "原模型不可用时遵循 profile → null");
    await close(h);
  });

  it("原模型从无档位改成有档位后，重试重新定强度", async () => {
    let models: ModelOption[] = [{ ...deepseekFlash, efforts: [], defaultEffort: null }];
    const h = await makeHarness({
      scripts: new Map([["remote:deepseek-discuss", [{ type: "error", reason: "internal" }]]]),
      probe: async () => ({ reachable: true, profiles: ["deepseek-discuss"], profileModels: [{ profileId: "deepseek-discuss", models }] }),
    });
    try {
      await setModelSettings(h, "deepseek-flash", null, "high");
      const created = (await draft(h, ["deepseek"])) as unknown as { data: { round: { id: string }; batch: BatchLike } };
      assert.equal(modelOf(h, created.data.batch.id, "deepseek")?.effort, null);
      await approveBatchOf(h, created.data.batch);
      await waitFor(() => (h.db.prepare("SELECT outcome FROM turns WHERE round_id = ? AND is_summary = 0 ORDER BY rowid DESC LIMIT 1").get(created.data.round.id) as { outcome: string }).outcome === "failed", "failed");
      models = [deepseekFlash];
      const retried = await h.dispatcher.handleCommand({ type: "round.retry", roundId: created.data.round.id, agent: "deepseek" }) as { ok: boolean; data: BatchLike };
      assert.equal(retried.ok, true);
      assert.equal(modelOf(h, retried.data.id, "deepseek")?.effort, "high");
    } finally { await close(h); }
  });

  it("恢复沿用原模型；原模型不可用时重选", async () => {
    let models: ModelOption[] = [deepseekFlash];
    const h = await makeHarness({
      holdProfiles: ["remote:deepseek-discuss"],
      probe: async () => ({
        reachable: true,
        profiles: ["claude-review", "deepseek-discuss", "codex-discuss"],
        profileModels: [{ profileId: "deepseek-discuss", models }],
      }),
    });
    await setModelSettings(h, "deepseek-flash", null, "high");
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { round: { id: string }; batch: BatchLike } };
    const roundId = created.data.round.id;
    await approveBatchOf(h, created.data.batch);
    await waitFor(
      () => (h.db.prepare("SELECT outcome FROM turns WHERE round_id = ? AND is_summary = 0 ORDER BY rowid DESC LIMIT 1").get(roundId) as { outcome: string }).outcome === "running",
      "running",
    );
    await h.dispatcher.handleCommand({ type: "round.pause", roundId });
    const resumed = (await h.dispatcher.handleCommand({ type: "round.resume", roundId })) as {
      ok: boolean;
      data: { batch: BatchLike };
    };
    assert.equal(resumed.ok, true, JSON.stringify(resumed));
    assert.deepEqual(modelOf(h, resumed.data.batch.id, "deepseek"), {
      model: "deepseek-flash",
      effort: "high",
      usedFallback: false,
      effortSource: "configured",
    });

    await approveBatchOf(h, resumed.data.batch);
    await waitFor(
      () => (h.db.prepare("SELECT outcome FROM turns WHERE round_id = ? AND is_summary = 0 ORDER BY rowid DESC LIMIT 1").get(roundId) as { outcome: string }).outcome === "running",
      "running again",
    );
    models = [];
    await h.dispatcher.handleCommand({ type: "round.pause", roundId });
    const resumed2 = (await h.dispatcher.handleCommand({ type: "round.resume", roundId })) as {
      ok: boolean;
      data: { batch: BatchLike };
    };
    assert.equal(resumed2.ok, true, JSON.stringify(resumed2));
    assert.equal(modelOf(h, resumed2.data.batch.id, "deepseek"), null, "原模型不可用时遵循 profile → null");
    await close(h);
  });
});

describe("C-34 聊天材料进讨论室（D-31c）", () => {
  const CONVERSATION = "conv_" + "0".repeat(26);

  function seedConversation(h: Awaited<ReturnType<typeof makeHarness>>): string {
    const now = new Date().toISOString();
    h.db
      .prepare(
        "INSERT INTO conversations (id, kind, direct_agent, title, pinned, muted, last_read_message_id, last_activity_at, created_at) " +
          "VALUES (?, 'direct', 'deepseek', '方案讨论', 0, 0, NULL, ?, ?)",
      )
      .run(CONVERSATION, now, now);
    return now;
  }

  function addMessage(h: Awaited<ReturnType<typeof makeHarness>>, id: string, text: string, createdAt: string): void {
    insertChatMessage(h.db, {
      message: {
        id,
        conversationId: CONVERSATION,
        createdAt,
        sender: "user",
        content: { kind: "text", text, attachments: [] },
        mentions: { kind: "none" },
        quoteMessageId: null,
        replacesMessageId: null,
        state: "sent",
        retractedAt: null,
      },
    });
  }

  function addMaterial(h: Awaited<ReturnType<typeof makeHarness>>, ids: string[], content: string, createdAt: string): void {
    h.db
      .prepare(
        "INSERT INTO messages (id, project_id, kind, conversation_id, chat_message_ids, content, created_at) " +
          "VALUES (?, ?, 'chat_material', ?, ?, ?, ?)",
      )
      .run("msg_" + "0".repeat(26), h.projectId, CONVERSATION, JSON.stringify(ids), content, createdAt);
  }

  it("round.draft 把 chat_material 带进每一位的 Snapshot 资料区", async () => {
    const h = await makeHarness();
    try {
      const now = seedConversation(h);
      addMessage(h, "cmsg_" + "0".repeat(26), "转来的材料：方案有三个风险", now);
      addMaterial(h, ["cmsg_" + "0".repeat(26)], "转来的材料：方案有三个风险", now);

      const result = await draft(h, ["deepseek"]);
      assert.equal(result.ok, true, JSON.stringify(result));

      const snapshots = h.db.prepare("SELECT content FROM prompt_snapshots").all() as { content: string }[];
      assert.equal(snapshots.length, 1);
      for (const snapshot of snapshots) {
        assert.ok(snapshot.content.includes("转来的材料：方案有三个风险"), "材料正文进了 Prompt");
        assert.ok(snapshot.content.includes("聊天记录（方案讨论）"), "材料名带来源会话");
      }
    } finally {
      await close(h);
    }
  });

  it("转议题后原消息被撤回：新 Prompt 不再带它，其他消息照常", async () => {
    const h = await makeHarness();
    try {
      const now = seedConversation(h);
      addMessage(h, "cmsg_" + "1".repeat(26), "第一句会被撤回", now);
      addMessage(h, "cmsg_" + "2".repeat(26), "第二句要留着", now);
      addMaterial(
        h,
        ["cmsg_" + "1".repeat(26), "cmsg_" + "2".repeat(26)],
        "旧文本：第一句会被撤回 / 第二句要留着",
        now,
      );
      // 转议题之后才撤回（ADR-003：撤回之后新建的 Prompt / Run 都不再带它）
      retractChatMessage(h.db, "cmsg_" + "1".repeat(26), new Date(Date.parse(now) + 60_000).toISOString());

      const result = await draft(h, ["deepseek"]);
      assert.equal(result.ok, true, JSON.stringify(result));
      const snapshot = h.db.prepare("SELECT content FROM prompt_snapshots").get() as { content: string };
      assert.ok(!snapshot.content.includes("第一句会被撤回"), "撤回的原文不能进新 Prompt");
      assert.ok(snapshot.content.includes("第二句要留着"), "没撤回的照常");
      assert.ok(snapshot.content.includes("聊天记录（方案讨论）"));
    } finally {
      await close(h);
    }
  });

  it("选中的消息全撤回后，这份材料整个不进 Prompt", async () => {
    const h = await makeHarness();
    try {
      const now = seedConversation(h);
      addMessage(h, "cmsg_" + "3".repeat(26), "整条都要撤回", now);
      addMaterial(h, ["cmsg_" + "3".repeat(26)], "转来的材料：整条都要撤回", now);
      retractChatMessage(h.db, "cmsg_" + "3".repeat(26), new Date(Date.parse(now) + 60_000).toISOString());

      const result = await draft(h, ["deepseek"]);
      assert.equal(result.ok, true, JSON.stringify(result));
      const snapshot = h.db.prepare("SELECT content FROM prompt_snapshots").get() as { content: string };
      assert.ok(!snapshot.content.includes("聊天记录（方案讨论）"), "没有剩余内容就不带这份材料");
      assert.ok(!snapshot.content.includes("整条都要撤回"));
    } finally {
      await close(h);
    }
  });

  it("最终 Prompt 超过节点上限时拒绝起草，不发给节点", async () => {
    const h = await makeHarness();
    try {
      const now = seedConversation(h);
      // 用真实可读的原文逼近 2,000,000 上限，不借用“原文丢失时回退旧副本”的路径。
      const ids = Array.from({ length: 100 }, (_, index) => "cmsg_" + String(index).padStart(26, "0"));
      for (const id of ids) addMessage(h, id, "长".repeat(20_000), now);
      addMaterial(h, ids, "转入时的副本", now);

      const result = await draft(h, ["deepseek"]);
      assert.equal(result.ok, false);
      assert.equal(failure(result).error, "validation_failed");
      assert.equal((h.db.prepare("SELECT count(*) AS n FROM rounds").get() as { n: number }).n, 0);
      assert.equal((h.db.prepare("SELECT count(*) AS n FROM prompt_snapshots").get() as { n: number }).n, 0);
    } finally {
      await close(h);
    }
  });
});

describe("C-34 材料来源在写事务里复核（D-31c）", () => {
  it("原文丢失时不把旧材料副本重新放进 Prompt", async () => {
    const h = await makeHarness();
    try {
      const now = new Date().toISOString(), conversationId = "conv_" + "7".repeat(26);
      h.db.prepare("INSERT INTO conversations (id, kind, direct_agent, title, last_activity_at, created_at) VALUES (?, 'direct', 'deepseek', 'missing', ?, ?)").run(conversationId, now, now);
      h.db.prepare("INSERT INTO messages (id, project_id, kind, conversation_id, chat_message_ids, content, created_at) VALUES (?, ?, 'chat_material', ?, ?, '不可读来源的旧副本', ?)").run("msg_" + "7".repeat(26), h.projectId, conversationId, JSON.stringify(["cmsg_" + "7".repeat(26)]), now);
      const result = await draft(h, ["deepseek"]);
      assert.equal(result.ok, true, JSON.stringify(result));
      const snapshot = h.db.prepare("SELECT content FROM prompt_snapshots").get() as { content: string };
      assert.ok(!snapshot.content.includes("不可读来源的旧副本"));
    } finally { await close(h); }
  });

  it("Prompt 拼好之后来源被撤回：createRoundDraft 拒绝写入", async () => {
    const h = await makeHarness();
    try {
      const now = new Date().toISOString();
      const conversationId = "conv_" + "1".repeat(26);
      h.db
        .prepare(
          "INSERT INTO conversations (id, kind, direct_agent, title, pinned, muted, last_read_message_id, last_activity_at, created_at) " +
            "VALUES (?, 'direct', 'deepseek', '方案讨论', 0, 0, NULL, ?, ?)",
        )
        .run(conversationId, now, now);
      const messageId = "cmsg_" + "1".repeat(26);
      insertChatMessage(h.db, {
        message: {
          id: messageId,
          conversationId,
          createdAt: now,
          sender: "user",
          content: { kind: "text", text: "会被撤回的原文", attachments: [] },
          mentions: { kind: "none" },
          quoteMessageId: null,
          replacesMessageId: null,
          state: "sent",
          retractedAt: null,
        },
      });

      // 模拟：Prompt 已经用旧材料拼好（含原文），拿到写锁之前来源被撤回
      retractChatMessage(h.db, messageId, now);
      const content = "材料正文：会被撤回的原文";
      const prompt = {
        content,
        contentHash: sha(content),
        nonce: "0123456789abcdef",
        adapterVersion: "discussion-v4",
        tokenEstimate: 3,
        differsFromOthers: false,
      };
      await assert.rejects(
        createRoundDraft(h.db, h.queue, {
          projectId: h.projectId,
          recipients: [{ agent: "deepseek", prompt }],
          task: "再写重一点",
          taskSource: "human",
          historyMode: "recent_with_summaries",
          chatMaterialSourceIds: [messageId],
        }),
        (error: unknown) => error instanceof RoundDraftError && error.code === "chat_material_changed",
      );
      assert.equal((h.db.prepare("SELECT count(*) AS n FROM rounds").get() as { n: number }).n, 0);
      assert.equal((h.db.prepare("SELECT count(*) AS n FROM prompt_snapshots").get() as { n: number }).n, 0);
    } finally {
      await close(h);
    }
  });
});


/** 种一条「这个 agent 在某一轮里额度缺席」的历史（验证它不影响现在的 availability） */
function seedAbsentTurn(h: Harness, agent: string, at: string): void {
  const roundId = "rnd_" + ulid();
  const snapshotId = "snap_" + ulid();
  const approvalId = "apr_" + ulid();
  const batchId = "bat_" + ulid();
  h.db
    .prepare(
      "INSERT INTO prompt_snapshots (id, project_id, content, content_hash, nonce, contribution_ids, task_instruction, " +
        "reviewer_agent, adapter_version, token_estimate, created_at) " +
        "VALUES (?, ?, '旧 Prompt', ?, '0123456789abcdef', '[]', '旧任务', ?, 'discussion-v2', 1, ?)",
    )
    .run(snapshotId, h.projectId, sha("旧 Prompt"), agent, at);
  h.db
    .prepare("INSERT INTO approvals (id, project_id, snapshot_id, state, created_at) VALUES (?, ?, ?, 'APPROVED', ?)")
    .run(approvalId, h.projectId, snapshotId, at);
  h.db
    .prepare(
      "INSERT INTO rounds (id, project_id, round_index, state, task, task_source, recipients, history_mode, created_at) " +
        "VALUES (?, ?, 1, 'SUMMARIZED', '上一轮', 'human', ?, 'recent_with_summaries', ?)",
    )
    .run(roundId, h.projectId, JSON.stringify([agent]), at);
  h.db
    .prepare("INSERT INTO batches (id, project_id, round_id, kind, state, created_at) VALUES (?, ?, ?, 'initial', 'APPROVED', ?)")
    .run(batchId, h.projectId, roundId, at);
  h.db
    .prepare(
      "INSERT INTO turns (id, round_id, batch_id, agent, is_summary, approval_id, run_id, outcome, created_at, finished_at) " +
        "VALUES (?, ?, ?, ?, 0, ?, NULL, 'absent_quota', ?, ?)",
    )
    .run("turn_" + ulid(), roundId, batchId, agent, approvalId, at, at);
}

describe("D-32：额度缺席 + 替补派发", () => {
  it("自动替补：缺席的人按 AgentProfile.substitute 派给替补，批次里记 onBehalfOf，轮里还是原来的收件人", async () => {
    const h = await makeHarness({ quotaByProfile: { "deepseek-discuss": "exhausted" } });
    // deepseek 额度用尽，替补是 claude
    h.db.prepare("UPDATE agents SET substitute = 'claude' WHERE id = 'deepseek'").run();
    const result = await draft(h, ["deepseek", "codex"]);
    assert.equal(result.ok, true, JSON.stringify(result));
    const data = (result as unknown as { data: { round: { recipients: string[]; id: string }; batch: { id: string; items: { recipient: string; onBehalfOf: string | null; snapshotId: string }[] } } }).data;

    // 轮里「本来发给谁」不变
    assert.deepEqual(data.round.recipients.sort(), ["codex", "deepseek"]);
    const items = data.batch.items;
    assert.deepEqual(items.map((item) => [item.recipient, item.onBehalfOf]).sort(), [
      ["claude", "deepseek"],
      ["codex", null],
    ]);
    // 替补自己的 Snapshot 里写着「代 deepseek 回答」
    const prompt = h.db.prepare("SELECT content FROM prompt_snapshots WHERE id = ?").get(items.find((item) => item.recipient === "claude")!.snapshotId) as { content: string };
    assert.match(prompt.content, /代 deepseek 回答/);
    // 缺席的人这一轮没有 Turn
    const turns = h.db.prepare("SELECT agent, on_behalf_of FROM turns WHERE round_id = ? ORDER BY agent").all(data.round.id) as { agent: string; on_behalf_of: string | null }[];
    assert.deepEqual(turns.map((turn) => [turn.agent, turn.on_behalf_of]).sort(), [
      ["claude", "deepseek"],
      ["codex", null],
    ]);
    await close(h);
  });

  it("substitutes: [] 表示这一轮谁都不替，缺席的人照旧 agent_unavailable", async () => {
    const h = await makeHarness({ quotaByProfile: { "deepseek-discuss": "exhausted" } });
    h.db.prepare("UPDATE agents SET substitute = 'claude' WHERE id = 'deepseek'").run();
    const result = await draft(h, ["deepseek", "codex"], { substitutes: [] });
    assert.equal(failure(result).error, "agent_unavailable", JSON.stringify(result));
    assert.match(failure(result).message, /额度用尽/);
    await close(h);
  });

  it("替补自己也占着收件人的位置：validation_failed（一个人一轮只有一个 Turn）", async () => {
    const h = await makeHarness({ quotaByProfile: { "deepseek-discuss": "exhausted" } });
    const result = await draft(h, ["deepseek", "claude"], { substitutes: [{ absent: "deepseek", substitute: "claude" }] });
    assert.equal(failure(result).error, "validation_failed", JSON.stringify(result));
    await close(h);
  });

  it("显式替补：缺席的人不能同时是别人的替补（不做替补链）", async () => {
    const h = await makeHarness({ quotaByProfile: { "deepseek-discuss": "exhausted" } });
    const result = await draft(h, ["deepseek", "codex"], {
      substitutes: [
        { absent: "deepseek", substitute: "claude" },
        { absent: "codex", substitute: "deepseek" },
      ],
    });
    // schema 在解析阶段就挡掉；到不了 main
    assert.equal(result.ok, false, JSON.stringify(result));
    assert.equal(failure(result).error, "validation_failed", JSON.stringify(result));
    await close(h);
  });

  it("redraft 省略 substitutes：沿用旧批次的替补", async () => {
    const h = await makeHarness({ quotaByProfile: { "deepseek-discuss": "exhausted" } });
    h.db.prepare("UPDATE agents SET substitute = 'claude' WHERE id = 'deepseek'").run();
    const first = await draft(h, ["deepseek", "codex"]);
    assert.equal(first.ok, true, JSON.stringify(first));
    const roundId = (first as unknown as { data: { round: { id: string } } }).data.round.id;

    const again = await h.dispatcher.handleCommand({ type: "round.redraft", roundId, task: "换个任务" });
    assert.equal(again.ok, true, JSON.stringify(again));
    const batch = (again as unknown as { data: { batch: { items: { recipient: string; onBehalfOf: string | null }[] } } }).data.batch;
    assert.deepEqual(batch.items.map((item) => [item.recipient, item.onBehalfOf]).sort(), [
      ["claude", "deepseek"],
      ["codex", null],
    ]);
    await close(h);
  });
});


/** 种一轮「进行中」，其中某个 agent 的 Turn 是 absent_quota（retry 用） */
function seedRunningRoundWithAbsentTurn(h: Harness, agent: string): { roundId: string; turnId: string } {
  const now = new Date().toISOString();
  const roundId = "rnd_" + ulid();
  const snapshotId = "snap_" + ulid();
  const approvalId = "apr_" + ulid();
  const batchId = "bat_" + ulid();
  const turnId = "turn_" + ulid();
  h.db
    .prepare(
      "INSERT INTO prompt_snapshots (id, project_id, content, content_hash, nonce, contribution_ids, task_instruction, " +
        "reviewer_agent, adapter_version, token_estimate, created_at) " +
        "VALUES (?, ?, '进行中的 Prompt', ?, '0123456789abcdef', '[]', '任务', ?, 'discussion-v2', 1, ?)",
    )
    .run(snapshotId, h.projectId, sha("进行中的 Prompt"), agent, now);
  h.db
    .prepare("INSERT INTO approvals (id, project_id, snapshot_id, state, created_at) VALUES (?, ?, ?, 'APPROVED', ?)")
    .run(approvalId, h.projectId, snapshotId, now);
  h.db
    .prepare(
      "INSERT INTO rounds (id, project_id, round_index, state, task, task_source, recipients, history_mode, created_at) " +
        "VALUES (?, ?, 2, 'RUNNING', '任务', 'human', ?, 'recent_with_summaries', ?)",
    )
    .run(roundId, h.projectId, JSON.stringify([agent]), now);
  h.db
    .prepare("INSERT INTO batches (id, project_id, round_id, kind, state, created_at) VALUES (?, ?, ?, 'initial', 'APPROVED', ?)")
    .run(batchId, h.projectId, roundId, now);
  h.db
    .prepare(
      "INSERT INTO turns (id, round_id, batch_id, agent, is_summary, approval_id, run_id, outcome, created_at, finished_at) " +
        "VALUES (?, ?, ?, ?, 0, ?, NULL, 'absent_quota', ?, ?)",
    )
    .run(turnId, roundId, batchId, agent, approvalId, now, now);
  return { roundId, turnId };
}

describe("D-32：round.retry 带替补（C酱 #158 必须改 1）", () => {
  it("旧 Turn 被接上（superseded_by），而且不能反复派第二个替补", async () => {
    const h = await makeHarness({ quota: "ok" });
    const { roundId, turnId } = seedRunningRoundWithAbsentTurn(h, "deepseek");

    const first = await h.dispatcher.handleCommand({
      type: "round.retry",
      roundId,
      agent: "deepseek",
      substitute: "claude",
    });
    assert.equal(first.ok, true, JSON.stringify(first));
    const oldTurn = h.db.prepare("SELECT superseded_by FROM turns WHERE id = ?").get(turnId) as { superseded_by: string | null };
    assert.ok(oldTurn.superseded_by !== null, "旧 Turn 的 superseded_by 要指向新 Turn（替补的那个）");
    const newTurn = h.db
      .prepare("SELECT agent, on_behalf_of FROM turns WHERE id = ?")
      .get(oldTurn.superseded_by) as { agent: string; on_behalf_of: string | null };
    assert.deepEqual([newTurn.agent, newTurn.on_behalf_of], ["claude", "deepseek"]);

    // 再点一次（换一个人替）必须被拒：已经在重试了
    const again = await h.dispatcher.handleCommand({
      type: "round.retry",
      roundId,
      agent: "deepseek",
      substitute: "codex",
    });
    assert.equal(again.ok, false, JSON.stringify(again));
    assert.equal(failure(again).error, "invalid_state", JSON.stringify(again));
    await close(h);
  });

  it("节点没配额度来源（404）= 读不到，不因为上次用尽挡人（C-69）", async () => {
    const h = await makeHarness({ quotaByProfile: { "deepseek-discuss": "missing" } });
    seedAbsentTurn(h, "deepseek", new Date().toISOString());
    const result = await draft(h, ["deepseek"]);
    assert.equal(result.ok, true, JSON.stringify(result));
    await close(h);
  });

  it("并发两个 retry 只有一个能建批次 / Turn，另一个整批回滚（#163 复审必须改 1）", async () => {
    // 两个 retry 都卡在异步节点探测上：等两个都探测到了再一起放行。
    // 这样两边都已经读过了 supersededBy = null，执行顺序不再影响结论。
    let probed = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const guard = setTimeout(() => release(), 3_000);
    const h = await makeHarness({
      quota: "ok",
      probe: async () => {
        probed += 1;
        if (probed >= 2) release();
        await gate;
        return { reachable: true, profiles: ["claude-review", "deepseek-discuss", "codex-discuss"] };
      },
    });
    const { roundId, turnId } = seedRunningRoundWithAbsentTurn(h, "deepseek");

    const retry = () =>
      h.dispatcher.handleCommand({ type: "round.retry", roundId, agent: "deepseek", substitute: "claude" });
    const results = await Promise.all([retry(), retry()]);
    clearTimeout(guard);

    assert.equal(probed, 2, "两个 retry 都先通过了异步探测，这正是并发窗口");
    const ok = results.filter((result) => result.ok);
    const failed = results.filter((result) => !result.ok);
    assert.equal(ok.length, 1, JSON.stringify(results));
    assert.equal(failed.length, 1, JSON.stringify(results));
    assert.equal(failure(failed[0]!).error, "invalid_state", JSON.stringify(failed[0]));
    assert.equal(failure(failed[0]!).message, "这一位已经在重试了");

    const retryBatches = h.db.prepare("SELECT id FROM batches WHERE round_id = ? AND kind = 'retry'").all(roundId);
    assert.equal(retryBatches.length, 1, "失败的那一次不能留下可盖章的重复批次");
    assert.equal(
      (h.db.prepare("SELECT count(*) AS n FROM turns WHERE round_id = ? AND agent = 'claude'").get(roundId) as { n: number }).n,
      1,
      "只允许一个替补 Turn",
    );
    // 失败的那一次整批回滚：Snapshot / Approval 也不留（1 份种子 + 1 份成功的）
    assert.equal((h.db.prepare("SELECT count(*) AS n FROM prompt_snapshots").get() as { n: number }).n, 2);
    assert.equal((h.db.prepare("SELECT count(*) AS n FROM approvals").get() as { n: number }).n, 2);
    const oldTurn = h.db.prepare("SELECT superseded_by FROM turns WHERE id = ?").get(turnId) as { superseded_by: string | null };
    assert.ok(oldTurn.superseded_by !== null, "旧 Turn 要被唯一的新 Turn 接上");
    await close(h);
  });

  it("替补 → 暂停 → 恢复：新 Turn / batch_item 的 onBehalfOf 仍是原来那个人（#163 复审必须改 2）", async () => {
    const h = await makeHarness({ quota: "ok", holdProfiles: ["remote:claude-review"] });
    const { roundId } = seedRunningRoundWithAbsentTurn(h, "deepseek");

    const retried = (await h.dispatcher.handleCommand({
      type: "round.retry",
      roundId,
      agent: "deepseek",
      substitute: "claude",
    })) as any;
    assert.equal(retried.ok, true, JSON.stringify(retried));
    const approved = await approveBatchOf(h, retried.data);
    assert.equal(approved.ok, true, JSON.stringify(approved));
    await waitFor(
      () =>
        (h.db.prepare("SELECT outcome FROM turns WHERE round_id = ? AND agent = 'claude'").get(roundId) as { outcome: string })
          .outcome === "running",
      "claude running",
    );

    const paused = (await h.dispatcher.handleCommand({ type: "round.pause", roundId })) as any;
    assert.equal(paused.ok, true, JSON.stringify(paused));
    const pausedTurn = h.db
      .prepare(
        "SELECT t.id AS id, t.on_behalf_of AS on_behalf_of, t.outcome AS outcome, a.snapshot_id AS snapshot_id " +
          "FROM turns t JOIN approvals a ON a.id = t.approval_id WHERE t.round_id = ? AND t.agent = 'claude'",
      )
      .get(roundId) as { id: string; on_behalf_of: string | null; outcome: string; snapshot_id: string };
    assert.deepEqual([pausedTurn.outcome, pausedTurn.on_behalf_of], ["paused", "deepseek"]);

    const resumed = (await h.dispatcher.handleCommand({ type: "round.resume", roundId })) as any;
    assert.equal(resumed.ok, true, JSON.stringify(resumed));
    assert.equal(resumed.data.batch.kind, "resume");
    assert.equal(resumed.data.batch.items.length, 1);
    const item = resumed.data.batch.items[0] as { recipient: string; onBehalfOf: string | null; snapshotId: string };
    assert.deepEqual([item.recipient, item.onBehalfOf], ["claude", "deepseek"], "batch_item 不能把代答记成自己的发言");
    assert.equal(item.snapshotId, pausedTurn.snapshot_id, "复用暂停前那条 Snapshot");

    const newTurn = h.db
      .prepare("SELECT id, agent, on_behalf_of, outcome, batch_id FROM turns WHERE batch_id = ?")
      .get(resumed.data.batch.id) as {
      id: string;
      agent: string;
      on_behalf_of: string | null;
      outcome: string;
      batch_id: string;
    };
    assert.deepEqual([newTurn.agent, newTurn.on_behalf_of, newTurn.outcome], ["claude", "deepseek", "pending"]);
    const oldTurn = h.db
      .prepare("SELECT superseded_by FROM turns WHERE id = ?")
      .get(pausedTurn.id) as { superseded_by: string | null };
    assert.equal(oldTurn.superseded_by, newTurn.id);

    // 持久化的 onBehalfOf 和 Snapshot 里写的「代 X 回答」一致
    const snap = h.db.prepare("SELECT content FROM prompt_snapshots WHERE id = ?").get(pausedTurn.snapshot_id) as {
      content: string;
    };
    assert.match(snap.content, /本次代 deepseek 回答/);
    await close(h);
  });
});

describe("agents.activity（D-44）", () => {
  it("不认识的 agent → not_found", async () => {
    const h = await makeHarness();
    const result = await h.dispatcher.handleQuery({ type: "agents.activity", agent: "ghost" });
    assert.equal(failure(result).error, "not_found", JSON.stringify(result));
    await close(h);
  });

  it("起草后这位的活动在 current 里；出参按契约校验", async () => {
    const h = await makeHarness();
    const created = (await draft(h, ["deepseek"])) as unknown as { data: { round: { id: string; index: number } } };
    const result = (await h.dispatcher.handleQuery({ type: "agents.activity", agent: "deepseek", limit: 20 })) as unknown as {
      ok: boolean;
      data: { current: { kind: string; preview: string | null; turn?: { outcome: string } }[]; recent: unknown[]; nextCursor: unknown };
    };
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.data.current.length, 1, "盖章前是 pending，算「正在答」");
    const item = result.data.current[0]!;
    assert.equal(item.kind, "discussion");
    assert.equal(item.turn?.outcome, "pending");
    assert.equal(item.preview, "各自说说怎么做");
    assert.deepEqual(result.data.recent, []);
    assert.equal(result.data.nextCursor, null);
    assert.ok(created.data.round.id.length > 0);
    await close(h);
  });
});

describe("project notes in discussion prompts (D-46a)", () => {
  it("只把收件人自己那份笔记拼进 Prompt，并记进 Snapshot", async () => {
    const h = await makeHarness();
    try {
      const content = "约定：先跑测试再提交";
      const noteId = "note_" + ulid();
      insertProjectNote(h.db, {
        id: noteId,
        scope: { kind: "topic", projectId: h.projectId },
        agent: "deepseek",
        version: 1,
        parentId: null,
        content,
        contentHash: sha256Hex(content),
        updatedBy: "agent",
        reason: "reply",
        source: { kind: "turn", turnId: "turn_" + ulid() },
        revertedFromId: null,
        shrankALot: false,
        createdAt: new Date().toISOString(),
      } as never);

      const created = (await draft(h, ["deepseek", "codex"])) as unknown as {
        ok: boolean;
        data: { batch: { id: string } };
      };
      assert.equal(created.ok, true);
      const rows = h.db
        .prepare("SELECT recipient, snapshot_id FROM batch_items WHERE batch_id = ?")
        .all(created.data.batch.id) as { recipient: string; snapshot_id: string }[];
      const deep = h.repo.getSnapshot(rows.find((row) => row.recipient === "deepseek")!.snapshot_id);
      const codex = h.repo.getSnapshot(rows.find((row) => row.recipient === "codex")!.snapshot_id);
      assert.equal(deep.projectNoteId, noteId);
      assert.ok(deep.content.includes("项目笔记（第 1 版）"));
      assert.ok(deep.content.includes("约定：先跑测试再提交"));
      assert.equal(codex.projectNoteId ?? null, null);
      assert.ok(!codex.content.includes("约定：先跑测试再提交"));
    } finally {
      await close(h);
    }
  });
});
