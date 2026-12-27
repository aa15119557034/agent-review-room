// 合并门禁的一轮：看全部开着的 PR，写清缺什么；合并模式下满足条件的就打 tag 并合并。
import { baseVerifyState, decide, openSupervisorIssues, outOfScope } from "./decide.mjs";
import { all, readIssues, readPull, runsFor } from "./github.mjs";

const COMMENT = "<!-- merge-gate -->";
const redMark = branch => `<!-- merge-gate:red:${branch} -->`;
const RULES_MARK = "<!-- merge-gate:rulesets -->";

/** 外来文字放进评论前，去掉能触发格式或点名的字符。 */
const plain = text => String(text).replace(/[`<>@\r\n]/g, " ");

export function describe(result, mode) {
  const rows = [COMMENT, "**【门禁】**", ""];
  if (result.ok) rows.push(mode === "merge" ? "条件都满足，正在合并。" : "条件都满足。门禁现在只看不合，这个 PR 不会被自动合并。");
  else rows.push("还不能合并，缺这些：", "", ...result.missing.map(item => `- ${plain(item)}`));
  if (result.danger.length > 0) rows.push("", `危险改动：${result.danger.map(plain).join("、")}`);
  if (result.changesChecks) rows.push("", "注意：这个 PR 改了检查本身，绿灯不能全信，评审要重点看检查有没有被改松。");
  return rows.join("\n");
}

export async function runGate({ api, repo, config, mode, login, rulesets = [], log = console.log }) {
  const root = `/repos/${repo}`;
  const merging = mode === "merge";
  const issues = await readIssues(api, root);
  const mine = (mark, list = issues) => list.filter(item =>
    item.state === "open" && item.author === login && item.body?.includes(mark));

  const errors = [];
  const attempt = async (name, action) => {
    try {
      return await action();
    } catch (error) {
      errors.push(`${name}: ${error.message}`);
      log(`${name} 出错：${error.message}`);
      return undefined;
    }
  };

  async function openIssue(mark, title, body) {
    if (mine(mark).length === 0) await api("POST", `${root}/issues`, { title, body: `${mark}\n${body}` });
  }
  async function closeIssues(mark, reason) {
    for (const issue of mine(mark)) {
      await api("POST", `${root}/issues/${issue.number}/comments`, { body: `**【门禁】**\n${reason}` });
      await api("PATCH", `${root}/issues/${issue.number}`, { state: "closed" });
    }
  }

  async function tipOf(branch) {
    return (await api("GET", `${root}/git/ref/heads/${branch}`)).object.sha;
  }

  async function baseContext(branch) {
    const sha = await tipOf(branch);
    const { state, run } = baseVerifyState(branch, await runsFor(api, root, sha), config);
    if (merging && state === "none")
      await api("POST", `${root}/actions/workflows/${config.verify.workflow.split("/").at(-1)}/dispatches`, { ref: branch });
    if (merging && state === "red")
      await openIssue(redMark(branch), `[门禁] ${branch} 的检查变红了`,
        `**【门禁】**\n\`${sha}\` 上的检查没通过：${run.url}\n\n这个分支先停止合并，只放行提交信息里单独写了一行「处理 #本 issue 号」的修复 PR。变绿后自动恢复并关掉本 issue。`);
    if (merging && state === "green") await closeIssues(redMark(branch), `\`${sha}\` 的检查已经变绿，恢复合并。`);
    return { sha, state };
  }

  const contextFor = (branch, base, list = issues) => ({
    baseVerify: base.state,
    supervisorIssues: openSupervisorIssues(list, config),
    redIssues: mine(redMark(branch), list).map(item => item.number),
  });

  async function comment(number, body) {
    const comments = await all(api, `${root}/issues/${number}/comments`);
    const old = comments.find(item => item.user?.login === login && item.body?.startsWith(COMMENT));
    if (!old) await api("POST", `${root}/issues/${number}/comments`, { body });
    else if (old.body !== body) await api("PATCH", `${root}/issues/comments/${old.id}`, { body });
  }

  const setStatus = (sha, state, description) =>
    api("POST", `${root}/statuses/${sha}`, { state, context: config.statusContext, description });

  async function ensureTag(name, sha) {
    try {
      await api("POST", `${root}/git/refs`, { ref: `refs/tags/${name}`, sha });
    } catch (error) {
      if (error.status !== 422) throw error;
    }
    const existing = (await api("GET", `${root}/git/ref/tags/${name}`)).object.sha;
    if (existing !== sha) throw new Error(`tag ${name} 指向 ${existing}，不是 ${sha}`);
  }

  async function merge(number) {
    // 动手前全部重新读一遍，不用这一轮开头的旧数据。
    const pr = await readPull(api, root, number);
    if (pr.state !== "open") return false;
    const base = await baseContext(pr.base);
    const freshIssues = await readIssues(api, root);
    const result = decide(pr, contextFor(pr.base, base, freshIssues), config);
    if (!result.ok) return false;

    const tag = `before-merge/pr-${number}-${base.sha.slice(0, 7)}`;
    await ensureTag(tag, base.sha);
    let merged;
    try {
      await setStatus(pr.headSha, "success", "条件都满足");
      merged = await api("PUT", `${root}/pulls/${number}/merge`, {
        sha: pr.headSha, merge_method: "merge",
        commit_title: `${result.danger.length > 0 ? "【危险改动】" : ""}Merge pull request #${number}: ${pr.title}`,
      });
    } catch (error) {
      // 请求可能超时但其实已经合了，先问清楚；这里再出错也不能盖住原来的错误。
      const actual = await api("GET", `${root}/pulls/${number}`).catch(() => null);
      if (!actual?.merged) {
        await setStatus(pr.headSha, "failure", "合并没成功，下一轮重新核对").catch(() => {});
        throw error;
      }
      merged = { sha: actual.merge_commit_sha };
    }
    log(`#${number} 已合并`);
    // 已经合了：善后出错只记下来，不能让这一轮以为没合过。
    await attempt(`#${number} 合并后的记录`, () => recordMerge(number, pr, result, base.sha, tag, merged.sha));
    return true;
  }

  async function recordMerge(number, pr, result, baseSha, tag, mergedSha) {

    const record = [
      "**【门禁 · 合并记录】**",
      ...result.approvals.map(item => `- 评审：${item.reviewer}${item.passes.map(({ url, model }, index) => `${index === 0 ? "" : "；第二遍"}（${plain(model)}）${url}`).join(" ")}`),
      `- 审过的提交：\`${pr.headSha}\``,
      `- 合并前的 tag：\`${tag}\``,
      `- 危险改动：${result.danger.length > 0 ? `是（${result.danger.map(plain).join("、")}）` : "否"}`,
    ];
    const parent = (await api("GET", `${root}/git/commits/${mergedSha}`)).parents[0].sha;
    if (parent !== baseSha) {
      const actual = `before-merge/pr-${number}-${parent.slice(0, 7)}`;
      await ensureTag(actual, parent);
      record.push(`- 注意：合并的瞬间目标分支动过，以 \`${actual}\` 为准`);
    }
    if (result.danger.length > 0) await api("POST", `${root}/issues/${number}/labels`, { labels: ["危险改动"] });
    await api("POST", `${root}/issues/${number}/comments`, { body: record.join("\n") });
  }

  async function checkRulesets() {
    const problems = await rulesetProblems(api, root, rulesets);
    if (problems.length > 0)
      await openIssue(RULES_MARK, "[门禁] 分支保护和预期不一致",
        `**【门禁】**\n${problems.map(item => `- ${item}`).join("\n")}\n\n绕过名单门禁看不到，请顺便在网页上核对。`);
    else await closeIssues(RULES_MARK, "分支保护已和预期一致。");
    return problems;
  }

  // 保护没到位就不合并：否则「只有门禁能合」这个前提不成立。
  const problems = merging ? await attempt("分支保护", checkRulesets) : [];
  const mayMerge = merging && problems?.length === 0;

  const bases = new Map();
  for (const branch of config.targetBranches) {
    const base = await attempt(branch, () => baseContext(branch));
    if (base) bases.set(branch, base);
  }

  const results = [];
  const mergedInto = new Set();
  const pulls = await all(api, `${root}/pulls?state=open&sort=created&direction=asc`);
  for (const { number, base: { ref } } of pulls) {
    await attempt(`#${number}`, async () => {
      const base = bases.get(ref);
      if (!base) return;
      const pr = await readPull(api, root, number);
      // 列出之后可能刚被合并或关掉；这时 GitHub 不再给出能否合并，别往上面写过时的结论。
      if (pr.state !== "open" || outOfScope(pr, config) || pr.draft) return;
      const result = decide(pr, contextFor(ref, base), config);
      results.push({ number, ...result });
      log(`#${number} ${result.ok ? "可以合" : `缺：${result.missing.join("；")}`}`);
      await comment(number, describe(result, mode));
      // 合过一个之后，目标分支要重新跑检查，同一轮不再往里合。
      if (result.ok && mayMerge && !mergedInto.has(ref) && await merge(number)) mergedInto.add(ref);
    });
  }
  // 集成分支的推送不触发 verify；main 会触发，但刚合完可能还没登记，下一轮再补。
  for (const branch of mergedInto)
    if (branch !== "main") await attempt(`${branch} 重跑检查`, () => baseContext(branch));

  return { results, errors, merged: [...mergedInto] };
}

