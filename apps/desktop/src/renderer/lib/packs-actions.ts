import type { PackErrorCode, PackId } from "@room/schemas";
import { ControlFailure, type RoomClient } from "./client";
import type { AppState } from "./state";
import type { Store } from "./store";

/** 包导入的原因码，给人看的话（#209）。不给原始异常 */
export const PACK_ERROR_TEXT: Record<PackErrorCode, string> = {
  PACK_NOT_FOUND: "选的位置里没有找到这个包。",
  PACK_INCOMPLETE: "包不完整，或者选的不是这个包。",
  PACK_VERSION_MISMATCH: "包的版本和程序要的不一致，请换对应版本的包。",
  // main 把认不出原因的失败也归到这个码，包括装好的旧文件被占用（#319），所以两种可能都说
  PACK_ARCHIVE_INVALID: "导入没成功。如果是在换已经装好的包，可能是旧文件正被占用，请重启应用后再导一次；还不行就是压缩包打不开或内容不对，请重新下载。",
  PACK_BUSY: "已经有一个包在导入，请等它完成。",
  PACK_NO_SPACE: "磁盘空间不够，请清理后再导入。",
  PACK_UNKNOWN: "认不出这是哪个包（里面没有 pack.json，或不是这里登记过的包）。什么都没有改。",
};

/**
 * 页面顶上那一行错误要不要显示（C-49 / B-14）：下面某个包那一行已经在显示同一句失败原因时不再重复。
 * 认不出是哪个包（PACK_UNKNOWN）之类落不到某一行的，才在顶上说。
 */
export function showTopPackError(
  lastError: PackErrorCode | null,
  packs: readonly { progress?: { phase: string; error?: PackErrorCode | null } | null }[] | null,
): boolean {
  if (lastError === null) return false;
  return !(packs ?? []).some((p) => p.progress?.phase === "failed" && p.progress.error === lastError);
}

/** 包导入（#209，契约 #214）。失败写进 notice，不向上抛；导入失败的原因码返回给界面显示 */
export function createPacksActions(store: Store<AppState>, client: RoomClient, fail: (err: unknown) => void) {
  return {
    /** 读成功返回 true。后端还不认识 packs.list（validation_failed）返回 false 且不弹错，界面显示「不支持」；别的错照常报 */
    async load(): Promise<boolean> {
      try {
        const packs = await client.query({ type: "packs.list" });
        store.set((s) => ({ ...s, packs }));
        return true;
      } catch (err) {
        if (!(err instanceof ControlFailure && err.code === "validation_failed")) fail(err);
        return false;
      }
    },
    /**
     * id = null：让程序按 pack.json 自己认包。
     * 返回失败原因码；成功或用户取消返回 null。状态变化走 packs.updated 事件
     */
    async import(id: PackId | null, mode: "zip" | "folder"): Promise<PackErrorCode | null> {
      try {
        const r = await client.command({ type: "packs.import", id, mode });
        store.set((s) => ({ ...s, packs: r.packs }));
        return r.error;
      } catch (err) {
        fail(err);
        return null;
      }
    },
  };
}
