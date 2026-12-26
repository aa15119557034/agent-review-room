// 工作流入口。没配好 App 时用工作流自带的令牌，只看不合。
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runGate } from "./gate.mjs";
import { appSession, createApi } from "./github.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const readJson = path => JSON.parse(readFileSync(path, "utf8"));
const { GITHUB_REPOSITORY: repo, GITHUB_TOKEN, GATE_APP_ID, GATE_PRIVATE_KEY, GATE_MODE } = process.env;

const mode = GATE_MODE === "merge" ? "merge" : "observe";
if (GATE_APP_ID && !/^\d+$/.test(GATE_APP_ID)) throw new Error("GATE_APP_ID 要填数字的 App ID");
const hasApp = Boolean(GATE_APP_ID && GATE_PRIVATE_KEY);
if (mode === "merge" && !hasApp) throw new Error("合并模式必须先配好门禁 App");

const { api, login } = hasApp
  ? await appSession(GATE_APP_ID, GATE_PRIVATE_KEY, repo)
  : { api: createApi(GITHUB_TOKEN), login: "github-actions[bot]" };

const folder = join(root, ".github/rulesets");
const rulesets = readdirSync(folder).filter(name => name.endsWith(".json")).sort().map(name =>
  JSON.parse(readFileSync(join(folder, name), "utf8").replaceAll('"GATE_APP_ID"', String(Number(GATE_APP_ID) || 0))));

console.log(`模式：${mode}，身份：${login}`);
const { errors } = await runGate({
  api, repo, mode, login, rulesets, config: readJson(join(root, ".github/merge-gate.json")),
});
if (errors.length > 0) process.exitCode = 1;
