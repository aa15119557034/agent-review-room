import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { getImageRef, listImageRefs, openDatabase, WriteQueue } from "@room/db";
import { DEFAULT_APPEARANCE, type AgentProfile, type AppearanceSettings, type ControlResult } from "@room/schemas";
import sharp from "sharp";
import { AppearanceService } from "../src/main/appearance";
import { DiscussionService } from "../src/main/discussion";
import { createDispatcher } from "../src/main/ipc";
import { MediaService } from "../src/main/media";
import { MediaStore } from "../src/main/media-store";
import { NotesService } from "../src/main/notes";
import { Repository } from "../src/main/repository";
import { SettingsStore, type SafeStorageLike } from "../src/main/settings";

const dirs: string[] = [];
const opened: { close(): void }[] = [];
after(() => {
  for (const db of opened) {
    try {
      db.close();
    } catch {
      // 测试里已经关过
    }
  }
  for (const dir of dirs) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      // Windows 句柄延迟
    }
  }
});

const safeStorage: SafeStorageLike = {
  isEncryptionAvailable: () => true,
  encryptString: (plain) => Buffer.from("enc:" + plain, "utf8"),
  decryptString: (enc) => enc.toString("utf8").slice(4),
};

const HOUR = 60 * 60 * 1000;
const T0 = Date.parse("2026-12-01T00:00:00.000Z");

/** 在同一个目录上再开一次 = 应用重启 */
function open(root: string, clock: { at: number }) {
  const db = openDatabase(join(root, "room.db"));
  opened.push(db);
  const queue = new WriteQueue();
  const repo = new Repository(db, queue);
  const images = join(root, "images");
  const store = new MediaStore(images, join(root, "files"), join(root, "audio"), db);
  const settings = new SettingsStore(join(root, "settings.json"), safeStorage);
  const now = () => new Date(clock.at).toISOString();
  /** 下一次「对话框」要返回的路径；null = 用户取消 */
  const picks: (string | null)[] = [];
  const dialog = { calls: 0 };
  const media = new MediaService({
    db,
    store,
    now,
    openFileDialog: async () => {
      dialog.calls += 1;
      return picks.shift() ?? null;
    },
  });
  const appearance = new AppearanceService({ db, queue, store, settings, media, now });
  const emit = () => undefined;
  const orchestrator = { start: async () => undefined, cancel: () => true, isRunning: () => false } as never;
  const discussion = new DiscussionService({
    db,
    queue,
    repo,
    settings,
    orchestrator,
    emit,
    notes: new NotesService({ db, queue, emit }),
  });
  const dispatcher = createDispatcher({
    repo,
    settings,
    orchestrator,
    discussion,
    media,
    appearance,
    nodes: {} as never,
    appVersion: "0.0.0-test",
    recoveredRuns: 0,
    emit,
  });
  return { root, db, queue, repo, images, store, settings, media, appearance, dispatcher, picks, dialog, clock };
}

function setup() {
  const root = mkdtempSync(join(tmpdir(), "room-appearance-"));
  dirs.push(root);
  return open(root, { at: T0 });
}

type Harness = ReturnType<typeof setup>;

const png = (width = 40, height = 30, red = 1) =>
  sharp({ create: { width, height, channels: 3, background: { r: red, g: 2, b: 3 } } })
    .png()
    .toBuffer();

let fileNumber = 0;
async function imageFile(h: Harness, width = 40, height = 30, red = 1): Promise<string> {
  const path = join(h.root, `pick-${++fileNumber}.png`);
  writeFileSync(path, await png(width, height, red));
  return path;
}

function ok<T>(result: ControlResult<unknown>): T {
  assert.equal(result.ok, true, result.ok ? "" : `${result.error}: ${result.message}`);
  return (result as { data: T }).data;
}

/** 断言失败，而且提示里没有本机路径 */
function failed(h: Harness, result: ControlResult<unknown>, code: string): string {
  assert.equal(result.ok, false);
  if (result.ok) return "";
  assert.equal(result.error, code, result.message);
  assert.ok(!result.message.includes(h.root), result.message);
  return result.message;
}

