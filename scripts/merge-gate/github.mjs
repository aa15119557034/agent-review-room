// GitHub 接口。只读取 PR 的信息，从不下载或运行 PR 里的代码。
import { createSign } from "node:crypto";

const API = "https://api.github.com";

export class GitHubError extends Error {
  constructor(status, method, path, message) {
    super(`${method} ${path} -> ${status} ${message}`);
    this.status = status;
  }
}

export function createApi(token, fetchImpl = fetch) {
  return async function api(method, path, body) {
    const response = await fetchImpl(API + path, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "user-agent": "merge-gate",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await response.text();
    if (!response.ok) throw new GitHubError(response.status, method, path, text.slice(0, 300));
    return text ? JSON.parse(text) : null;
  };
}

const base64url = value => Buffer.from(value).toString("base64url");

/** 用 App 私钥换一个只对本仓库有效的短期令牌。私钥和令牌都不写日志。 */
export async function appSession(appId, privateKey, repo, fetchImpl = fetch) {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = [{ alg: "RS256", typ: "JWT" }, { iat: now - 60, exp: now + 540, iss: String(appId) }]
    .map(part => base64url(JSON.stringify(part))).join(".");
  const signature = createSign("RSA-SHA256").update(unsigned).sign(privateKey, "base64url");
  const asApp = createApi(`${unsigned}.${signature}`, fetchImpl);
  const app = await asApp("GET", "/app");
  const installation = await asApp("GET", `/repos/${repo}/installation`);
  const { token } = await asApp("POST", `/app/installations/${installation.id}/access_tokens`, {
    repositories: [repo.split("/")[1]],
  });
  return { api: createApi(token, fetchImpl), login: `${app.slug}[bot]` };
}

/** 逐页取完。pick 从一页里取出列表。 */
export async function all(api, path, pick = page => page) {
  const items = [];
  for (let page = 1; ; page++) {
    const batch = pick(await api("GET", `${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`));
    items.push(...batch);
    if (batch.length < 100) return items;
  }
}

const comment = item => ({
  author: item.user?.login, body: item.body, url: item.html_url, updatedAt: item.updated_at ?? item.submitted_at,
});

const run = item => ({
  id: item.id, path: item.path, event: item.event, headBranch: item.head_branch, status: item.status,
  conclusion: item.conclusion, suiteId: item.check_suite_id, createdAt: item.created_at, url: item.html_url,
});

export const runsFor = async (api, root, sha) =>
  (await all(api, `${root}/actions/runs?head_sha=${sha}`, page => page.workflow_runs)).map(run);

/**
 * 比较接口分页取提交，不受 PR 提交接口 250 个的限制。
 * 和目标分支当前提交比，不用 PR 里记的旧基点：否则合进来的 main 上别人的提交会被算成这个 PR 的作者。
 */
async function commitsOf(api, root, branch, head) {
  const base = (await api("GET", `${root}/git/ref/heads/${branch}`)).object.sha;
  let total = 0;
  const commits = await all(api, `${root}/compare/${base}...${head}`, page => {
    total = page.total_commits;
    return page.commits;
  });
  return {
    commitsComplete: commits.length === total,
    commits: commits.map(item => ({ sha: item.sha, message: item.commit.message, parents: item.parents.length })),
  };
}

/** 读一个 PR 的全部判定材料。 */
export async function readPull(api, root, number) {
  const raw = await api("GET", `${root}/pulls/${number}`);
  const head = raw.head.sha;
  const [files, issueComments, reviews, inline, timeline, checks, statuses, runs, siblings, commits] = await Promise.all([
    all(api, `${root}/pulls/${number}/files`),
    all(api, `${root}/issues/${number}/comments`),
    all(api, `${root}/pulls/${number}/reviews`),
    all(api, `${root}/pulls/${number}/comments`),
    all(api, `${root}/issues/${number}/timeline`),
    all(api, `${root}/commits/${head}/check-runs`, page => page.check_runs),
    all(api, `${root}/commits/${head}/status`, page => page.statuses),
    runsFor(api, root, head),
    all(api, `${root}/pulls?state=all&head=${raw.base.repo.owner.login}:${encodeURIComponent(raw.head.ref)}`),
    commitsOf(api, root, raw.base.ref, head),
  ]);
  return {
    number, title: raw.title, author: raw.user.login, draft: raw.draft, state: raw.state,
    sameRepo: raw.head.repo?.full_name === raw.base.repo.full_name,
    branch: raw.head.ref, headSha: head, base: raw.base.ref,
    mergeable: raw.mergeable, changedFiles: raw.changed_files, files,
    comments: issueComments.map(comment), reviews: [...reviews, ...inline].map(comment),
    baseChangedAt: timeline
      .filter(item => ["base_ref_changed", "automatic_base_change_succeeded"].includes(item.event))
      .map(item => item.created_at).sort().at(-1) ?? null,
    checks: checks.map(item => ({
      id: item.id, name: item.name, appId: item.app?.id, suiteId: item.check_suite?.id, conclusion: item.conclusion,
    })),
    twins: siblings.filter(item => item.number !== number && item.head.sha === head).map(item => item.number),
    statuses, runs, ...commits,
  };
}

export async function readIssues(api, root) {
  const items = await all(api, `${root}/issues?state=all`);
  return items.filter(item => !item.pull_request).map(item => ({
    number: item.number, title: item.title, body: item.body, state: item.state,
    author: item.user?.login, closedBy: item.closed_by?.login ?? null,
  }));
}
