import React, { useState, type CSSProperties } from "react";
import type { ImageRef } from "@room/schemas";
import { shownImage } from "../lib/appearance";
import { agentColor, agentName } from "../lib/discussion";
import { imageSrc } from "../lib/media";
import { useAppState } from "./hooks";

/**
 * 头像（D-30b）：有图显示图，没图或图加载失败显示名字的第一个字。
 * 首字一直在 DOM 里撑着大小（有图时被图盖住、文字透明），各处原来的尺寸样式不用改。
 * 只用于装饰（旁边总有名字），所以整体 aria-hidden。
 */
export function Avatar({ name, image = null, className = "avatar", style }: { name: string; image?: ImageRef | null; className?: string; style?: CSSProperties }) {
  // 记下是哪张图加载失败：换了一张（ref 变了）就重新试
  const [failed, setFailed] = useState<ImageRef | null>(null);
  const ref = shownImage(image, failed);
  return (
    <span className={className} aria-hidden="true" style={style} data-image={ref ? true : undefined}>
      {[...name][0]}
      {ref && <img src={imageSrc(ref)} alt="" draggable={false} onError={() => setFailed(ref)} />}
    </span>
  );
}

/** 一位秘书的头像：名字、代表色、图都从参与者资料里取 */
export function AgentAvatar({ id, className }: { id: string; className?: string }) {
  const name = useAppState((s) => agentName(s.disc, id));
  const color = useAppState((s) => agentColor(s.disc, id));
  const image = useAppState((s) => s.disc.agents.find((a) => a.id === id)?.avatarRef ?? null);
  return <Avatar name={name} image={image} className={className} style={{ "--agent": color } as CSSProperties} />;
}

/** 你的头像。没有图时显示 fallback；不给 fallback 就用你名字的第一个字 */
export function UserAvatar({ fallback, className = "avatar avatar-me" }: { fallback?: string; className?: string }) {
  const name = useAppState((s) => s.appearance?.userDisplayName ?? "我");
  const image = useAppState((s) => s.appearance?.userAvatarRef ?? null);
  return <Avatar name={fallback ?? name} image={image} className={className} />;
}