async function pick(h: Harness, purpose: "avatar" | "background", path?: string): Promise<string> {
  h.picks.push(path ?? (await imageFile(h)));
  return ok<{ ref: string }>(await h.dispatcher.handleCommand({ type: "image.pick", purpose })).ref;
}

const update = (h: Harness, patch: Record<string, unknown>) =>
  h.dispatcher.handleCommand({ type: "appearance.update", ...patch });

const agentUpdate = (h: Harness, patch: Record<string, unknown>, id = "claude") =>
  h.dispatcher.handleCommand({ type: "agent.update", id, ...patch });

async function withAgent(h: Harness, id = "claude"): Promise<void> {
  ok(await agentUpdate(h, { displayName: id, color: "#a0522d" }, id));
}

const getAppearance = async (h: Harness) => ok<AppearanceSettings>(await h.dispatcher.handleQuery({ type: "appearance.get" }));

const fileOf = (h: Harness, ref: string) => join(h.images, getImageRef(h.db, ref)!.sha256);
const exists = (h: Harness, ref: string) => getImageRef(h.db, ref) !== null;

async function captureWarnings(run: () => Promise<void>): Promise<string[]> {
  const original = console.warn;
  const lines: string[] = [];
  console.warn = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
  try {
    await run();
  } finally {
    console.warn = original;
  }
  return lines;
}

describe("image.pick for avatar / background (D-30a)", () => {
  it("cancelling the dialog returns null and stores nothing", async () => {
    const h = setup();
    h.picks.push(null);
    assert.equal(ok(await h.dispatcher.handleCommand({ type: "image.pick", purpose: "avatar" })), null);
    assert.equal(h.dialog.calls, 1);
    assert.equal(listImageRefs(h.db).length, 0);
  });

  it("ignores a path sent by the renderer; only the dialog decides which file is read", async () => {
    const h = setup();
    const sneaky = await imageFile(h);
    h.picks.push(null);
    const result = await h.dispatcher.handleCommand({ type: "image.pick", purpose: "avatar", path: sneaky });
    assert.equal(ok(result), null);
    assert.equal(h.dialog.calls, 1);
    assert.equal(listImageRefs(h.db).length, 0);
  });

  it("rejects non-images, including an executable renamed to .png", async () => {
    const h = setup();
    const exe = join(h.root, "not-a-picture.png");
    writeFileSync(exe, Buffer.concat([Buffer.from("MZ"), Buffer.alloc(200, 7)]));
    const text = join(h.root, "notes.txt");
    writeFileSync(text, "hello");
    for (const path of [exe, text]) {
      for (const purpose of ["avatar", "background"]) {
        h.picks.push(path);
        failed(h, await h.dispatcher.handleCommand({ type: "image.pick", purpose }), "validation_failed");
      }
    }
    assert.equal(listImageRefs(h.db).length, 0);
    assert.deepEqual(readdirSync(h.images), []);
  });

  it("rejects a file over 20 MB by its size, and a vanished file without leaking the path", async () => {
    const h = setup();
    const big = await imageFile(h);
    truncateSync(big, 20 * 1024 * 1024 + 1);
    h.picks.push(big);
    const message = failed(h, await h.dispatcher.handleCommand({ type: "image.pick", purpose: "avatar" }), "validation_failed");
    assert.match(message, /20 MB/);
    h.picks.push(join(h.root, "gone.png"));
    failed(h, await h.dispatcher.handleCommand({ type: "image.pick", purpose: "avatar" }), "validation_failed");
  });

  it("turns unexpected failures into a fixed message without paths", async () => {
    const h = setup();
    const path = await imageFile(h);
    // 图片目录被一个同名文件顶掉：写字节时 fs 的原文会带完整路径
    rmSync(h.images, { recursive: true, force: true });
    writeFileSync(h.images, "x");
    h.picks.push(path);
    const message = failed(h, await h.dispatcher.handleCommand({ type: "image.pick", purpose: "avatar" }), "internal");
    assert.equal(message, "图片没有保存成功，请检查磁盘空间和权限后再试");
    assert.equal(listImageRefs(h.db).length, 0);
  });

  it("shrinks the long edge to 512 for avatars and 2048 for backgrounds, never enlarging", async () => {
    const h = setup();
    const large = await imageFile(h, 3000, 1500);
    const avatar = getImageRef(h.db, await pick(h, "avatar", large))!;
    assert.deepEqual([avatar.width, avatar.height], [512, 256]);
    const background = getImageRef(h.db, await pick(h, "background", large))!;
    assert.deepEqual([background.width, background.height], [2048, 1024]);
    const small = getImageRef(h.db, await pick(h, "avatar", await imageFile(h, 40, 30)))!;
    assert.deepEqual([small.width, small.height], [40, 30]);
  });

  it("writes the bytes back when the record exists but the file is gone", async () => {
    const h = setup();
    const path = await imageFile(h);
    const ref = await pick(h, "avatar", path);
    const file = fileOf(h, ref);
    const original = readFileSync(file);
    rmSync(file);
    assert.equal(await pick(h, "avatar", path), ref);
    assert.deepEqual(readFileSync(file), original);
  });
});

