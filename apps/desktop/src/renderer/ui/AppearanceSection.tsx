import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { BACKGROUND_CHOICES, backgroundChoice, type BackgroundChoice } from "../lib/appearance";
import { imageSrc } from "../lib/media";
import { UserAvatar } from "./Avatar";
import { useActions, useAppState } from "./hooks";

/**
 * 设置 › 外观（D-30b）：你的头像、名字、聊天背景。秘书的头像在「秘书」页各自的资料里换。
 * 点了就保存；处理中（含系统选图框开着时）按钮变灰，免得连点。
 */
export function AppearanceSection() {
  const appearance = useAppState((s) => s.appearance);
  const actions = useActions();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // 启动时没读到的话，进这一页再读一次
    if (appearance === null) void actions.appearance.load();
  }, [appearance, actions]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    await action();
    setBusy(false);
  };

  const bg = appearance?.chatBackground;
  const chosen = backgroundChoice(bg);
  const choose = (id: BackgroundChoice) => {
    if (id === chosen) return;
    void run(() => (id === "image" ? actions.appearance.chooseBackgroundImage() : actions.appearance.setPresetBackground(id)));
  };

  return (
    <section className="settings-form look" aria-labelledby="look-title">
      <h2 className="settings-section" id="look-title">外观</h2>
      {appearance === null ? (
        <p className="side-note">正在读取…</p>
      ) : (
        <>
          <h3 className="sheet-label">你</h3>
          <div className="sheet-group profile-rows">
            <div className="profile-row look-avatar-row">
              <span>头像</span>
              <UserAvatar />
              {appearance.userAvatarRef && (
                <button type="button" className="button-link" disabled={busy} onClick={() => void run(actions.appearance.removeUserAvatar)}>
                  去掉
                </button>
              )}
              <button type="button" className="button-pill" disabled={busy} onClick={() => void run(actions.appearance.changeUserAvatar)}>
                更换
              </button>
            </div>
            <NameRow key={appearance.userDisplayName} current={appearance.userDisplayName} busy={busy} save={(name) => run(() => actions.appearance.rename(name))} />
          </div>

          <h3 className="sheet-label" id="look-bg">聊天背景</h3>
          <div className="sheet-group look-backgrounds">
            <div className="look-choices" role="radiogroup" aria-labelledby="look-bg">
              {BACKGROUND_CHOICES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={c.id === chosen}
                  className="look-choice"
                  disabled={busy}
                  onClick={() => choose(c.id)}
                >
                  <span
                    className="look-swatch"
                    data-bg={c.id}
                    aria-hidden="true"
                    style={c.id === "image" && bg?.kind === "image" ? ({ "--chat-bg": `url("${imageSrc(bg.ref)}")` } as CSSProperties) : undefined}
                  >
                    {c.id === "image" && bg?.kind !== "image" ? "＋" : null}
                  </span>
                  {c.label}
                </button>
              ))}
            </div>
            {chosen === "image" && (
              <button type="button" className="button-link look-replace" disabled={busy} onClick={() => void run(actions.appearance.chooseBackgroundImage)}>
                换一张图片
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** 你在聊天里的名字。保存失败时输入框留着你打的字，存着的还是原来的名字 */
function NameRow({ current, busy, save }: { current: string; busy: boolean; save: (name: string) => Promise<void> }) {
  const [name, setName] = useState(current);
  const changed = name.trim() !== "" && name.trim() !== current;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (changed && !busy) void save(name);
  };
  return (
    <form className="profile-row look-name-row" onSubmit={submit}>
      <label htmlFor="look-name">名字</label>
      <input id="look-name" className="settings-input" value={name} maxLength={40} autoComplete="off" onChange={(e) => setName(e.target.value)} />
      <button type="submit" className="button-pill" disabled={!changed || busy}>
        保存
      </button>
    </form>
  );
}
