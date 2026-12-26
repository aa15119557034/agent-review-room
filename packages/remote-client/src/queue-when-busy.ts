import type { AgentAdapter, AgentInput, RunOptions } from "@room/core";
import type { AgentEvent, RunId } from "@room/schemas";
import { NODE_BUSY_MESSAGE } from "./http-remote-adapter";

/**
 * 节点忙时的排队（ADR-001 §5：由调度方稍后重新派发，远端 Adapter 本身不排队）。
 *
 * 节点的 429 发生在建 Run 之前，所以用同一个 runId 再发一次不会产生重复的 Run。
 * 整段排队对外仍是一次 run()：恰好一个终止事件，取消随时生效。
 * 排队的时间不占这次回答的总时长（节点接下请求之后才开始算）。
 * 不保证先到先得：谁先碰上空位谁跑。
 */
export interface BusyQueueOptions {
  /** 最多排多久；默认等于这次 Run 的 totalTimeoutMs */
  maxWaitMs?: number;
  /** 第一次重试前等多久，之后每次翻倍；默认 1s */
  firstDelayMs?: number;
  /** 两次重试之间最长等多久；默认 10s */
  maxDelayMs?: number;
}

const isNodeBusy = (event: AgentEvent) =>
  event.type === "error" && event.reason === "remote_rejected" && event.message === NODE_BUSY_MESSAGE;

export function queueWhenBusy(inner: AgentAdapter, options: BusyQueueOptions = {}): AgentAdapter {
  async function* run(sessionId: string, runId: RunId, input: AgentInput, opts: RunOptions): AsyncIterable<AgentEvent> {
    const maxWaitMs = options.maxWaitMs ?? opts.totalTimeoutMs;
    const deadline = Date.now() + maxWaitMs;
    let delay = options.firstDelayMs ?? 1_000;
    for (;;) {
      // 节点忙只会是这一次的第一个、也是唯一一个事件：先扣下，决定要不要再试
      let busy: AgentEvent | null = null;
      for await (const event of inner.run(sessionId, runId, input, opts)) {
        if (event.seq === 0 && isNodeBusy(event)) busy = event;
        else yield event;
      }
      if (busy === null) return;

      const left = deadline - Date.now();
      if (left > 0 && !opts.signal.aborted) await sleepOrAbort(Math.min(delay, left), opts.signal);
      if (opts.signal.aborted) {
        const { eventId, seq } = busy;
        yield { type: "cancelled", reason: "排队等节点时已取消", eventId, runId, seq, ts: new Date().toISOString() };
        return;
      }
      if (left <= 0) {
        yield { ...busy, ts: new Date().toISOString() };
        return;
      }
      delay = Math.min(delay * 2, options.maxDelayMs ?? 10_000);
    }
  }

  return {
    id: inner.id,
    kind: inner.kind,
    initialize: () => inner.initialize(),
    startSession: (config) => inner.startSession(config),
    closeSession: (sessionId) => inner.closeSession(sessionId),
    run,
  };
}

function sleepOrAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}
