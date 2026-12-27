import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { covers, runGate } from "../gate.mjs";
import { GitHubError } from "../github.mjs";
import { HEAD, OWNER, at, config, secondPass, verdict } from "./helpers.mjs";

const BOT = "gate[bot]";
const BASE = "b".repeat(40);
const MERGED = "c".repeat(40);
const WORLD = config.targetBranches[1];
const folder = new URL("../../../.github/rulesets/", import.meta.url);
const rulesets = readdirSync(folder).sort().map(name =>
  JSON.parse(readFileSync(new URL(name, folder), "utf8").replaceAll('"GATE_APP_ID"', "99")));

/** 假 GitHub：只实现门禁用到的接口，记下所有写操作。 */
function github(options = {}) {
  const state = {
    tips: { main: BASE, [WORLD]: "d".repeat(40) }, tags: {}, issues: [], writes: [],
    rulesets: structuredClone(rulesets).map((item, id) => ({ ...item, id })),
    baseConclusion: "success", mergeFails: false, parent: undefined, files: ["apps/desktop/src/renderer/a.ts"],
    pulls: [{ number: 7, ref: "main" }], comments: { 7: [] }, ...options,
  };
  const user = login => ({ login });
  let id = 100;
  const add = (number, body, login, minute) =>
    (state.comments[number] ??= []).push({ id: ++id, user: user(login), body, html_url: `https://x/${id}`, updated_at: at(minute) });
  for (const { number } of state.pulls) {
    add(number, verdict("小G"), OWNER, 10);
    if (state.second) add(number, secondPass("小G"), OWNER, 11);
  }
  const verifyRun = (extra) => ({ id: 1, path: ".github/workflows/verify.yml", status: "completed",
    conclusion: "success", check_suite_id: 1, created_at: at(1), html_url: "https://run", ...extra });
  const pullOf = ({ number, ref }) => ({
    number, title: "C-1 x", user: user(OWNER), draft: false, state: state.justClosed?.includes(number) ? "closed" : "open", mergeable: true, changed_files: state.files.length,
    head: { ref: `claude/${number}`, sha: HEAD, repo: { full_name: "o/r" } },
    base: { ref, sha: state.tips[ref], repo: { full_name: "o/r", owner: { login: "o" } } },
    merged: state.reallyMerged, merge_commit_sha: MERGED,
  });

  async function api(method, fullPath, body) {
    const [path, query = ""] = fullPath.replace("/repos/o/r", "").split("?");
    const params = new URLSearchParams(query);
    const page = items => items.slice((params.get("page") - 1) * 100, params.get("page") * 100);
    if (method !== "GET") {
      state.writes.push({ method, path, body });
      if (state.breaks?.(method, path, body)) throw new GitHubError(502, method, path, "坏了");
      if (path === "/git/refs") {
        const name = body.ref.replace("refs/tags/", "");
        if (state.tags[name]) throw new GitHubError(422, method, path, "exists");
        state.tags[name] = body.sha;
      }
      if (path.endsWith("/merge")) {
        if (state.reallyMerged) throw new Error("超时");
        if (state.mergeFails) throw new GitHubError(409, method, path, "head moved");
        return { sha: MERGED };
      }
      if (path === "/issues") state.issues.push({ number: 900, title: body.title, body: body.body, state: "open", user: user(BOT) });
      const comment = path.match(/^\/issues\/(\d+)\/comments$/);
      if (comment) add(Number(comment[1]), body.body, BOT, 30);
      const edited = path.match(/^\/issues\/comments\/(\d+)$/);
      if (edited) Object.values(state.comments).flat().find(item => item.id === Number(edited[1])).body = body.body;
      return {};
    }
    const number = Number(path.match(/^\/(?:pulls|issues)\/(\d+)/)?.[1]);
    if (path === "/issues") return page(state.issues);
    if (path === "/pulls") {
      const head = params.get("head");
      const open = state.pulls.map(pullOf);
      return page(head ? [...open, ...(state.closedPulls ?? [])].filter(item => `o:${item.head.ref}` === head) : open);
    }
    if (/^\/pulls\/\d+$/.test(path)) return pullOf(state.pulls.find(item => item.number === number));
    if (path.endsWith("/files")) return page(state.files.map(filename =>
      ({ filename, status: "modified", additions: 1, deletions: 0, sha: "1", patch: "+a" })));
    if (/^\/issues\/\d+\/comments$/.test(path)) return page(state.comments[number] ?? []);
    if (path.endsWith("/reviews") || path.endsWith("/comments") || path.endsWith("/timeline")) return [];
    if (path.endsWith("/check-runs")) return { check_runs: page([{ id: 1, name: "windows", app: { id: 15368 }, check_suite: { id: 1 }, conclusion: "success" }]) };
    if (path.endsWith("/status")) return { statuses: [] };
    if (path === "/actions/runs") {
      const sha = params.get("head_sha");
      const branch = Object.keys(state.tips).find(name => state.tips[name] === sha);
      if (branch) return { workflow_runs: page(state.baseConclusion ? [verifyRun({ event: "push", head_branch: branch, conclusion: state.baseConclusion })] : []) };
      return { workflow_runs: page(state.pulls.map(item => verifyRun({ event: "pull_request", head_branch: `claude/${item.number}` }))) };
    }
    if (path.startsWith("/compare/")) return { total_commits: 1, commits: page([{ sha: HEAD, commit: { message: "[claude] C-1 x" }, parents: [{}] }]) };
    if (path.startsWith("/git/ref/heads/")) return { object: { sha: state.tips[path.slice("/git/ref/heads/".length)] } };
    if (path.startsWith("/git/ref/tags/")) return { object: { sha: state.tags[path.slice("/git/ref/tags/".length)] } };
    if (path === `/git/commits/${MERGED}`) return { parents: [{ sha: state.parent ?? BASE }, { sha: HEAD }] };
    if (path === "/rulesets") return page(state.rulesets.map(({ id, name }) => ({ id, name })));
    if (path.startsWith("/rulesets/")) return state.rulesets.find(item => item.id === Number(path.split("/")[2]));
    throw new Error(`假接口没有 ${method} ${path}`);
  }
  return { api, state, wrote: pattern => state.writes.filter(item => pattern.test(`${item.method} ${item.path}`)) };
}
const go = (hub, mode = "merge") =>
  runGate({ api: hub.api, repo: "o/r", config, mode, login: BOT, rulesets, log: () => {} });

