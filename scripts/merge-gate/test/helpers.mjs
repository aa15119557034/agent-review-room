import { readFileSync } from "node:fs";

export const config = JSON.parse(readFileSync(new URL("../../../.github/merge-gate.json", import.meta.url), "utf8"));
export const OWNER = "aa15119557034";
export const HEAD = "a".repeat(40);
export const at = minute => new Date(Date.UTC(2026, 11, 26, 12, minute)).toISOString();

export const verdict = (who, result = "通过", sha = HEAD, model = who === "小G" ? "Gemini Neon 高" : "Claude Opus 5.6") =>
  `**【${who} · 评审】**\n结论：${result}\n提交：${sha}\n模型：${model}`;
export const secondPass = (who, options = {}) => {
  const body = verdict(who, options.result, options.sha, options.model).replace("· 评审", "· 第二遍");
  const items = options.items ?? [
    "未说明的删除：src/a.ts，没有删除", "测试被改松：全部文件，没动测试",
    "绕过门禁：.github/ 没动", "描述和实际不符：src/a.ts、docs/分工.md 都对得上"];
  return [body, ...items].join("\n");
};

let serial = 0;
export const said = (body, minute, author = OWNER) => ({ author, body, updatedAt: at(minute), url: `https://x/${++serial}` });
export const file = (filename, extra = {}) => ({
  filename, status: "modified", additions: 1, deletions: 0, sha: "1", patch: "@@ -1 +1,2 @@\n+hello", ...extra,
});
export const commit = (message, parents = 1) => ({ sha: `c${++serial}`, message, parents });

/** 一个 C酱 写的、条件全满足的普通 PR。 */
export const pull = (extra = {}) => ({
  number: 7, title: "C-1 x", author: OWNER, draft: false, state: "open", sameRepo: true,
  branch: "claude/C-1-x", headSha: HEAD, base: "main", mergeable: true, changedFiles: 1,
  files: [file("apps/desktop/src/renderer/ui/App.tsx")],
  commits: [commit("[claude] C-1 x")], commitsComplete: true,
  comments: [said(verdict("小G"), 10)], reviews: [], baseChangedAt: null,
  checks: [{ id: 1, name: "windows", appId: 15368, suiteId: 1, conclusion: "success" }], statuses: [],
  runs: [{ id: 1, path: ".github/workflows/verify.yml", event: "pull_request", headBranch: "claude/C-1-x",
    status: "completed", conclusion: "success", suiteId: 1, createdAt: at(1) }],
  ...extra,
});
export const context = (extra = {}) => ({ baseVerify: "green", supervisorIssues: [], redIssues: [], ...extra });
