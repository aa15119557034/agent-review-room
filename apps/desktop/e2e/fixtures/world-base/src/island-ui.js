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

let mapped = false;
function showMenu(menu) {
  for (const toggle of toggles) {
    const target = document.getElementById(toggle.getAttribute('aria-controls'));
    toggle.setAttribute('aria-expanded', String(target === menu));
    target.hidden = target !== menu;
  }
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
  if (event.code === 'KeyH' || event.code === 'Escape' || /^[1-6]$/.test(event.key)) {
    showMenu(null);
    world.focus();
  }
});