test("只看不合：只写一条评论，重复跑不刷屏", async () => {
  const hub = github();
  await go(hub, "observe");
  await go(hub, "observe");
  assert.deepEqual(hub.state.writes.map(item => item.path), ["/issues/7/comments"]);
  assert.match(hub.state.writes[0].body.body, /只看不合/);
});

test("合并：先打 tag，再发状态，再合并，最后写记录", async () => {
  const hub = github();
  const { errors, merged } = await go(hub);
  assert.deepEqual(errors, []);
  assert.deepEqual(merged, ["main"]);
  const order = hub.state.writes.map(item => item.path);
  const steps = ["/git/refs", `/statuses/${HEAD}`, "/pulls/7/merge"].map(path => order.indexOf(path));
  assert.ok(steps[0] >= 0 && steps[0] < steps[1] && steps[1] < steps[2]);
  assert.equal(hub.state.tags["before-merge/pr-7-bbbbbbb"], BASE);
  const [merge] = hub.wrote(/merge$/);
  assert.equal(merge.body.sha, HEAD);
  assert.equal(merge.body.merge_method, "merge");
  assert.doesNotMatch(merge.body.commit_title, /危险/);
  assert.match(hub.state.comments[7].at(-1).body, /合并记录/);
});

test("危险改动：缺第二遍不合；两遍都有就标记并合并", async () => {
  const files = ["packages/schemas/src/a.ts"];
  const waiting = github({ files });
  await go(waiting);
  assert.equal(waiting.wrote(/merge$/).length, 0);
  assert.match(waiting.state.comments[7].at(-1).body, /第二遍/);

  const ready = github({ files, second: true });
  await go(ready);
  assert.match(ready.wrote(/merge$/)[0].body.commit_title, /^【危险改动】/);
  assert.equal(ready.wrote(/labels$/).length, 1);
  assert.match(ready.state.comments[7].at(-1).body, /；第二遍（Gemini Neon 高）https/);
});

test("合并失败：状态改回失败，下一轮能重试", async () => {
  const hub = github({ mergeFails: true });
  assert.equal((await go(hub)).errors.length, 1);
  assert.equal(hub.wrote(/statuses/).at(-1).body.state, "failure");
  hub.state.mergeFails = false;
  assert.deepEqual((await go(hub)).merged, ["main"]);
});

test("同名 tag 指向别的提交就不合", async () => {
  const hub = github({ tags: { "before-merge/pr-7-bbbbbbb": MERGED } });
  assert.equal((await go(hub)).errors.length, 1);
  assert.equal(hub.wrote(/merge$/).length, 0);
});

test("合并瞬间目标分支动过：补打真正的 tag", async () => {
  const parent = "e".repeat(40);
  const hub = github({ parent });
  await go(hub);
  assert.equal(hub.state.tags["before-merge/pr-7-eeeeeee"], parent);
});