describe("agent.update avatarRef (D-30a)", () => {
  it("is really stored, survives a restart, and null removes it", async () => {
    const h = setup();
    await withAgent(h);
    const ref = await pick(h, "avatar");
    assert.equal(ok<AgentProfile>(await agentUpdate(h, { avatarRef: ref })).avatarRef, ref);
    h.db.close();

    const again = open(h.root, h.clock);
    assert.equal(again.repo.getAgent("claude").avatarRef, ref);
    assert.notEqual(again.store.resolveImage(ref), null);
    // 别的字段的修改不动头像
    assert.equal(ok<AgentProfile>(await agentUpdate(again, { roleNote: "x" })).avatarRef, ref);
    assert.equal(ok<AgentProfile>(await agentUpdate(again, { avatarRef: null })).avatarRef, null);
    assert.equal(exists(again, ref), false, "换下来的图立即删");
  });

  it("can set the avatar while creating a participant", async () => {
    const h = setup();
    const ref = await pick(h, "avatar");
    const agent = ok<AgentProfile>(await agentUpdate(h, { displayName: "新", color: "#000000", avatarRef: ref }));
    assert.equal(agent.avatarRef, ref);
  });

  it("rejects a missing ref, the wrong purpose and a lost file, changing nothing", async () => {
    const h = setup();
    await withAgent(h);
    const background = await pick(h, "background");
    const lost = await pick(h, "avatar", await imageFile(h, 40, 30, 9));
    rmSync(fileOf(h, lost));
    for (const avatarRef of ["img_01JAAAAAAAAAAAAAAAAAAAAAAA", background, lost]) {
      failed(h, await agentUpdate(h, { avatarRef, roleNote: "不该写进去" }), "validation_failed");
    }
    const agent = h.repo.getAgent("claude");
    assert.equal(agent.avatarRef, null);
    assert.equal(agent.roleNote, "");
    // 仓库层自己也拦（写事务里校验）
    await assert.rejects(h.repo.upsertAgent({ id: "claude", avatarRef: background as never }), /不能当头像/);
  });

  it("reads a dirty avatar_ref as null", async () => {
    const h = setup();
    await withAgent(h);
    h.db.prepare("UPDATE agents SET avatar_ref = ? WHERE id = 'claude'").run("C:\\pictures\\me.png");
    assert.equal(h.repo.getAgent("claude").avatarRef, null);
    assert.equal(ok<AgentProfile[]>(await h.dispatcher.handleQuery({ type: "agents.list" }))[0]!.avatarRef, null);
  });
});