/** 现有规则集和仓库里的预期逐项比较。 */
export async function rulesetProblems(api, root, expected) {
  const summaries = await all(api, `${root}/rulesets`);
  const problems = [];
  for (const want of expected) {
    const found = summaries.filter(item => item.name === want.name);
    if (found.length !== 1) {
      problems.push(`规则集「${want.name}」应有 1 个，实际 ${found.length} 个`);
      continue;
    }
    const have = await api("GET", `${root}/rulesets/${found[0].id}`);
    for (const key of ["enforcement", "target", "conditions"])
      if (!covers(have[key], want[key])) problems.push(`规则集「${want.name}」的 ${key} 被改过`);
    for (const rule of want.rules)
      if (!have.rules.some(item => covers(item, rule))) problems.push(`规则集「${want.name}」缺规则 ${rule.type} 或参数被改过`);
  }
  return problems;
}

/** have 至少包含 want 的全部内容；GitHub 可能多返回一些默认字段。数组要一样长，不看顺序。 */
export function covers(have, want) {
  if (Array.isArray(want))
    return Array.isArray(have) && have.length === want.length && want.every(item => have.some(other => covers(other, item)));
  if (want !== null && typeof want === "object")
    return have !== null && typeof have === "object" && Object.keys(want).every(key => covers(have[key], want[key]));
  // GitHub 可能不返回值为 false 的默认字段。
  return have === want || (want === false && have === undefined);
}
