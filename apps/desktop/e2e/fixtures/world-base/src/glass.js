// 液态玻璃：界面的材质、弹性和分段选择。做法和数值见 README「界面版式」。
// 毛玻璃和折射由浏览器做（backdrop-filter + SVG 位移图），不进三维画面的绘制；只有打开着的那一块在用。

const NS = 'http://www.w3.org/2000/svg', KEY = 'island-glass-v1';
const root = document.documentElement;
// How clear the glass is, and whether it is on at all. `?glass=off` for measuring.
const clear = document.querySelector('#glass-clear'), on = document.querySelector('#glass-on');
const svg = document.createElementNS(NS, 'svg');
svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
svg.style.position = 'absolute';
document.body.append(svg);

/** A damped spring as a CSS linear() curve. bounce 0 = no overshoot. */
export function spring(bounce) {
  const damping = 1 - bounce, w = 2 * Math.PI * 1.25, out = [];
  const fast = w * Math.sqrt(Math.max(1e-6, 1 - damping * damping));
  for (let i = 0; i <= 40; i++) {
    const t = i / 40, e = Math.exp(-damping * w * t);
    out.push(i === 40 ? 1 : +(1 - e * (Math.cos(fast * t) + (damping * w / fast) * Math.sin(fast * t))).toFixed(4));
  }
  return `linear(${out.join()})`;
}
root.style.setProperty('--spring', spring(0.3));
root.style.setProperty('--spring-soft', spring(0.16));

// How far the rim bends the picture behind it. Near the edge a convex pane shows what lies further inside,
// squeezed; the middle stays flat. Drawn at half size: it is smooth, and a card must not wait for it. Red and green carry the shift in x and y, 128 = none.
function bend(w, h, radius, rim) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d'), image = ctx.createImageData(w, h), r = Math.min(radius, w / 2, h / 2);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const px = x + 0.5 - w / 2, py = y + 0.5 - h / 2;
    const qx = Math.abs(px) - w / 2 + r, qy = Math.abs(py) - h / 2 + r;
    let nx = 0, ny = 0, inside;
    if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy); nx = qx / l; ny = qy / l; inside = r - l; }
    else if (qx > qy) { nx = 1; inside = r - qx; } else { ny = 1; inside = r - qy; }
    const t = Math.min(1, Math.max(0, inside) / rim), slope = 1 - t;
    const m = slope * slope * (1.6 - 0.6 * slope) * 127;
    image.data[i] = 128 - Math.sign(px) * nx * m;
    image.data[i + 1] = 128 - Math.sign(py) * ny * m;
    image.data[i + 2] = 128; image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

const node = (name, attributes, parent) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, v);
  parent.append(e);
  return e;
};

/** The one pane of glass. It lies under the buttons, and flows into the place of a card when that opens.
 *  It changes size, not scale: on a scaled element Chromium mirrors the picture behind the glass. */
const pane = document.querySelector('#pane'), filter = node('filter', {
  id: 'bend', x: 0, y: 0, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB',
}, svg);
const map = node('feImage', { x: 0, y: 0, result: 'map', preserveAspectRatio: 'none' }, filter);
const soft = node('feGaussianBlur', { in: 'SourceGraphic', result: 'soft' }, filter);
const lens = node('feDisplacementMap', { in: 'soft', in2: 'map', xChannelSelector: 'R', yChannelSelector: 'G', result: 'lens' }, filter);
// The frosted middle. A blur thins out towards the border, so there the clear bent rim shows through.
const frost = node('feGaussianBlur', { in: 'SourceGraphic' }, filter);
node('feComposite', { in2: 'lens', operator: 'over' }, filter);
let under = null, card = false;
const maps = new Map();

