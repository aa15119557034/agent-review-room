// 画质设置的选项、档位和记忆（只在 ?lab=1 时用）。界面和生效在 quality.js。
// 不引用 three，检查脚本 scripts/check-quality.cjs 可以直接跑。选项名称和 Godot 版保持一致。

const KEY = 'island-quality-v1';

/** saves: what a lower choice relieves. The street is held up by the processor, which other programs share. */
export const OPTIONS = Object.freeze([
  { id: 'clarity', label: '画面清晰度', saves: '显卡', choices: [[0.67, '67%'], [0.77, '77%'], [0.88, '88%'], [1, '100%']] },
  { id: 'auto', label: '自动降档', hint: '显卡忙时临时降低清晰度，空了再升回来；关掉就固定用上面的清晰度', choices: [[false, '关'], [true, '开']] },
  { id: 'sharp', label: '锐化', choices: [[0, '关'], [0.4, '弱'], [0.8, '标准'], [1, '强']] },
  { id: 'cap', label: '帧率上限', hint: '按屏幕刷新率取整数倍，间隔才均匀，所以实际帧数会略有出入', saves: '处理器和显卡', choices: [[30, '30'], [60, '60'], [0, '不限']] },
  { id: 'shadow', label: '阴影', saves: '处理器和显卡', choices: [['low', '低'], ['normal', '标准'], ['high', '高']] },
  { id: 'contact', label: '接触阴影', saves: '显卡', choices: [[false, '关'], [true, '开']] },
  { id: 'beams', label: '光束', saves: '显卡', choices: [[false, '关'], [true, '开']] },
  { id: 'reflect', label: '反射', hint: '省：只在换钟点时更新，天气慢慢变化时不重拍', saves: '处理器', choices: [['low', '省'], ['normal', '标准']] },
  { id: 'plants', label: '植被远近', hint: '多远以内的树用精细模型', saves: '处理器和显卡', choices: [[0.5, '近'], [1, '标准'], [1.5, '远']] },
  { id: 'clouds', label: '云', hint: '重新载入后生效', saves: '显卡', reload: true, choices: [[1024, '低'], [2048, '中'], [4096, '高']] },
]);

const normal = { clarity: 1, auto: true, sharp: 0.8, cap: 0, shadow: 'normal', contact: true, beams: true, reflect: 'normal', plants: 1, clouds: 4096 };
export const PRESETS = Object.freeze({
  smooth: { label: '流畅', values: { ...normal, clarity: 0.67, shadow: 'low', contact: false, beams: false, reflect: 'low', plants: 0.5, clouds: 1024 } },
  normal: { label: '推荐', values: normal },
  high: { label: '高', values: { ...normal, shadow: 'high', plants: 1.5 } },
  best: { label: '极致', values: { ...normal, auto: false, shadow: 'high', plants: 1.5 } },
});

/** Frames between two redraws of the sun's shadow map, and its size. */
export const SHADOWS = Object.freeze({ low: { size: 2048, every: 120 }, normal: { size: 4096, every: 60 }, high: { size: 4096, every: 30 } });

/** Known values only; anything else falls back to the recommended one. */
export function clean(values) {
  const out = { ...normal };
  for (const { id, choices } of OPTIONS) if (choices.some(([v]) => v === values?.[id])) out[id] = values[id];
  return out;
}
export const presetOf = (values) => Object.keys(PRESETS).find((name) => OPTIONS.every(({ id }) => PRESETS[name].values[id] === values[id])) ?? null;

/** `?quality=smooth` picks a preset for this visit. Measuring links (`?scale=`, `?pace=`) ignore what was stored, so that runs can be compared. */
export function readQuality(search, storage) {
  const query = new URLSearchParams(search), name = query.get('quality');
  if (Object.hasOwn(PRESETS, name ?? '')) return { values: { ...PRESETS[name].values }, keep: false };
  if (query.has('scale') || query.has('pace') || query.has('upscale')) return { values: { ...normal }, keep: false };
  try { return { values: clean(JSON.parse(storage?.getItem(KEY) ?? 'null')), keep: true }; } catch { return { values: { ...normal }, keep: true }; }
}
export function storeQuality(values, storage) {
  try { storage?.setItem(KEY, JSON.stringify(values)); return true; } catch { return false; }
}

/** Every how many-th refresh to draw: always the same number, so that the frames stay evenly spaced. */
export const everyNth = (refresh, cap) => (cap > 0 && refresh > 0 ? Math.max(1, Math.round(refresh / cap)) : 1);

/** Lets through every n-th refresh. The refresh rate is the median of the latest intervals, so single late frames do not count. */
export function createFrameCap() {
  const times = [];
  let last = 0, passed = 0, refresh = 60;
  return {
    cap: 0,
    get refresh() { return refresh; },
    /** True when this refresh should draw. */
    pass(now) {
      const step = now - last; last = now;
      if (step > 2 && step < 100) {
        times.push(step);
        if (times.length > 61) times.shift();
        if (times.length >= 15 && times.length % 2) refresh = 1000 / [...times].sort((a, b) => a - b)[times.length >> 1];
      }
      if (++passed < everyNth(refresh, this.cap)) return false;
      passed = 0; return true;
    },
  };
}

/** Read each frame by the tree LOD (vegetation-scatter.js). */
export const plantReach = { value: 1 };
