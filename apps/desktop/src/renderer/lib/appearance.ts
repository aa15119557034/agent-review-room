import type { AppearanceSettings, ChatBackground, ImageRef } from "@room/schemas";

/** 外观（D-30b）界面用的纯函数 */

/** 这张头像现在要不要显示图：没有图、或者正是刚加载失败的那张，就退回首字 */
export const shownImage = (image: ImageRef | null, failed: ImageRef | null): ImageRef | null => (image === failed ? null : image);

export type BackgroundChoice = "plain" | "paper" | "night" | "image";

export const BACKGROUND_CHOICES: readonly { id: BackgroundChoice; label: string }[] = [
  { id: "plain", label: "默认" },
  { id: "paper", label: "纸张" },
  { id: "night", label: "夜色" },
  { id: "image", label: "我的图片" },
];

export const backgroundChoice = (bg: ChatBackground | undefined): BackgroundChoice =>
  bg === undefined ? "plain" : bg.kind === "preset" ? bg.id : "image";

/** 聊天区要不要换背景：默认底什么都不加（和没有这个功能时一模一样） */
export function paneBackground(appearance: AppearanceSettings | null): { kind: "paper" | "night" } | { kind: "image"; ref: ImageRef } | null {
  const bg = appearance?.chatBackground;
  if (!bg) return null;
  if (bg.kind === "image") return { kind: "image", ref: bg.ref };
  return bg.id === "plain" ? null : { kind: bg.id };
}
