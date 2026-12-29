import { OPTIONS, PRESETS, SHADOWS, clean, presetOf, plantReach, readQuality, storeQuality } from './quality-options.js';
import { LEVELS } from './upscale.js';
import { fxUniforms } from './fx-lab.js';
import { showPage } from './island-ui.js';

// 画质设置面板（设置 → 画质，只在 ?lab=1 时有）。只接已有的开关；选择记在浏览器里。

const storage = () => { try { return localStorage; } catch { return null; } };
export const startingQuality = () => readQuality(location.search, storage());

export function installQuality({ worldBase, look, sun, renderer, frameCap }) {
  const start = startingQuality(), loaded = start.values.clouds;
  let values = start.values;
  const { lab, pace } = worldBase;
  let shadow = SHADOWS.normal, reflect = 'normal';

  const apply = {
    clarity: (v) => { if (look.upscale && !look.upscale.fixed) pace?.limit(LEVELS.indexOf(v), values.auto); },
    auto: () => apply.clarity(values.clarity),
    sharp: (v) => { if (look.upscale && !new URLSearchParams(location.search).has('sharp')) look.upscale.sharp = v; },
    cap: (v) => { frameCap.cap = v; },
    shadow: (v) => {
      const next = SHADOWS[v], resize = next.size !== shadow.size;
      shadow = next;
      if (!resize) return;
      lab.spread?.drop();
      sun.shadow.mapSize.set(next.size, next.size);
      sun.shadow.normalBias = (sun.shadow.camera.right - sun.shadow.camera.left) / next.size; // one texel, see main.js
      sun.shadow.map?.dispose(); sun.shadow.map = null;
      renderer.shadowMap.needsUpdate = true;
    },
    contact: (v) => { if (!new URLSearchParams(location.search).has('fx')) fxUniforms.uFxGtao.value = v ? 1 : 0; },
    beams: (v) => { if (lab.beams) lab.beams.on = v; },
    reflect: (v) => { const again = reflect === 'low' && v !== 'low'; reflect = v; if (again) lab.shots.start(); },
    plants: (v) => { plantReach.value = v; },
    clouds: () => {},
  };

  const section = document.createElement('div'), rows = new Map();
  section.id = 'quality';
  section.setAttribute('role', 'tabpanel');
  section.setAttribute('aria-labelledby', 'tab-quality');
  const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
  const select = (choices, label) => {
    const s = el('select', { ariaLabel: label });
    choices.forEach(([, text], i) => s.append(el('option', { value: String(i), textContent: text })));
    return s;
  };
  const names = Object.keys(PRESETS), preset = select([...names.map((n) => [n, PRESETS[n].label]), [null, '自定义']], '画质档位');
  preset.lastChild.disabled = true;
  const list = el('div', { className: 'options' }, el('label', { className: 'first' }, '画质档位', preset));
  for (const option of OPTIONS) {
    const s = select(option.choices, option.label), hint = [option.hint, option.saves && `调低主要省${option.saves}`].filter(Boolean).join('；');
    s.addEventListener('change', () => change({ ...values, [option.id]: option.choices[Number(s.value)][0] }));
    list.append(el('label', {}, el('span', {}, option.label, el('small', { textContent: hint })), s));
    rows.set(option.id, s);
  }
  preset.addEventListener('change', () => change({ ...PRESETS[names[Number(preset.value)]].values }));
  const load = el('p', { id: 'quality-load', role: 'status', textContent: '正在读取帧数…' });
  const again = el('button', { textContent: '重新载入，让云的设置生效', hidden: true });
  again.addEventListener('click', () => location.reload());
  section.append(load, list, again);
  const tab = el('button', { id: 'tab-quality', textContent: '画质' });
  tab.setAttribute('role', 'tab'); tab.setAttribute('aria-controls', 'quality');
  document.querySelector('#settings .tabs').prepend(tab);
  document.querySelector('#settings .pages').prepend(section);
  showPage(tab);

  function show() {
    const name = presetOf(values);
    preset.value = String(name ? names.indexOf(name) : names.length);
    for (const { id, choices } of OPTIONS) rows.get(id).value = String(choices.findIndex(([v]) => v === values[id]));
    again.hidden = values.clouds === loaded || !start.keep;
  }
  function change(next) {
    const was = values;
    values = clean(next);
    for (const { id } of OPTIONS) if (values[id] !== was[id]) apply[id](values[id]);
    if (start.keep) storeQuality(values, storage());
    show();
  }
  for (const { id } of OPTIONS) apply[id](values[id]);
  show();
  // What the frames are waiting for, so that one knows which way to turn. Only while the menu is open.
  const menu = document.querySelector('#settings'), middle = (ring) => { const a = [...ring].filter((v) => v > 0).sort((x, y) => x - y); return a[a.length >> 1] ?? 0; };
  const timer = setInterval(() => {
    if (menu.hidden || !worldBase.ready || !pace) return;
    const fps = worldBase.frameStats?.fps ?? 0, cpu = middle(pace.cpu), gpu = middle(pace.history);
    // The script's time includes waiting for the graphics process, so it only tells for sure when it is short.
    const hint = Math.max(cpu, gpu) < 12 ? '还有余量，可以调高。' : gpu > 13 ? '显卡接近满载：可以调低清晰度、接触阴影、光束。' : '画面准备偏慢（含等待）：可以调低阴影、反射、植被远近，其他程序占用高时也会这样。';
    load.textContent = `${fps.toFixed(0)} 帧 · 准备画面 ${cpu.toFixed(1)} 毫秒 · 显卡 ${gpu ? `${gpu.toFixed(1)} 毫秒` : '读不到'}。${hint}`;
  }, 1000);
  return {
    get values() { return { ...values }; }, set: (part) => change({ ...values, ...part }),
    preset: (name) => change({ ...PRESETS[name].values }),
    get shadowEvery() { return shadow.every; },
    /** Reflections follow a slow change of the weather. */
    get follow() { return reflect !== 'low'; },
    dispose() { clearInterval(timer); section.remove(); tab.remove(); showPage(document.querySelector('#tab-view')); },
  };
}