describe("appearance.get / update (D-30a)", () => {
  it("changes only the given fields and survives a restart", async () => {
    const h = setup();
    assert.deepEqual(await getAppearance(h), DEFAULT_APPEARANCE);
    const avatar = await pick(h, "avatar");
    const background = await pick(h, "background");
    ok(await update(h, { userDisplayName: "  江浩  " }));
    ok(await update(h, { userAvatarRef: avatar }));
    const saved = ok<AppearanceSettings>(await update(h, { chatBackground: { kind: "image", ref: background } }));
    const expected = { userDisplayName: "江浩", userAvatarRef: avatar, chatBackground: { kind: "image", ref: background } };
    assert.deepEqual(saved, expected);
    h.db.close();
    assert.deepEqual(await getAppearance(open(h.root, h.clock)), expected);
  });

  it("rejects missing refs, wrong purposes and lost files, keeping the old settings", async () => {
    const h = setup();
    const avatar = await pick(h, "avatar");
    const background = await pick(h, "background", await imageFile(h, 40, 30, 9));
    const missing = "img_01JAAAAAAAAAAAAAAAAAAAAAAA";
    for (const patch of [
      { userAvatarRef: missing },
      { userAvatarRef: background },
      { chatBackground: { kind: "image", ref: missing } },
      { chatBackground: { kind: "image", ref: avatar } },
    ]) {
      failed(h, await update(h, { userDisplayName: "不该写进去", ...patch }), "validation_failed");
    }
    rmSync(fileOf(h, avatar));
    failed(h, await update(h, { userAvatarRef: avatar }), "validation_failed");
    assert.deepEqual(await getAppearance(h), DEFAULT_APPEARANCE);
  });

  it("rolls back in memory when the settings file cannot be written, and deletes nothing", async () => {
    const h = setup();
    const first = await pick(h, "avatar");
    ok(await update(h, { userAvatarRef: first }));
    const second = await pick(h, "avatar", await imageFile(h, 40, 30, 9));
    mkdirSync(join(h.root, "settings.json.tmp"));
    const message = failed(h, await update(h, { userAvatarRef: second }), "internal");
    assert.match(message, /保存失败/);
    assert.equal((await getAppearance(h)).userAvatarRef, first);
    assert.ok(exists(h, first) && exists(h, second));
  });
});

describe("cleanup of avatar / background images (D-30a)", () => {
  it("keeps images in use however old they are", async () => {
    const h = setup();
    await withAgent(h);
    const agentAvatar = await pick(h, "avatar", await imageFile(h, 40, 30, 10));
    const userAvatar = await pick(h, "avatar", await imageFile(h, 40, 30, 11));
    const background = await pick(h, "background", await imageFile(h, 40, 30, 12));
    ok(await agentUpdate(h, { avatarRef: agentAvatar }));
    ok(await update(h, { userAvatarRef: userAvatar, chatBackground: { kind: "image", ref: background } }));
    h.clock.at += 72 * HOUR;
    await h.appearance.sweep();
    for (const ref of [agentAvatar, userAvatar, background]) assert.ok(exists(h, ref) && existsSync(fileOf(h, ref)));
  });

  it("keeps unused picks for 24 hours, then removes record and bytes", async () => {
    const h = setup();
    const ref = await pick(h, "avatar");
    const file = fileOf(h, ref);
    h.clock.at += 23 * HOUR;
    await h.appearance.sweep();
    assert.ok(exists(h, ref));
    h.db.close();
    const again = open(h.root, { at: T0 + 25 * HOUR });
    await again.appearance.sweep();
    assert.equal(exists(again, ref), false);
    assert.equal(existsSync(file), false);
  });

  it("keeps an old image that was picked again just now", async () => {
    const h = setup();
    const path = await imageFile(h);
    const ref = await pick(h, "avatar", path);
    h.clock.at += 72 * HOUR;
    assert.equal(await pick(h, "avatar", path), ref);
    ok(await update(h, { userDisplayName: "江浩" }));
    await h.appearance.sweep();
    assert.ok(exists(h, ref));
    ok(await update(h, { userAvatarRef: ref }));
    assert.equal((await getAppearance(h)).userAvatarRef, ref);
  });

  it("removes a replaced image at once, unless someone else still uses it", async () => {
    const h = setup();
    await withAgent(h);
    const shared = await pick(h, "avatar", await imageFile(h, 40, 30, 20));
    const background = await pick(h, "background", await imageFile(h, 40, 30, 21));
    ok(await agentUpdate(h, { avatarRef: shared }));
    ok(await update(h, { userAvatarRef: shared, chatBackground: { kind: "image", ref: background } }));
    const backgroundFile = fileOf(h, background);
    ok(await update(h, { userAvatarRef: null, chatBackground: { kind: "preset", id: "night" } }));
    assert.ok(exists(h, shared), "秘书还在用");
    assert.equal(exists(h, background), false);
    assert.equal(existsSync(backgroundFile), false);
    ok(await agentUpdate(h, { avatarRef: null }));
    assert.equal(exists(h, shared), false);
  });

  it("keeps bytes shared with another purpose and never touches other purposes", async () => {
    const h = setup();
    const bytes = await png();
    const chat = await h.store.addImage(bytes, "chat", new Date(T0).toISOString());
    const sticker = await h.store.addImage(await png(40, 30, 30), "sticker", new Date(T0).toISOString());
    const avatar = await pick(h, "avatar");
    assert.equal(getImageRef(h.db, avatar)!.sha256, chat.sha256, "这个用例需要两种用途共用字节");
    ok(await update(h, { userAvatarRef: avatar }));
    ok(await update(h, { userAvatarRef: null }));
    h.clock.at += 72 * HOUR;
    await h.appearance.sweep();
    assert.equal(exists(h, avatar), false);
    assert.ok(exists(h, chat.ref) && exists(h, sticker.ref));
    assert.ok(existsSync(fileOf(h, chat.ref)));
  });

  it("a failing cleanup is only logged, without paths, and the command still succeeds", async () => {
    const h = setup();
    await withAgent(h);
    const first = await pick(h, "avatar", await imageFile(h, 40, 30, 40));
    ok(await agentUpdate(h, { avatarRef: first }));
    ok(await update(h, { userAvatarRef: first }));
    h.store.deleteImage = () => {
      throw Object.assign(new Error(`EACCES: ${h.images}`), { code: "EACCES" });
    };
    const warnings = await captureWarnings(async () => {
      ok(await update(h, { userAvatarRef: null }));
      ok(await agentUpdate(h, { avatarRef: null }));
      await h.appearance.sweep();
    });
    assert.ok(warnings.length >= 1);
    for (const line of warnings) assert.ok(!line.includes(h.root), line);
    assert.equal(h.repo.getAgent("claude").avatarRef, null);
  });
});

