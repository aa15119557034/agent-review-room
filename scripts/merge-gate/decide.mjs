// 合并门禁的判定逻辑（ADR-009）。只算不联网：输入是从 GitHub 读来的原始数据，输出是能不能合、缺什么。

const ms = value => Date.parse(value);
const lines = text => (text ?? "").replaceAll("\r\n", "\n").split("\n");
const matches = (patterns, path) => patterns.some(pattern => new RegExp(pattern).test(path));

/** Claude Code 自动加的单行落款，只在评论末尾、只对 C酱 放宽。 */
const FOOTER = /\n+---\n+(?:🤖 )?_?Generated (?:by|with) \[Claude Code\]\(https:\/\/claude\.(?:ai|com)\/[^)\s]*\)_?$/u;

const SECOND_PASS_ITEMS = ["未说明的删除", "测试被改松", "绕过门禁", "描述和实际不符"];

/** 整条评论恰好是四行结论（第一遍）或八行结论（第二遍）才返回，否则返回 null。 */
export function parseVerdict(body) {
  let text = (body ?? "").replaceAll("\r\n", "\n").trim();
  if (/^\*\*【C酱 · (评审|第二遍)】\*\*/.test(text)) text = text.replace(FOOTER, "");
  const rows = text.split("\n").map(row => row.trimEnd());
  const [, reviewer, kind] = rows[0].match(/^\*\*【(C酱|小G) · (评审|第二遍)】\*\*$/) ?? [];
  const second = kind === "第二遍";
  if (rows.length !== (second ? 8 : 4)) return null;
  const items = rows.slice(4).map(row => row.match(/^([^:：]+)[:：]\s*(\S.*)$/));
  if (second && !SECOND_PASS_ITEMS.every((name, index) => items[index]?.[1].trim() === name)) return null;
  const result = rows[1].match(/^结论[:：]\s*(通过|必须改)$/)?.[1];
  const sha = rows[2].match(/^提交[:：]\s*(`?)([0-9a-f]{40})\1$/)?.[2];
  const model = rows[3].match(/^模型[:：]\s*(\S.*)$/)?.[1];
  return reviewer && result && sha && model ? { reviewer, second, result, sha, model, items: items.map(item => item[2]) } : null;
}

/** 第二遍的每一条都要写明查了哪些文件：「全部文件」，或这个 PR 真的改了的文件、文件名、所在目录。 */
export function namesChangedFiles(items, files) {
  const names = new Set(["全部文件"]);
  for (const path of files.flatMap(pathsOf)) {
    const parts = path.split("/");
    names.add(path).add(parts.at(-1));
    for (let depth = 1; depth < parts.length; depth++) names.add(`${parts.slice(0, depth).join("/")}/`);
  }
  return items.every(item => [...names].some(name => item.includes(name)));
}

/** 从宽认驳回：第一行署名是这位评审，正文任何地方写了「必须改」。 */
export function isRejection(body, reviewer) {
  const text = (body ?? "").trim();
  return text.split("\n", 1)[0].includes(`【${reviewer} ·`) && text.includes("必须改");
}

/** 提交信息里单独一行的声明，比如「作者：C酱」「处理 #12」「危险改动：是」。 */
export function declarations(commits) {
  const authors = new Set();
  const fixes = new Set();
  let dangerous = false;
  for (const commit of commits) {
    for (const raw of lines(commit.message)) {
      const row = raw.trim();
      const author = row.match(/^作者[:：]\s*(C酱|小G)$/)?.[1];
      const fix = row.match(/^处理\s*#(\d+)$/)?.[1];
      if (author) authors.add(author);
      if (fix) fixes.add(Number(fix));
      if (/^危险改动[:：]\s*是$/.test(row)) dangerous = true;
    }
  }
  return { authors, fixes, dangerous };
}

/** 作者 = 分支前缀 ∪ 提交前缀 ∪ 提交信息里的「作者：」。合并提交按父提交数量认，不看标题。 */
export function findAuthors(branch, commits, config) {
  const claimed = declarations(commits).authors;
  const authors = new Set(claimed);
  const byPrefix = prefix => Object.hasOwn(config.prefixes, prefix) ? config.prefixes[prefix] : undefined;
  const fromBranch = byPrefix(branch.split("/", 1)[0]);
  if (fromBranch) authors.add(fromBranch);
  const unclaimed = [];
  for (const commit of commits) {
    if (commit.parents >= 2) continue;
    const prefix = commit.message.match(/^\[([a-z]+)\]/i)?.[1] ?? "";
    const author = byPrefix(prefix.toLowerCase());
    if (author) authors.add(author);
    else if (claimed.size === 0) unclaimed.push(commit.sha);
  }
  return { authors: [...authors].sort(), unclaimed };
}

const pathsOf = file => [file.filename, file.previous_filename].filter(Boolean);

/** 返回危险改动的原因；空数组表示不是危险改动。 */
export function dangerReasons(files, changedFiles, declared, config) {
  const rules = config.danger;
  const reasons = new Set();
  if (declared) reasons.add("作者声明");

  const deletedLines = files
    .filter(file => !rules.lockFiles.includes(file.filename))
    .reduce((sum, file) => sum + file.deletions, 0);
  const deletedFiles = files.filter(file => file.status === "removed").length;
  if (deletedLines >= rules.deletedLines || deletedFiles >= rules.deletedFiles)
    reasons.add(`大量删除（${deletedLines} 行，${deletedFiles} 个文件）`);
  if (files.length < changedFiles || files.length >= 3000) reasons.add("看不全：文件太多");

  const keywords = rules.keywords.map(word => word.toLowerCase());
  for (const file of files) {
    const paths = pathsOf(file);
    for (const [name, patterns] of Object.entries(rules.paths))
      if (paths.some(path => matches(patterns, path))) reasons.add(name);

    const isTest = path =>
      /\.test\.[^/]+$/.test(path) ||
      (/(^|\/)(test|e2e)\//.test(path) && !new RegExp(rules.testNotDangerous).test(path));
    if (!["added", "copied"].includes(file.status) && paths.some(isTest)) reasons.add("改已有测试");

    const changed = lines(file.patch).filter(row => /^[+-]/.test(row));
    const text = changed.join("\n").toLowerCase();
    if (keywords.some(word => text.includes(word))) reasons.add("密钥和权限（关键词）");

    if (!isFullyVisible(file, changed, rules)) reasons.add("看不全：有文本文件拿不到差异");
  }
  return [...reasons];
}

const EMPTY_BLOB = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391";

function isFullyVisible(file, changed, rules) {
  if (file.patch !== undefined) return changed.length === file.additions + file.deletions;
  if (file.additions + file.deletions > 0) return false;
  if (file.status === "renamed" || file.sha === EMPTY_BLOB) return true;
  return rules.binaryExtensions.includes(file.filename.split(".").at(-1).toLowerCase());
}

/** 改了检查脚本的 PR 不许夹带别的文件。返回夹带的文件。 */
export function smuggledFiles(files, config) {
  const all = files.flatMap(pathsOf);
  if (!all.some(path => matches(config.checkChangePaths, path))) return [];
  return all.filter(path => !matches(config.checkChangeOnlyWith, path));
}

/** 找这位评审对当前提交仍然有效的「通过」。危险改动还要有晚于第一遍的第二遍。 */
export function findApproval(reviewer, pr, needSecond, config) {
  const account = config.accounts[reviewer];
  const model = config.models[reviewer];
  const verdicts = pr.comments
    .filter(comment => comment.author === account)
    .map(comment => ({ ...comment, at: ms(comment.updatedAt), verdict: parseVerdict(comment.body) }));
  const isPass = ({ verdict }) => verdict?.reviewer === reviewer && verdict.result === "通过";
  const usable = verdicts
    .filter(item => isPass(item) && item.verdict.sha === pr.headSha &&
      item.verdict.model.startsWith(model.startsWith) &&
      !item.verdict.model.toLowerCase().includes(model.notContains.toLowerCase()))
    .sort((a, b) => b.at - a.at);

  const first = usable.find(item => !item.verdict.second);
  if (!first) return { reviewer, missing: `还没有${reviewer}对当前提交的「通过」` };
  if (pr.baseChangedAt && ms(pr.baseChangedAt) >= first.at)
    return { reviewer, missing: `通过之后换过目标分支，要${reviewer}重新评审` };
  // 合格的「通过」里提到「必须改」三个字不算驳回，其他情况从宽都算。
  const rejected = [...verdicts.filter(item => !isPass(item)), ...pr.reviews].some(comment =>
    comment.author === account && ms(comment.updatedAt) >= first.at && isRejection(comment.body, reviewer));
  if (rejected) return { reviewer, missing: `${reviewer}通过之后又提了「必须改」` };

  const second = usable.find(item => item.verdict.second && item.at > first.at);
  if (needSecond && !second) return { reviewer, missing: `危险改动还缺${reviewer}的第二遍` };
  if (needSecond && !namesChangedFiles(second.verdict.items, pr.files))
    return { reviewer, missing: `${reviewer}的第二遍有一条没写查了哪些文件（要写这个 PR 改到的文件，或「全部文件」）` };
  return { reviewer, passes: [first, ...(needSecond ? [second] : [])].map(({ url, verdict }) => ({ url, model: verdict.model })) };
}

/** 最新一次 verify 的结果：green / red / pending / none。被取消的当没跑过。 */
export function verifyState(runs, config, accept) {
  const latest = runs
    .filter(run => run.path.split("@")[0] === config.verify.workflow && accept(run))
    .sort((a, b) => b.id - a.id)[0];
  if (!latest || (latest.status === "completed" && latest.conclusion === "cancelled")) return { state: "none" };
  if (latest.status !== "completed") return { state: "pending", run: latest };
  return { state: latest.conclusion === "success" ? "green" : "red", run: latest };
}

/** 目标分支自己的 verify，只认推送和手动触发的，不认 PR 上跑的。 */
export const baseVerifyState = (branch, runs, config) =>
  verifyState(runs, config, run => run.headBranch === branch && ["push", "workflow_dispatch"].includes(run.event));

function checkProblems(pr, config) {
  // 检查记录分不出是哪个 PR 触发的，所以同一个提交开过别的 PR 时，绿灯可能是对着别的目标分支跑的。
  if (pr.twins.length > 0)
    return [`同一个提交还开过别的 PR（${pr.twins.map(number => `#${number}`).join("、")}），要推一个新提交重新检查和评审`];
  const { state, run } = verifyState(pr.runs, config, item =>
    item.event === "pull_request" && item.headBranch === pr.branch);
  if (state === "none") return ["当前提交还没跑检查"];
  if (state === "pending") return ["检查还没跑完"];
  const ours = pr.checks.find(check =>
    check.name === config.verify.check && check.appId === config.verify.appId && check.suiteId === run.suiteId);
  if (state === "red" || ours?.conclusion !== "success") return ["检查没通过"];
  if (pr.baseChangedAt && ms(run.createdAt) <= ms(pr.baseChangedAt))
    return ["换过目标分支，要合进新目标分支并推新提交，重新跑检查"];
  // 重开 PR 会让同名检查留下被取消的旧记录，每个名字只看最新一次；我们自己的检查上面已单独核对。
  const newest = new Map();
  for (const check of [...pr.checks].sort((a, b) => a.id - b.id)) newest.set(`${check.appId}:${check.name}`, check);
  const others = [...newest.values()].filter(check => !["success", "neutral", "skipped"].includes(check.conclusion));
  const statuses = pr.statuses.filter(item => item.context !== config.statusContext && item.state !== "success");
  return [
    ...others.map(check => `其他检查没通过或没跑完：${check.name}`),
    ...statuses.map(item => `其他检查没通过或没跑完：${item.context}`),
  ];
}

/** 不归门禁管的 PR 返回原因；归它管返回 null。 */
export function outOfScope(pr, config) {
  if (!Object.values(config.accounts).includes(pr.author)) return "不是白名单账号开的";
  if (!pr.sameRepo) return "来自 fork";
  if (!config.targetBranches.includes(pr.base)) return "目标分支不归门禁管";
  return null;
}

/**
 * 核对 ADR-009 第 4 节的全部条件。
 * context: { baseVerify, redIssues: number[], supervisorIssues: number[] }
 */
export function decide(pr, context, config) {
  const skipped = outOfScope(pr, config);
  if (skipped) return { skipped, ok: false, missing: [skipped], danger: [], approvals: [] };

  const missing = [];
  if (pr.draft) missing.push("还是草稿");
  if (pr.mergeable === false) missing.push("和目标分支有冲突");
  else if (pr.mergeable !== true) missing.push("GitHub 还没算出有没有冲突");
  missing.push(...checkProblems(pr, config));

  const declared = declarations(pr.commits);
  const { authors, unclaimed } = findAuthors(pr.branch, pr.commits, config);
  if (!pr.commitsComplete) missing.push("提交列表没取全");
  if (unclaimed.length > 0)
    missing.push(`有 ${unclaimed.length} 个提交认不出作者，接手的人要在新提交里单独写一行「作者：C酱」或「作者：小G」`);
  if (authors.length === 0) missing.push("认不出作者");

  const others = authors.length === 0 ? [] : Object.keys(config.accounts).filter(name =>
    authors.length > 1 || !authors.includes(name));
  const danger = dangerReasons(pr.files, pr.changedFiles, declared.dangerous, config);
  const approvals = others.map(reviewer => findApproval(reviewer, pr, danger.length > 0, config));
  missing.push(...approvals.flatMap(item => item.missing ?? []));

  const open = danger.length > 0 ? context.supervisorIssues : [];
  if (open.length > 0 && !open.some(number => declared.fixes.has(number)))
    missing.push(`还有没处理完的监工 issue：${open.map(number => `#${number}`).join("、")}`);

  const smuggled = smuggledFiles(pr.files, config);
  if (smuggled.length > 0) missing.push(`改了检查脚本，不能夹带其他文件（${smuggled.length} 个）`);

  const base = context.baseVerify;
  if (base === "none") missing.push("目标分支最新提交还没跑检查");
  if (base === "pending") missing.push("目标分支的检查还没跑完");
  if (base === "red" && !context.redIssues.some(number => declared.fixes.has(number)))
    missing.push("目标分支的检查是红的，只放行修它的 PR");

  return {
    ok: missing.length === 0,
    missing, danger, authors, approvals,
    changesChecks: pr.files.flatMap(pathsOf).some(path => matches(config.checkChangePaths, path)),
  };
}

/** 未处理完的监工 issue：开着的，或者不是白名单账号关掉的。 */
export function openSupervisorIssues(issues, config) {
  const accounts = Object.values(config.accounts);
  return issues
    .filter(issue => accounts.includes(issue.author) && issue.title.startsWith("[监工]") &&
      `${issue.title}\n${issue.body ?? ""}`.includes("必须改") &&
      (issue.state === "open" || !accounts.includes(issue.closedBy)))
    .map(issue => issue.number);
}
