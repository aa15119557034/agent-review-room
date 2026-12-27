import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_APPEARANCE, type AgentProfile, type AppearanceSettings, type ImageRef, type RoomBridge } from "@room/schemas";
import { createMockBridge } from "../mock/mock-backend";
import { createActions } from "../lib/actions";
import { createClient } from "../lib/client";
import { backgroundChoice, paneBackground, shownImage } from "../lib/appearance";
import { setMediaResolver } from "../lib/media";
import { initialState } from "../lib/state";
import { createStore } from "../lib/store";
import { Avatar } from "../ui/Avatar";

/** D-30b：换头像、名字、聊天背景——actions 走 mock，外加头像组件和几个纯函数 */

const imgRef = (c: string) => `img_${c.repeat(26)}` as ImageRef;

type Reply = { ok: true; data: unknown } | { ok: false; error: string; message: string };

/** intercept 返回结果就用它顶掉这次命令（用来模拟「选图时点了取消」「保存失败」「选错用途」） */
async function setup(intercept: (req: any) => Reply | undefined = () => undefined) {
  const mock = createMockBridge({ tickMs: 1, seed: true });
  const sent: any[] = [];
  const bridge: RoomBridge = {
    ...mock,
    command: (async (req: any) => {
      sent.push(req);
      return intercept(req) ?? mock.command(req);
    }) as never,
  };
  const store = createStore(initialState);
  const actions = createActions(store, createClient(bridge));
  await actions.appearance.load();
  await actions.loadAgents();
  return {
    mock,
    store,
    actions,
    sent,
    look: () => store.get().appearance as AppearanceSettings,
    agent: (id: string) => store.get().disc.agents.find((a) => a.id === id) as AgentProfile,
    sentTypes: () => sent.map((r) => r.type as string),
  };
}

const failWith = (message: string): Reply => ({ ok: false, error: "validation_failed", message });

describe("你的头像和名字", () => {
  it("换头像：按头像用途选图，保存后界面拿到新引用；去掉回到 null", async () => {
    const t = await setup();
    assert.equal(t.look().userAvatarRef, null);
    await t.actions.appearance.changeUserAvatar();
    assert.deepEqual(t.sent[0], { type: "image.pick", purpose: "avatar" });
    const ref = t.look().userAvatarRef;
    assert.ok(ref?.startsWith("img_"));
    assert.ok(t.mock.mediaUrl(ref!)?.startsWith("data:image/"), "mock 里这张图看得到");
    await t.actions.appearance.removeUserAvatar();
    assert.equal(t.look().userAvatarRef, null);
    assert.equal(t.store.get().notice, null);
  });

  it("选图时点了取消：不发保存，什么都不变", async () => {
    const t = await setup((req) => (req.type === "image.pick" ? { ok: true, data: null } : undefined));
    const before = t.look();
    await t.actions.appearance.changeUserAvatar();
    await t.actions.appearance.chooseBackgroundImage();
    await t.actions.appearance.changeAgentAvatar("claude");
    assert.deepEqual(t.sentTypes(), ["image.pick", "image.pick", "image.pick"]);
    assert.deepEqual(t.look(), before);
    assert.equal(t.agent("claude").avatarRef, null);
    assert.equal(t.store.get().notice, null);
  });

  it("改名：去掉首尾空格后保存", async () => {
    const t = await setup();
    assert.equal(t.look().userDisplayName, "江浩");
    assert.equal(await t.actions.appearance.rename("  阿浩 "), true);
    assert.equal(t.look().userDisplayName, "阿浩");
    assert.equal(await t.actions.appearance.rename("   "), false, "空名字被契约拒绝");
    assert.equal(t.look().userDisplayName, "阿浩");
    assert.ok(t.store.get().notice);
  });
});

describe("聊天背景", () => {
  it("默认 → 纸张 → 夜色 → 我的图片 → 默认", async () => {
    const t = await setup();
    assert.equal(backgroundChoice(t.look().chatBackground), "plain");
    for (const id of ["paper", "night"] as const) {
      await t.actions.appearance.setPresetBackground(id);
      assert.deepEqual(t.look().chatBackground, { kind: "preset", id });
      assert.equal(backgroundChoice(t.look().chatBackground), id);
    }
    await t.actions.appearance.chooseBackgroundImage();
    assert.deepEqual(t.sent.at(-2), { type: "image.pick", purpose: "background" });
    assert.equal(backgroundChoice(t.look().chatBackground), "image");
    await t.actions.appearance.setPresetBackground("plain");
    assert.deepEqual(t.look().chatBackground, { kind: "preset", id: "plain" });
  });

  it("paneBackground：默认底什么都不加", () => {
    assert.equal(paneBackground(null), null);
    assert.equal(paneBackground(DEFAULT_APPEARANCE), null);
    assert.deepEqual(paneBackground({ ...DEFAULT_APPEARANCE, chatBackground: { kind: "preset", id: "night" } }), { kind: "night" });
    assert.deepEqual(paneBackground({ ...DEFAULT_APPEARANCE, chatBackground: { kind: "image", ref: imgRef("A") } }), { kind: "image", ref: imgRef("A") });
  });
});