/** Lays the pane under an element. rim = width of the curved edge, depth = how far it bends, both in px. */
export function layPane(element, isCard) {
  const { offsetLeft: x, offsetTop: y, offsetWidth: w, offsetHeight: h } = element;
  if (!w || !h) return;
  const at = `${x},${y},${w},${h}`;
  if (under === element && pane.dataset.at === at) return;
  pane.classList.toggle('moving', under !== element && under !== null); // follow a resized window at once
  under = element; card = isCard; pane.dataset.at = at;
  pane.classList.toggle('card', card);
  const radius = Math.min(parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0, h / 2), key = `${w},${h},${radius}`;
  Object.assign(pane.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`, borderRadius: `${radius}px` });
  if (!maps.has(key)) { if (maps.size > 8) maps.clear(); maps.set(key, bend(w >> 1, h >> 1, radius / 2, card ? 15 : 12)); }
  map.setAttribute('href', maps.get(key));
  lens.setAttribute('scale', card ? 92 : 52);
  settle();
}
new ResizeObserver(() => {
  for (const e of [filter, map]) { e.setAttribute('width', pane.offsetWidth); e.setAttribute('height', pane.offsetHeight); }
}).observe(pane);

/** Light or dark glass, by how bright the picture behind the element is. Reads the canvas back, so only while a card is open. */
export function matchScene(canvas, element, panel) {
  const small = document.createElement('canvas');
  small.width = small.height = 8;
  const ctx = small.getContext('2d', { willReadFrequently: true });
  let tries = 0;
  // Right after the scene's own frame callback, while the picture is still in the drawing buffer.
  const look = () => {
    if (element.hidden) return;
    const k = canvas.width / (canvas.clientWidth || 1);
    ctx.clearRect(0, 0, 8, 8);
    ctx.drawImage(canvas, element.offsetLeft * k, element.offsetTop * k, element.offsetWidth * k, element.offsetHeight * k, 0, 0, 8, 8);
    const { data } = ctx.getImageData(0, 0, 8, 8);
    let light = 0, seen = 0;
    for (let i = 0; i < data.length; i += 4) { light += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]; seen += data[i + 3]; }
    if (seen < 1000) { if (tries++ < 20) requestAnimationFrame(look); return; } // this refresh was not drawn (frame cap)
    light /= 64;
    // A gap between the two limits, so that it does not flicker at dusk.
    if (light < 86) panel.dataset.glass = 'dark'; else if (light > 104 || !panel.dataset.glass) panel.dataset.glass = 'light';
  };
  requestAnimationFrame(look);
}

/** A row of choices with one sliding thumb. Click, drag or arrow keys. */
export function segmented(choices, label, change) {
  const box = document.createElement('span');
  box.className = 'segments slide';
  box.setAttribute('role', 'radiogroup');
  box.setAttribute('aria-label', label);
  const buttons = choices.map(([value, text]) => {
    const b = document.createElement('button');
    b.textContent = text; b.setAttribute('role', 'radio');
    b.addEventListener('click', () => pick(value));
    box.append(b);
    return b;
  });
  let now;
  const show = (value) => {
    now = value;
    const at = choices.findIndex(([v]) => v === value);
    buttons.forEach((b, i) => { b.setAttribute('aria-checked', String(i === at)); b.tabIndex = i === Math.max(0, at) ? 0 : -1; });
  };
  const pick = (value) => { if (value !== now) { show(value); change(value); } };
  box.addEventListener('pointermove', (event) => {
    if (!box.matches(':active') || !(event.buttons & 1)) return;
    const i = buttons.findIndex((b) => event.clientX < b.getBoundingClientRect().right);
    show(choices[i < 0 ? choices.length - 1 : i][0]); // the thumb follows; it counts on release
    box.dragged = true;
  });
  const release = () => { if (box.dragged) { box.dragged = false; change(now); } };
  box.addEventListener('pointerdown', (event) => box.setPointerCapture(event.pointerId));
  box.addEventListener('pointerup', (event) => {
    if (box.dragged) return release();
    const i = buttons.findIndex((b) => event.clientX < b.getBoundingClientRect().right);
    pick(choices[i < 0 ? choices.length - 1 : i][0]); buttons[Math.max(0, i)].focus({ preventScroll: true });
  });
  box.addEventListener('pointercancel', release);
  box.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const i = (buttons.indexOf(document.activeElement) + step + buttons.length) % buttons.length;
    pick(choices[i][0]); buttons[i].focus();
  });
  show(null);
  return { element: box, get value() { return now; }, set value(v) { show(v); } };
}

// The light under the finger.
document.addEventListener('pointerdown', (event) => {
  const button = event.target.closest?.('button');
  if (!button) return;
  const r = button.getBoundingClientRect();
  button.style.setProperty('--x', `${event.clientX - r.left}px`);
  button.style.setProperty('--y', `${event.clientY - r.top}px`);
});

/** The filled part of a slider. Call after setting a value from a script. */
export const fill = (input) => input.style.setProperty('--v', (input.value - input.min) / ((input.max || 100) - input.min));
document.addEventListener('input', (event) => { if (event.target.type === 'range') fill(event.target); });
document.querySelectorAll('input[type=range]').forEach(fill);

let stored = {};
try { stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* first visit, or no storage */ }
if (Number.isFinite(stored.clear)) clear.value = stored.clear;
on.checked = stored.on !== false && new URLSearchParams(location.search).get('glass') !== 'off';
function settle() {
  fill(clear);
  root.style.setProperty('--clear', clear.value / 100);
  // The buttons lie on clear glass, the cards on frosted glass.
  // A card's rim stays sharp, which saves a blur of its whole area.
  soft.setAttribute('stdDeviation', card ? 0 : 5 - 4 * clear.value / 100);
  frost.setAttribute('stdDeviation', card ? 20 - 12 * clear.value / 100 : 0);
  frost.setAttribute('in', card ? 'SourceGraphic' : 'lens');
  root.classList.toggle('no-glass', !on.checked);
}
for (const input of [clear, on]) {
  input.addEventListener('input', () => {
    settle();
    try { localStorage.setItem(KEY, JSON.stringify({ clear: clear.valueAsNumber, on: on.checked })); } catch { /* not kept */ }
  });
}
settle();