describe("appearance in settings.json (D-30a)", () => {
  const NODE = { baseUrl: "http://127.0.0.1:7420", token: "t".repeat(40) };

  function settingsWith(appearance: unknown): SettingsStore {
    const root = mkdtempSync(join(tmpdir(), "room-appearance-settings-"));
    dirs.push(root);
    const file = join(root, "settings.json");
    new SettingsStore(file, safeStorage).upsertNode("user-pc", NODE);
    const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    writeFileSync(file, JSON.stringify({ ...raw, appearance }));
    return new SettingsStore(file, safeStorage);
  }

  it("resets only the broken fields and leaves nodes and tokens alone", () => {
    const store = settingsWith({
      userDisplayName: "江浩",
      userAvatarRef: "C:\\pictures\\me.png",
      chatBackground: { kind: "preset", id: "neon" },
    });
    assert.deepEqual(store.getAppearance(), { ...DEFAULT_APPEARANCE, userDisplayName: "江浩" });
    assert.deepEqual(store.getNode("user-pc"), NODE);

    const night = settingsWith({ userDisplayName: "   ", chatBackground: { kind: "preset", id: "night" } });
    assert.deepEqual(night.getAppearance(), { ...DEFAULT_APPEARANCE, chatBackground: { kind: "preset", id: "night" } });
  });

  it("survives a non-object appearance", () => {
    for (const bad of [null, "x", 7, []]) {
      const store = settingsWith(bad);
      assert.deepEqual(store.getAppearance(), DEFAULT_APPEARANCE);
      assert.deepEqual(store.getNode("user-pc"), NODE);
    }
  });

  it("other settings writes keep the appearance", () => {
    const store = settingsWith({ userDisplayName: "江浩" });
    store.upsertNode("user-pc", { baseUrl: "http://127.0.0.1:7421" });
    assert.equal(store.getAppearance().userDisplayName, "江浩");
  });
});