describe("秘书头像", () => {
  it("换和去掉走 agent.update，列表里的资料跟着变", async () => {
    const t = await setup();
    await t.actions.appearance.changeAgentAvatar("claude");
    const ref = t.agent("claude").avatarRef;
    assert.ok(ref);
    assert.equal(t.agent("codex").avatarRef, null);
    assert.deepEqual(t.sent.at(-1), { type: "agent.update", id: "claude", avatarRef: ref });
    await t.actions.appearance.removeAgentAvatar("claude");
    assert.equal(t.agent("claude").avatarRef, null);
  });
});

describe("用途不对和保存失败", () => {
  it("mock 和 main 一样：背景图不能当头像、头像不能当背景、不认识的引用不行", async () => {
    const t = await setup();
    const client = createClient(t.mock);
    const bg = (await client.command({ type: "image.pick", purpose: "background" }))!.ref;
    const face = (await client.command({ type: "image.pick", purpose: "avatar" }))!.ref;
    await assert.rejects(client.command({ type: "appearance.update", userAvatarRef: bg }), /不能当头像/);
    await assert.rejects(client.command({ type: "agent.update", id: "claude", avatarRef: bg }), /不能当头像/);
    await assert.rejects(client.command({ type: "agent.update", id: "claude", avatarRef: imgRef("Z") }), /不能当头像/);
    await assert.rejects(client.command({ type: "appearance.update", chatBackground: { kind: "image", ref: face } }), /不能当背景/);
    await assert.rejects(client.command({ type: "image.pick", purpose: "chat" as never }), /还没上线/);
    // 一个字段不合格，整条不生效
    await assert.rejects(client.command({ type: "appearance.update", userDisplayName: "别改", userAvatarRef: bg }));
    assert.deepEqual(await client.query({ type: "appearance.get" }), { ...DEFAULT_APPEARANCE, userDisplayName: "江浩" });
  });

  it("保存失败：保留旧值，原因写进 notice", async () => {
    let broken = false;
    const t = await setup((req) => (broken && (req.type === "appearance.update" || req.type === "agent.update") ? failWith("外观设置保存失败") : undefined));
    await t.actions.appearance.changeUserAvatar();
    await t.actions.appearance.setPresetBackground("paper");
    await t.actions.appearance.changeAgentAvatar("claude");
    const before = t.look();
    const face = t.agent("claude").avatarRef;
    broken = true;
    for (const run of [
      () => t.actions.appearance.changeUserAvatar(),
      () => t.actions.appearance.removeUserAvatar(),
      () => t.actions.appearance.rename("新名字"),
      () => t.actions.appearance.setPresetBackground("night"),
      () => t.actions.appearance.chooseBackgroundImage(),
      () => t.actions.appearance.changeAgentAvatar("claude"),
      () => t.actions.appearance.removeAgentAvatar("claude"),
    ]) {
      t.actions.dismissNotice();
      await run();
      assert.match(t.store.get().notice?.message ?? "", /外观设置保存失败/);
      assert.deepEqual(t.look(), before);
      assert.equal(t.agent("claude").avatarRef, face);
    }
  });

  it("选图本身失败（图太大之类）：报错，不发保存", async () => {
    const t = await setup((req) => (req.type === "image.pick" ? failWith("图片太大") : undefined));
    await t.actions.appearance.changeUserAvatar();
    assert.deepEqual(t.sentTypes(), ["image.pick"]);
    assert.match(t.store.get().notice?.message ?? "", /图片太大/);
  });

  it("reset 把外观和头像还原", async () => {
    const t = await setup();
    await t.actions.appearance.changeUserAvatar();
    await t.actions.appearance.changeAgentAvatar("claude");
    await t.actions.appearance.rename("别人");
    await t.actions.appearance.setPresetBackground("night");
    const old = t.look().userAvatarRef!;
    (t.mock as unknown as { reset(): void }).reset();
    await t.actions.appearance.load();
    await t.actions.loadAgents();
    assert.deepEqual(t.look(), { ...DEFAULT_APPEARANCE, userDisplayName: "江浩" });
    assert.equal(t.agent("claude").avatarRef, null);
    await assert.rejects(createClient(t.mock).command({ type: "appearance.update", userAvatarRef: old }), /不能当头像/);
  });
});

describe("头像组件", () => {
  const html = (image: ImageRef | null) => renderToStaticMarkup(createElement(Avatar, { name: "C酱", image }));

  it("没图显示首字；有图用 room-image:// 显示", () => {
    setMediaResolver(null);
    assert.doesNotMatch(html(null), /<img|data-image/);
    assert.match(html(null), />C<\/span>$/);
    assert.match(html(imgRef("A")), new RegExp(`<img src="room-image://${imgRef("A")}" alt=""`));
    assert.match(html(imgRef("A")), /data-image="true"/);
  });

  it("加载失败退回首字；换了引用就重新试", () => {
    assert.equal(shownImage(imgRef("A"), null), imgRef("A"));
    assert.equal(shownImage(imgRef("A"), imgRef("A")), null);
    assert.equal(shownImage(imgRef("B"), imgRef("A")), imgRef("B"));
    assert.equal(shownImage(null, imgRef("A")), null);
  });
});
