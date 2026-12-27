import { getImageRef, listImageRefs, type SqliteDatabase, type WriteQueue } from "@room/db";
import type { AgentProfile, AppearanceSettings, CommandRequest, ImagePurpose, ImageRef } from "@room/schemas";
import { ChatError } from "./chat";
import type { MediaService } from "./media";
import type { MediaStore } from "./media-store";
import type { SettingsStore } from "./settings";

/**
 * 头像和聊天背景（D-30a，契约 C-32）。
 *
 * - 选图：对话框在写队列外面开；落库和「记下刚选过」放进队列
 * - 引用关系：agents.avatar_ref（数据库）+ appearance 的头像 / 背景（settings.json）
 * - 清理只碰 avatar / background 两种用途：正在用的不删；最近 24 小时内选过的不删；
 *   这次刚换下来、没人再用的立即删。删除走 MediaStore.deleteImage（别的引用共用的字节留着）
 * - 清理失败只记日志（不带路径），不让已经成功的命令变成失败
 *
 * 注意：Repository.upsertAgent 自己走同一个写队列，所以这里**不能**在 queue.run 里调它（会死锁）。
 */

const RECENT_MS = 24 * 60 * 60 * 1000;
const PURPOSES = ["avatar", "background"] as const;

export interface AppearanceServiceDeps {
  db: SqliteDatabase;
  queue: WriteQueue;
  store: MediaStore;
  settings: SettingsStore;
  media: MediaService;
  now: () => string;
}

export class AppearanceService {
  /**
   * 这次运行里选过、还没被用上的图 → 选的时间。
   * 需要它是因为同一张图重复选会复用旧引用，记录上的 createdAt 不是「刚选的」。
   */
  readonly #picked = new Map<string, number>();

  constructor(private readonly deps: AppearanceServiceDeps) {}

  /** image.pick（avatar / background）。用户取消返回 null */
  pick(purpose: "avatar" | "background"): Promise<{ ref: ImageRef } | null> {
    return this.deps.media.pickImage(purpose, (save) =>
      this.deps.queue.run(async () => {
        const ref = await save();
        this.#picked.set(ref, this.#nowMs());
        return ref;
      }),
    );
  }

  /** appearance.update：只改传进来的字段 */
  update(command: CommandRequest<"appearance.update">): Promise<AppearanceSettings> {
    return this.deps.queue.run(() => {
      const { userDisplayName, userAvatarRef, chatBackground } = command;
      if (userAvatarRef !== undefined && userAvatarRef !== null) this.#requireImage(userAvatarRef, "avatar");
      if (chatBackground?.kind === "image") this.#requireImage(chatBackground.ref, "background");

      const previous = this.deps.settings.getAppearance();
      const saved = this.deps.settings.setAppearance({
        userDisplayName: userDisplayName ?? previous.userDisplayName,
        userAvatarRef: userAvatarRef === undefined ? previous.userAvatarRef : userAvatarRef,
        chatBackground: chatBackground ?? previous.chatBackground,
      });

      const released: string[] = [];
      if (userAvatarRef !== undefined) {
        if (userAvatarRef !== null) this.#picked.delete(userAvatarRef);
        if (previous.userAvatarRef !== null && previous.userAvatarRef !== userAvatarRef) {
          released.push(previous.userAvatarRef);
        }
      }
      if (chatBackground !== undefined) {
        const next = chatBackground.kind === "image" ? chatBackground.ref : null;
        if (next !== null) this.#picked.delete(next);
        const old = previous.chatBackground.kind === "image" ? previous.chatBackground.ref : null;
        if (old !== null && old !== next) released.push(old);
      }
      this.#cleanup(released);
      return saved;
    });
  }

  /**
   * 带 avatarRef 的 agent.update。`apply` 是原来那条改参与者的路（自己走写队列），
   * 成功之后再排一次队做清理。
   */
  async updateAgentAvatar(
    command: CommandRequest<"agent.update">,
    apply: () => Promise<AgentProfile>,
  ): Promise<AgentProfile> {
    const next = command.avatarRef;
    if (next !== undefined && next !== null) this.#requireImage(next, "avatar");
    const before = this.deps.db.prepare("SELECT avatar_ref FROM agents WHERE id = ?").get(command.id) as
      | { avatar_ref: string | null }
      | undefined;

    const agent = await apply();

    if (next !== undefined && next !== null) this.#picked.delete(next);
    const old = before?.avatar_ref ?? null;
    await this.deps.queue.run(() => this.#cleanup(old !== null && old !== next ? [old] : []));
    return agent;
  }

  /** 启动时清一次（不带「刚换下来的」，只删超过 24 小时又没人用的） */
  sweep(): Promise<void> {
    return this.deps.queue.run(() => this.#cleanup([]));
  }

  #requireImage(ref: ImageRef, purpose: ImagePurpose): void {
    if (getImageRef(this.deps.db, ref)?.purpose !== purpose || this.deps.store.resolveImage(ref) === null) {
      const what = purpose === "avatar" ? "头像" : "背景";
      throw new ChatError("validation_failed", `这张图片不能当${what}（不存在或不是按${what}选的），请重新选一张`);
    }
  }

  #nowMs(): number {
    return Date.parse(this.deps.now());
  }

  /** 只能在写队列里调用。同步执行，查引用和删除之间不会插进别的写 */
  #cleanup(released: readonly string[]): void {
    try {
      const inUse = this.#inUse();
      const now = this.#nowMs();
      for (const purpose of PURPOSES) {
        for (const record of listImageRefs(this.deps.db, purpose)) {
          if (inUse.has(record.ref)) continue;
          const pickedAt = this.#picked.get(record.ref);
          const pickedRecently = pickedAt !== undefined && now - pickedAt < RECENT_MS;
          // 时间读不出来（NaN）按「最近」处理：宁可留着
          const createdLongAgo = now - Date.parse(record.createdAt) >= RECENT_MS;
          const releasedNow = released.includes(record.ref);
          if (pickedRecently || !(releasedNow || createdLongAgo)) continue;
          try {
            this.deps.store.deleteImage(record.ref);
            this.#picked.delete(record.ref);
          } catch (error) {
            warn(error);
          }
        }
      }
    } catch (error) {
      warn(error);
    }
  }

  #inUse(): Set<string> {
    const rows = this.deps.db.prepare("SELECT avatar_ref FROM agents WHERE avatar_ref IS NOT NULL").all() as {
      avatar_ref: string;
    }[];
    const refs = new Set(rows.map((row) => row.avatar_ref));
    const appearance = this.deps.settings.getAppearance();
    if (appearance.userAvatarRef !== null) refs.add(appearance.userAvatarRef);
    if (appearance.chatBackground.kind === "image") refs.add(appearance.chatBackground.ref);
    return refs;
  }
}

/** 错误原文里可能有路径，只记类型和错误码 */
function warn(error: unknown): void {
  const name = error instanceof Error ? error.name : typeof error;
  const code = (error as { code?: unknown } | null)?.code;
  console.warn(`[appearance] 清理没人用的图片失败，下次再试：${name}${typeof code === "string" ? " " + code : ""}`);
}
