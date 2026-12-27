import type { CommandRequest, ImagePurpose } from "@room/schemas";
import type { RoomClient } from "./client";
import type { AgentPatch } from "./discussion-actions";
import type { AppState } from "./state";
import type { Store } from "./store";

/**
 * 换头像、名字、聊天背景（D-30b，契约 C-32）。规则同别处：失败写进 notice，不向上抛；
 * 只有后端保存成功才改界面，所以失败时旧的还在。选图时点了取消就什么都不做。
 */
export function createAppearanceActions(
  store: Store<AppState>,
  client: RoomClient,
  fail: (err: unknown) => void,
  updateAgent: (patch: AgentPatch) => Promise<boolean>,
) {
  type Patch = Omit<CommandRequest<"appearance.update">, "type">;

  async function update(patch: Patch): Promise<boolean> {
    try {
      const appearance = await client.command({ type: "appearance.update", ...patch });
      store.set((s) => ({ ...s, appearance }));
      return true;
    } catch (err) {
      fail(err);
      return false;
    }
  }

  /** 弹系统选图框。取消或失败返回 null */
  async function pick(purpose: Extract<ImagePurpose, "avatar" | "background">) {
    try {
      return (await client.command({ type: "image.pick", purpose }))?.ref ?? null;
    } catch (err) {
      fail(err);
      return null;
    }
  }

  return {
    async load() {
      try {
        const appearance = await client.query({ type: "appearance.get" });
        store.set((s) => ({ ...s, appearance }));
      } catch (err) {
        fail(err);
      }
    },

    async changeUserAvatar() {
      const ref = await pick("avatar");
      if (ref) await update({ userAvatarRef: ref });
    },
    removeUserAvatar: () => update({ userAvatarRef: null }),

    rename: (name: string) => update({ userDisplayName: name.trim() }),

    setPresetBackground: (id: "plain" | "paper" | "night") => update({ chatBackground: { kind: "preset", id } }),
    async chooseBackgroundImage() {
      const ref = await pick("background");
      if (ref) await update({ chatBackground: { kind: "image", ref } });
    },

    async changeAgentAvatar(agent: string) {
      const ref = await pick("avatar");
      if (ref) await updateAgent({ id: agent, avatarRef: ref });
    },
    removeAgentAvatar: (agent: string) => updateAgent({ id: agent, avatarRef: null }),
  };
}