test("同一轮每个目标分支最多合一个", async () => {
  const hub = github({ pulls: [{ number: 7, ref: "main" }, { number: 8, ref: "main" }, { number: 9, ref: WORLD }] });
  await go(hub);
  assert.deepEqual(hub.wrote(/merge$/).map(item => item.path), ["/pulls/7/merge", "/pulls/9/merge"]);
});

test("目标分支红了：开一个 issue、不合并；变绿后自动关", async () => {
  const hub = github({ baseConclusion: "failure" });
  await go(hub);
  await go(hub);
  assert.equal(hub.state.issues.filter(item => item.title.includes("main 的")).length, 1);
  assert.equal(hub.wrote(/merge$/).length, 0);
  hub.state.baseConclusion = "success";
  await go(hub);
  assert.equal(hub.wrote(/PATCH \/issues\/900$/)[0].body.state, "closed");
});

test("陌生人开的同名 issue 不影响门禁", async () => {
  const body = "<!-- merge-gate:red:main -->";
  const hub = github({ issues: [{ number: 5, title: "[门禁] main 的检查变红了", body, state: "open", user: { login: "stranger" } }] });
  await go(hub);
  assert.equal(hub.wrote(/merge$/).length, 1);
  assert.equal(hub.wrote(/PATCH/).length, 0);
});

test("目标分支没跑过检查就触发一次，只看不合时不触发", async () => {
  const hub = github({ baseConclusion: null });
  await go(hub);
  assert.deepEqual(hub.wrote(/dispatches$/).map(item => item.body.ref).sort(), [...config.targetBranches].sort());
  assert.equal(hub.wrote(/merge$/).length, 0);
  const quiet = github({ baseConclusion: null });
  await go(quiet, "observe");
  assert.equal(quiet.wrote(/dispatches$/).length, 0);
});

test("分支保护被关或被改：开 issue，不合并", async () => {
  for (const change of [
    state => state.rulesets.pop(),
    state => { state.rulesets[0].enforcement = "disabled"; },
    state => { state.rulesets[0].rules.pop(); },
    state => { state.rulesets[0].rules[2].parameters.allowed_merge_methods.push("squash"); },
    state => { state.rulesets[1].conditions.ref_name.exclude.push("refs/heads/main"); },
  ]) {
    const hub = github();
    change(hub.state);
    await go(hub);
    assert.equal(hub.wrote(/merge$/).length, 0);
    assert.match(hub.wrote(/POST \/issues$/)[0].body.title, /分支保护/);
  }
});

test("GitHub 多返回默认字段不算被改", () => {
  assert.ok(covers({ a: 1, b: [{ c: 2, d: 3 }] }, { b: [{ c: 2 }] }));
  assert.equal(covers({ b: [] }, { b: [{ c: 2 }] }), false);
});

test("同一个提交开过别的 PR：绿灯可能是借来的，不合", async () => {
  const twin = sha => github({ closedPulls: [{ number: 6, head: { ref: "claude/7", sha } }] });
  const same = twin(HEAD);
  await go(same);
  assert.equal(same.wrote(/merge$/).length, 0);
  assert.match(same.state.comments[7].at(-1).body, /#6/);
  assert.deepEqual((await go(twin(BASE))).merged, ["main"]);
});

test("合完之后善后出错：记下错误，但同一轮不再往里合，集成分支照样重跑检查", async () => {
  const hub = github({
    pulls: [{ number: 7, ref: WORLD }, { number: 8, ref: WORLD }], files: ["packages/schemas/src/a.ts"], second: true,
    breaks: (method, path) => path.endsWith("/labels"),
  });
  const { errors, merged } = await go(hub);
  assert.deepEqual(merged, [WORLD]);
  assert.match(errors.join(), /合并后的记录/);
  assert.deepEqual(hub.wrote(/merge$/).map(item => item.path), ["/pulls/7/merge"]);
  assert.equal(hub.wrote(/statuses/).at(-1).body.state, "success");
});

test("合并请求超时但其实合了：按合了处理", async () => {
  const hub = github({ reallyMerged: true });
  assert.deepEqual((await go(hub)).merged, ["main"]);
  assert.match(hub.state.comments[7].at(-1).body, /合并记录/);
});

test("改回失败状态时再出错，报的仍是合并的错", async () => {
  const hub = github({ mergeFails: true, breaks: (method, path, body) => body.state === "failure" });
  assert.match((await go(hub)).errors.join(), /head moved/);
});

test("列出之后刚被合掉的 PR 不再写评论", async () => {
  const hub = github({ justClosed: [7] });
  const { results, errors } = await go(hub, "observe");
  assert.deepEqual(errors, []);
  assert.deepEqual(results, []);
  assert.equal(hub.state.writes.length, 0);
});
