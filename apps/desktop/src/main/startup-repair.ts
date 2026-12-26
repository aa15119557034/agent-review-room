import { repairInterruptedRuns, type SqliteDatabase, type WriteQueue } from "@room/db";
import { repairInterruptedTurns } from "./discussion-repair";

/**
 * 启动修复（V0.4 §32 第 3 步）：收拾上次崩溃 / 强退留下的半截数据。
 *
 * 这类动作可以失败，但不该挡住应用启动：一行脏数据、库正忙、磁盘满都可能让它抛错，
 * 而用户只是想打开应用。所以每一项单独兜错、记日志，一项失败不影响后面的项；
 * 没修完的数据还在库里，下次启动会再试。打开数据库和迁移不在这里，失败照旧弹启动失败框。
 */

const IDENTIFIER = /^[A-Za-z0-9_]{1,64}$/;
const STACK_FRAME = /^\s+at .+:\d+:\d+\)?$/;

/**
 * 错误怎么进日志：只记类型、错误码和调用位置，不记错误原文。
 * 日志文件是要请用户发给开发者的，而原文可能带用户内容
 * （比如 JSON.parse 的报错会把解析失败的那段正文抄进去）。
 * 例外是 SQLite 的错误：它的原文只说库、表、列出了什么问题。
 */
export function describeRepairError(error: unknown): string {
  if (!(error instanceof Error)) return `抛出的不是 Error（${typeof error}）`;
  const name = IDENTIFIER.test(error.name) ? error.name : "Error";
  const raw = (error as { code?: unknown }).code;
  const code = typeof raw === "string" && IDENTIFIER.test(raw) ? raw : null;
  let text = code === null ? name : `${name} ${code}`;
  if (code?.startsWith("SQLITE_")) text += `：${error.message}`;

  // 只取原文之后的部分，原文里长得像调用栈的行也不会混进来；对不上就不记调用位置
  const stack = error.stack ?? "";
  // 从类型名之后找起：原文恰好是类型名的一部分时，不能在头上就对上。name 可能被改成非字符串
  const from = typeof error.name === "string" ? error.name.length : 0;
  const at = error.message === "" ? 0 : stack.indexOf(error.message, from);
  if (at < 0) return text;
  const frames = stack
    .slice(at + error.message.length)
    .split("\n")
    .filter((line) => STACK_FRAME.test(line))
    .slice(0, 6);
  return frames.length === 0 ? text : `${text}\n${frames.join("\n")}`;
}

/** 返回 null = 没修成，已经记了日志 */
export async function repairOrWarn<T>(label: string, what: string, run: () => T | Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    console.warn(`[${label}] ${what}失败，先继续启动：${describeRepairError(error)}`);
    return null;
  }
}

export interface StartupRepairDeps {
  db: SqliteDatabase;
  queue: WriteQueue;
  voice: { repairInterrupted(): number };
  jobs: { repairInterrupted(): Promise<number> };
  chat: { repairInterrupted(): Promise<number>; repairPendingImmersive(): Promise<number> };
}

/** 在接受新请求（IPC）之前调用一次。返回值给界面显示「有 N 条被中断」 */
export async function runStartupRepairs({ db, queue, voice, jobs, chat }: StartupRepairDeps): Promise<{ recoveredRuns: number }> {
  const repairedVoice = (await repairOrWarn("voice", "启动时收尾没转完的录音", () => voice.repairInterrupted())) ?? 0;
  if (repairedVoice > 0) console.warn(`[voice] 收尾了 ${repairedVoice} 条上次没转完的录音（应用重启，转写中断）`);

  // 不留「生成中」（契约 media.ts）
  const repairedMedia = (await repairOrWarn("media", "启动时收尾没跑完的画图任务", () => jobs.repairInterrupted())) ?? 0;
  if (repairedMedia > 0) console.warn(`[media] 收尾了 ${repairedMedia} 个上次没跑完的画图任务`);

  // 讨论室的 Turn / 轮先收尾（它连 Run 一起结），剩下的 Run 再交给通用修复
  const repairedTurns =
    (await repairOrWarn("discussion", "启动时收尾没答完的发言", () => repairInterruptedTurns(db, queue))) ?? 0;
  if (repairedTurns > 0) console.warn(`[discussion] 收尾了 ${repairedTurns} 次上次没答完的发言（应用重启，回答中断）`);

  // 上次崩溃留下的 QUEUED / STARTING / RUNNING 统一标成 interrupted
  const runs = await repairOrWarn("run", "启动时收尾中断的运行", () => repairInterruptedRuns(db, queue));

  const repairedChat = (await repairOrWarn("chat", "启动时收尾没答完的回答", () => chat.repairInterrupted())) ?? 0;
  await repairOrWarn("chat", "启动时补上没派出去的自动语音 / 画图", () => chat.repairPendingImmersive());

  return { recoveredRuns: (runs?.repaired.length ?? 0) + repairedChat };
}
