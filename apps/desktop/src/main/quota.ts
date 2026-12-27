import { RemoteProfileQuota, quotaState, type QuotaState } from "@room/schemas";

/**
 * D-32 / C-36：从节点读一个 profile 的额度（`GET /v1/profiles/:profileId/quota`，S-21 的端点）。
 *
 * - 读不到（超时 / 网络错 / 非 200 / 形状不对）一律 null：**未知不等于用完**，调用方按未知处理
 * - 结果短时间缓存（默认 30 秒），免得确认页 / 控制台刷新一次就打一次节点
 * - Run 撞上用尽后要丢掉缓存（forget）：那份是 Run 之前读的
 */
export interface QuotaTarget {
  baseUrl: string;
  token: string;
  /** 讨论用的 profileId */
  profileId: string;
}

export interface ProfileQuotaRead {
  /** 同一个节点同一个 profile 的缓存键 */
  key: string;
  quota: RemoteProfileQuota | null;
  state: QuotaState;
}

export interface QuotaServiceOptions {
  fetch?: typeof fetch;
  now?: () => number;
  /** 缓存多久（毫秒），默认 30 秒 */
  ttlMs?: number;
  /** 单次请求超时，默认 2 秒（和节点那边一致） */
  timeoutMs?: number;
}

export const quotaKeyOf = (target: Pick<QuotaTarget, "baseUrl" | "profileId">): string =>
  target.baseUrl.replace(/\/+$/, "") + "|" + target.profileId;

export class QuotaService {
  readonly #cache = new Map<string, { at: number; read: ProfileQuotaRead }>();
  readonly #fetch: typeof fetch;
  readonly #now: () => number;
  readonly #ttlMs: number;
  readonly #timeoutMs: number;

  constructor(options: QuotaServiceOptions = {}) {
    this.#fetch = options.fetch ?? fetch;
    this.#now = options.now ?? (() => Date.now());
    this.#ttlMs = options.ttlMs ?? 30_000;
    this.#timeoutMs = options.timeoutMs ?? 2_000;
  }

  /** 丢掉这个 profile 的缓存，下一次 read 重新问节点 */
  forget(key: string): void {
    this.#cache.delete(key);
  }

  async read(target: QuotaTarget, options: { force?: boolean } = {}): Promise<ProfileQuotaRead> {
    const key = quotaKeyOf(target);
    const cached = this.#cache.get(key);
    if (options.force !== true && cached !== undefined && this.#now() - cached.at < this.#ttlMs) {
      return cached.read;
    }
    const quota = await this.#fetchQuota(target);
    const read: ProfileQuotaRead = { key, quota, state: quota === null ? "unknown" : quotaState(quota) };
    this.#cache.set(key, { at: this.#now(), read });
    return read;
  }

  async #fetchQuota(target: QuotaTarget): Promise<RemoteProfileQuota | null> {
    const url = target.baseUrl.replace(/\/+$/, "") + "/v1/profiles/" + encodeURIComponent(target.profileId) + "/quota";
    try {
      const res = await this.#fetch(url, {
        headers: { authorization: "Bearer " + target.token, accept: "application/json" },
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
      if (!res.ok) {
        console.warn("[quota] read failed: HTTP " + String(res.status) + " (" + target.profileId + ")");
        return null;
      }
      const parsed = RemoteProfileQuota.safeParse(await res.json());
      if (!parsed.success) {
        console.warn("[quota] read failed: 返回的形状对不上 (" + target.profileId + ")");
        return null;
      }
      return parsed.data;
    } catch (error) {
      // 超时 / 断网都是「未知」，不是「用完」；Key 和 Token 不进日志
      console.warn("[quota] read failed: " + (error instanceof Error ? error.message : String(error)));
      return null;
    }
  }

  /** 测试用：清掉缓存 */
  reset(): void {
    this.#cache.clear();
  }
}
