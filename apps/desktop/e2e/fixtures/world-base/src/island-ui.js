import { layPane, matchScene } from './glass.js';

const panel = document.querySelector('#panel');
const world = document.querySelector('#world');
const toggles = panel.querySelectorAll('.toggle');
const atlas = document.querySelector('#atlas');

// The map samples the same height field as the walkers, only on first open.
function drawMap() {
  const { island, views } = window.worldBase;
  const map = document.querySelector('#relief');
  const ctx = map.getContext('2d');
  const { width, height } = map;
  const scale = 10;
  const pixels = ctx.createImageData(width, height);
  const bands = [
    [-32, [76, 157, 190]], [-10, [105, 190, 211]], [-2, [144, 217, 223]],
    [0, [201, 244, 238]], [6, [255, 237, 191]], [35, [179, 208, 132]],
    [90, [123, 185, 132]], [160, [83, 154, 129]], [Infinity, [66, 126, 115]],
  ];
  for (let row = 0; row < height; row++) {
    const z = (row - height / 2) * scale;
    let previous = 0;
    for (let col = 0; col < width; col++) {
      const x = (col - width / 2) * scale;
      const y = island.heightAt(x, z);
      const shade = y > 6 ? Math.max(-28, Math.min(28, (y - previous) * 4)) : 0;
      previous = y;
      let band = 0;
      while (y > bands[band][0]) band++;
      const color = bands[band][1];
      const i = (row * width + col) * 4;
      for (let c = 0; c < 3; c++) pixels.data[i + c] = color[c] + shade;
      pixels.data[i + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  for (const pin of atlas.querySelectorAll('[data-pin]')) {
    const [x, , z] = views.find(view => view.name === pin.dataset.pin).position;
    pin.style.left = (50 + 100 * x / (width * scale)) + '%';
    pin.style.top = (50 + 100 * z / (height * scale)) + '%';
  }
}

const credits = panel.querySelector('.credits');
const sourceView = credits.querySelector('#source-view');
const sourceText = credits.querySelector('#source-text');
const sourceLabel = sourceView.querySelector('label');
let sourceButton, pendingSource;

function closeSource() {
  pendingSource?.abort();
  pendingSource = null;
  sourceView.hidden = true;
  sourceButton?.setAttribute('aria-expanded', 'false');
  sourceButton = null;
}

function returnToSource() {
  const button = sourceButton;
  closeSource();
  button.focus();
}

credits.querySelector('#source-close').addEventListener('click', returnToSource);
credits.addEventListener('toggle', () => {
  if (!credits.open) closeSource();
  else credits.scrollIntoView({ block: 'nearest' });
});
for (const button of credits.querySelectorAll('.sources button')) {
  button.setAttribute('aria-controls', 'source-view');
  button.setAttribute('aria-expanded', 'false');
  button.addEventListener('click', async () => {
    if (sourceButton === button) return returnToSource();
    closeSource();
    sourceButton = button;
    button.setAttribute('aria-expanded', 'true');
    const { address, file } = button.dataset;
    sourceView.hidden = false;
    sourceLabel.textContent = address ? '来源地址 · 可选中复制' : button.textContent + ' · 正在读取…';
    sourceText.rows = address ? 3 : 12;
    sourceText.value = address || '';
    sourceText.focus();
    sourceView.scrollIntoView({ block: 'nearest' });
    if (address) {
      sourceText.select();
      return;
    }
    const request = new AbortController();
    pendingSource = request;
    try {
      const response = await fetch(file, { signal: request.signal });
      if (!response.ok) throw Error('HTTP ' + response.status);
      const text = await response.text();
      if (request.signal.aborted) return;
      sourceText.value = text;
      sourceText.setSelectionRange(0, 0);
      sourceText.scrollTop = 0;
      sourceLabel.textContent = button.textContent;
    } catch (error) {
      if (!request.signal.aborted) sourceLabel.textContent = '读取失败，请重新打开 · ' + error.message;
    }
  });
}

// Settings: one page per tab. The quality page (quality.js) adds its own tab later, so look them up on use.
const tablist = panel.querySelector('[role=tablist]');
export function showPage(tab) {
  for (const other of tablist.children) {
    const on = other === tab;
    other.setAttribute('aria-selected', String(on));
    other.tabIndex = on ? 0 : -1;
    document.getElementById(other.getAttribute('aria-controls')).hidden = !on;
  }
  document.querySelector('#page-name').textContent = tab.textContent;
  document.querySelector('#settings .pages').scrollTop = 0;
}
tablist.addEventListener('click', event => { const tab = event.target.closest('[role=tab]'); if (tab) showPage(tab); });
tablist.addEventListener('keydown', event => {
  const tabs = [...tablist.children], i = tabs.indexOf(document.activeElement);
  const next = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: tabs.length - 1 }[event.key];
  if (i < 0 || next === undefined) return;
  event.preventDefault();
  const tab = tabs[(next + tabs.length) % tabs.length];
  showPage(tab); tab.focus();
});

// The glass under the buttons flows into the card that opens, and back. Its place follows the open card, or the buttons.
const bar = panel.querySelector('.bar');
const lay = () => { const menu = panel.querySelector('section:not([hidden])'); layPane(menu ?? bar, !!menu); };
const watch = new ResizeObserver(() => requestAnimationFrame(lay)); // not in the callback itself: it resizes an observed element
for (const element of [bar, ...panel.querySelectorAll('section')]) watch.observe(element);
addEventListener('resize', lay);
let scene;
function showing(menu) {
  clearInterval(scene);
  if (!menu) return;
  const look = () => matchScene(world, menu, panel);
  look(); scene = setInterval(look, 3000);
  menu.querySelector('.close').focus({ preventScroll: true });
}

let mapped = false;
function showMenu(menu) {
  if (credits.open) {
    closeSource();
    credits.open = false;
  }
  for (const toggle of toggles) {
    const target = document.getElementById(toggle.getAttribute('aria-controls'));
    toggle.setAttribute('aria-expanded', String(target === menu));
    target.hidden = target !== menu;
  }
  lay();
  showing(menu);
  if (menu === atlas && !mapped) {
    drawMap();
    mapped = true;
  }
}

for (const toggle of toggles) {
  const menu = document.getElementById(toggle.getAttribute('aria-controls'));
  toggle.addEventListener('click', () => showMenu(menu.hidden ? menu : null));
}
panel.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.matches('[data-pin]')) {
    atlas.querySelector('[data-view="' + button.dataset.pin + '"]').click();
  } else if (button.matches('[data-view],[data-walk],#walk,.close')) {
    showMenu(null);
    world.focus();
  }
});
world.addEventListener('pointerdown', () => showMenu(null));
panel.addEventListener('keydown', event => {
  if (event.code === 'Space') event.stopPropagation();
});
window.addEventListener('keydown', event => {
  if (event.code === 'Escape' && event.repeat) return;
  if (event.code === 'Escape' && credits.open) {
    if (sourceButton) return returnToSource();
    credits.open = false;
    credits.querySelector('summary').focus();
    return;
  }
  if (event.code === 'KeyH' || event.code === 'Escape' || /^[1-6]$/.test(event.key)) {
    showMenu(null);
    world.focus();
  }
});
