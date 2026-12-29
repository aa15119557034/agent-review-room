import { TAU, flower, random } from './shop-kit.js';

// 实验区店面立牌、杂志封面上的画（全部用代码画，没有外部图片）。画布 512 × 860。

const wash = (g, w, h, top, bottom) => {
  const s = g.createLinearGradient(0, 0, 0, h);
  s.addColorStop(0, top); s.addColorStop(1, bottom);
  g.fillStyle = s; g.fillRect(0, 0, w, h);
};
const ellipse = (g, x, y, a, b, colour, turn = 0) => { g.fillStyle = colour; g.beginPath(); g.ellipse(x, y, a, b, turn, 0, TAU); g.fill(); };
const ribbon = (g, text, words, y, colour, ink = '#fff8f2') => {
  g.fillStyle = colour; g.beginPath(); g.roundRect(136, y - 28, 240, 56, 28); g.fill();
  text(g, words, 256, y + 2, 200, 36, ink, 'serif', 700);
};

export const tulipBoard = (text) => (g, w, h) => {
  wash(g, w, h, '#fffaf0', '#fde6e6');
  ribbon(g, text, '季節の花', 74, '#4e8a5a');
  text(g, 'チューリップ', w / 2, 164, w - 60, 78, '#3c4a3a');
  const stems = [[256, 330, 0], [170, 380, -0.16], [345, 372, 0.17], [112, 450, -0.3], [404, 446, 0.32]], tones = [['#f07f9a', '#f9b4c4'], ['#f6c343', '#fde08a'], ['#e5553f', '#f58d74'], ['#fbf3ea', '#ffffff'], ['#b78fd6', '#d8bdea']];
  g.lineCap = 'round';
  stems.forEach(([x, y]) => { g.strokeStyle = '#5f9a55'; g.lineWidth = 9; g.beginPath(); g.moveTo(x, y + 40); g.quadraticCurveTo(x * 0.6 + 102, 560, 256, 690); g.stroke(); });
  for (const [x, turn] of [[190, -0.5], [320, 0.5], [230, -0.2], [285, 0.24]]) ellipse(g, x, 560, 22, 110, '#76ad62', turn);
  stems.forEach(([x, y, turn], i) => {
    const [deep, pale] = tones[i];
    g.save(); g.translate(x, y); g.rotate(turn);
    ellipse(g, -22, 0, 30, 56, deep, -0.24); ellipse(g, 22, 0, 30, 56, deep, 0.24); ellipse(g, 0, 6, 30, 58, pale);
    g.restore();
  });
  g.fillStyle = '#f6d9b8'; g.beginPath(); g.moveTo(150, 560); g.lineTo(362, 560); g.lineTo(292, 730); g.lineTo(220, 730); g.fill();
  g.fillStyle = '#e9bd90'; g.beginPath(); g.moveTo(256, 560); g.lineTo(362, 560); g.lineTo(292, 730); g.fill();
  g.fillStyle = '#e2557d'; g.fillRect(205, 640, 102, 16); ellipse(g, 236, 648, 30, 14, '#e2557d', 0.4); ellipse(g, 278, 648, 30, 14, '#e2557d', -0.4);
  text(g, '一束 500円', w / 2, 794, w - 110, 68, '#c23c56');
};

export const latteBoard = (text) => (g, w, h) => {
  g.fillStyle = '#2f3a36'; g.fillRect(0, 0, w, h);
  const q = random(17);
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(255,255,255,${q() * 0.035})`; g.fillRect(q() * w, q() * h, 30 + q() * 90, 2 + q() * 5); }
  g.strokeStyle = '#e9d6ac'; g.lineWidth = 4; g.strokeRect(22, 22, w - 44, h - 44);
  text(g, 'モーニング', w / 2, 92, w - 100, 74, '#ffe08a', 'hand');
  text(g, '8:00 〜 11:00', w / 2, 158, w - 170, 40, '#f4efe4', 'hand', 400);
  ellipse(g, 256, 372, 186, 150, '#f4f0e6'); ellipse(g, 256, 366, 172, 138, '#d9d2c2'); // saucer
  g.strokeStyle = '#fffdf6'; g.lineWidth = 24; g.beginPath(); g.arc(400, 350, 36, -1.3, 1.5); g.stroke();
  ellipse(g, 256, 352, 136, 122, '#fffdf6'); ellipse(g, 256, 352, 120, 106, '#8a5230'); ellipse(g, 256, 356, 108, 94, '#c98a55');
  g.fillStyle = '#fff1dc'; // rosetta
  for (let i = 0; i < 4; i++) { const y = 298 + i * 27, a = 32 + i * 13; g.beginPath(); g.moveTo(256, y + 34); g.bezierCurveTo(256 - a * 1.5, y + 14, 256 - a, y - 22, 256, y + 6); g.bezierCurveTo(256 + a, y - 22, 256 + a * 1.5, y + 14, 256, y + 34); g.fill(); }
  flower(g, 118, 478, 34, '#f7b7c8'); flower(g, 404, 486, 26, '#f7b7c8');
  text(g, 'さくらラテ', w / 2, 562, w - 90, 84, '#ffc3d4', 'hand');
  text(g, '550円', w / 2, 640, w - 200, 54, '#ffffff', 'hand');
  g.setLineDash([10, 10]); g.strokeStyle = '#e9d6ac'; g.beginPath(); g.moveTo(80, 690); g.lineTo(w - 80, 690); g.stroke(); g.setLineDash([]);
  text(g, 'トースト付き 450円', w / 2, 748, w - 100, 44, '#f4efe4', 'hand', 400);
};

export const bookBoard = (text) => (g, w, h) => {
  wash(g, w, h, '#fbf6e6', '#e4eed6');
  ribbon(g, text, '店主のおすすめ', 74, '#2f5d46');
  text(g, '春に読む本', w / 2, 168, w - 60, 90, '#2f3a30');
  const pile = [['#c8553d', 300, 636], ['#e8b04a', 262, 584], ['#3f6f8f', 288, 532]];
  for (const [colour, wide, y] of pile) { g.fillStyle = colour; g.beginPath(); g.roundRect(256 - wide / 2, y, wide, 48, 8); g.fill(); g.fillStyle = '#fbf3df'; g.fillRect(256 - wide / 2 + 40, y + 10, 12, 28); g.fillRect(256 + wide / 2 - 60, y + 10, 12, 28); }
  g.fillStyle = '#fffdf4'; // open book
  g.beginPath(); g.moveTo(256, 500); g.quadraticCurveTo(180, 440, 76, 470); g.lineTo(76, 330); g.quadraticCurveTo(180, 300, 256, 360); g.fill();
  g.fillStyle = '#f4ecd6'; g.beginPath(); g.moveTo(256, 500); g.quadraticCurveTo(332, 440, 436, 470); g.lineTo(436, 330); g.quadraticCurveTo(332, 300, 256, 360); g.fill();
  g.strokeStyle = '#b9ab88'; g.lineWidth = 4;
  for (let i = 0; i < 5; i++) for (const e of [-1, 1]) { g.beginPath(); g.moveTo(256 + e * 24, 386 + i * 21); g.quadraticCurveTo(256 + e * 90, 344 + i * 21, 256 + e * 158, 354 + i * 21); g.stroke(); }
  for (const [x, y, r, c] of [[214, 270, 30, '#f5a9be'], [300, 244, 24, '#fbd3dd'], [340, 296, 20, '#f5a9be'], [150, 262, 20, '#fbd3dd']]) flower(g, x, y, r, c);
  text(g, '文庫 2冊で', w / 2, 734, w - 160, 46, '#2f5d46');
  text(g, '500円', w / 2, 796, w - 200, 74, '#c23c2f');
};

export const ramenBoard = (text) => (g, w, h) => {
  wash(g, w, h, '#fff4dc', '#fbdcae');
  g.fillStyle = '#b3261e'; g.fillRect(0, 0, w, 126);
  text(g, '醤油らーめん', w / 2, 68, w - 50, 78, '#fff4dc');
  ellipse(g, 256, 610, 180, 30, 'rgba(110,50,20,.25)');
  g.fillStyle = '#b3261e'; g.beginPath(); g.moveTo(46, 400); g.quadraticCurveTo(76, 590, 200, 606); g.lineTo(312, 606); g.quadraticCurveTo(436, 590, 466, 400); g.fill();
  g.strokeStyle = '#f6d58c'; g.lineWidth = 6; for (let i = 0; i < 7; i++) { const x = 100 + i * 46; g.strokeRect(x, 470, 30, 24); g.strokeRect(x + 9, 478, 12, 9); }
  ellipse(g, 256, 398, 212, 96, '#7c1712'); ellipse(g, 256, 398, 196, 84, '#a4551c'); ellipse(g, 250, 402, 186, 76, '#c97a2c');
  g.strokeStyle = '#f8d98a'; g.lineWidth = 9; g.lineCap = 'round';
  for (let i = 0; i < 11; i++) { g.beginPath(); g.moveTo(110 + i * 24, 424); g.bezierCurveTo(130 + i * 24, 386, 150 + i * 20, 470, 190 + i * 20, 414); g.stroke(); }
  g.fillStyle = '#26382c'; g.save(); g.translate(368, 328); g.rotate(0.12); g.fillRect(-44, -54, 88, 118); g.restore(); // nori
  for (const [x, y] of [[176, 372], [238, 352]]) { ellipse(g, x, y, 62, 40, '#a8623c', -0.2); ellipse(g, x, y, 50, 30, '#e0a07c', -0.2); ellipse(g, x + 6, y, 22, 11, '#f7d8c0', -0.2); }
  ellipse(g, 304, 400, 48, 34, '#fffaf0'); ellipse(g, 304, 400, 26, 20, '#f39a2e'); ellipse(g, 297, 394, 9, 6, '#ffd37d');
  ellipse(g, 214, 432, 32, 22, '#ffffff'); g.strokeStyle = '#ee6f98'; g.lineWidth = 5; g.beginPath(); for (let a = 0; a < 9; a += 0.3) g.lineTo(214 + Math.cos(a) * (3 + a * 1.9), 432 + Math.sin(a) * (2 + a * 1.2)); g.stroke();
  const q = random(3); for (let i = 0; i < 24; i++) ellipse(g, 330 + q() * 90, 398 + q() * 50, 7, 5, i % 2 ? '#7cb552' : '#b9dc7c');
  g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 9; for (const x of [190, 256, 322]) { g.beginPath(); g.moveTo(x, 270); g.bezierCurveTo(x - 26, 236, x + 26, 206, x, 162); g.stroke(); }
  text(g, '750円', w / 2, 690, w - 190, 104, '#b3261e');
  text(g, '大盛り無料 ・ 餃子 400円', w / 2, 788, w - 60, 42, '#5a2a18', 'serif', 700);
};

export const bicycleBoard = (text) => (g, w, h) => {
  wash(g, w, h, '#eef6fb', '#cfe4ef');
  g.fillStyle = '#24407a'; g.fillRect(0, 0, w, 126);
  text(g, '修理承ります', w / 2, 68, w - 50, 76, '#ffffff', 'sans');
  ellipse(g, 256, 520, 210, 20, 'rgba(30,50,80,.18)');
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const x of [146, 368]) {
    g.strokeStyle = '#2d3440'; g.lineWidth = 15; g.beginPath(); g.arc(x, 424, 86, 0, TAU); g.stroke();
    g.strokeStyle = '#aab6c2'; g.lineWidth = 3; for (let i = 0; i < 14; i++) { const a = i * TAU / 14; g.beginPath(); g.moveTo(x, 424); g.lineTo(x + Math.cos(a) * 78, 424 + Math.sin(a) * 78); g.stroke(); }
    ellipse(g, x, 424, 12, 12, '#5b6674');
  }
  const line = (colour, wide, ...p) => { g.strokeStyle = colour; g.lineWidth = wide; g.beginPath(); p.forEach(([x, y]) => g.lineTo(x, y)); g.stroke(); };
  line('#e2574c', 14, [146, 424], [206, 310], [330, 302], [238, 428], [146, 424]); line('#e2574c', 14, [238, 428], [198, 280]); line('#e2574c', 14, [368, 424], [324, 262]);
  line('#2d3440', 16, [168, 274], [226, 274]); line('#2d3440', 12, [324, 262], [296, 246], [352, 236]);
  g.fillStyle = '#d9b47c'; g.fillRect(344, 262, 76, 56); g.strokeStyle = '#a77d45'; g.lineWidth = 3; for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(344, 268 + i * 12); g.lineTo(420, 268 + i * 12); g.stroke(); }
  ellipse(g, 238, 428, 20, 20, '#5b6674');
  [['パンク修理', '1,000円'], ['タイヤ交換', '3,500円'], ['空気入れ', '無料']].forEach(([a, b], i) => {
    text(g, a, 158, 606 + i * 78, 230, 46, '#24407a', 'sans', 800); text(g, b, 382, 606 + i * 78, 190, 48, '#c8392f', 'sans', 900);
  });
};

export const sodaBoard = (text) => (g, w, h) => {
  wash(g, w, h, '#e4fbf6', '#ffdbe6');
  ribbon(g, text, '春の新商品', 74, '#00a08f');
  text(g, 'さくらソーダ', w / 2, 166, w - 60, 84, '#c8446c');
  const glass = () => { g.beginPath(); g.moveTo(150, 260); g.lineTo(362, 260); g.lineTo(330, 660); g.quadraticCurveTo(256, 684, 182, 660); g.closePath(); };
  g.save(); glass(); g.clip();
  const drink = g.createLinearGradient(0, 300, 0, 670); drink.addColorStop(0, '#ffeaf0'); drink.addColorStop(0.5, '#ff9dbb'); drink.addColorStop(1, '#ef5d8c');
  g.fillStyle = drink; g.fillRect(140, 310, 240, 370);
  const q = random(9); for (let i = 0; i < 46; i++) ellipse(g, 160 + q() * 190, 330 + q() * 320, 3 + q() * 8, 3 + q() * 8, 'rgba(255,255,255,.55)');
  g.fillStyle = 'rgba(255,255,255,.55)'; for (const [x, y, a] of [[210, 350, 0.3], [286, 372, -0.4], [236, 430, 0.8]]) { g.save(); g.translate(x, y); g.rotate(a); g.fillRect(-32, -32, 64, 64); g.restore(); }
  g.restore();
  g.strokeStyle = '#8fc9c4'; g.lineWidth = 8; glass(); g.stroke();
  ellipse(g, 256, 292, 78, 58, '#fffaf0'); ellipse(g, 240, 276, 44, 28, '#ffffff'); ellipse(g, 300, 236, 21, 21, '#d92f45');
  flower(g, 392, 590, 44, '#f8a9c0'); flower(g, 112, 560, 36, '#fbc6d4'); flower(g, 416, 330, 28, '#fbc6d4');
  text(g, '160円', w / 2, 766, w - 190, 96, '#c8446c');
};

const TITLES = [['週刊', '少年ソラ'], ['月刊', 'ねこびより'], ['週刊', 'はるかぜ'], ['月刊', '鉄道のたび'], ['月刊', 'おうちごはん'], ['月刊', 'ガーデン'], ['月刊', 'カメラ散歩'], ['週刊', 'まちかど'], ['月刊', '星と宇宙'], ['月刊', '海の図鑑'], ['週刊', 'テレビ桜'], ['月刊', '喫茶手帖']];
const TONES = [['#2f7fd0', '#bfe3fa'], ['#e58b2c', '#ffe7bd'], ['#e2638b', '#ffdfe8'], ['#3c8f6a', '#d2f0dc'], ['#c7472f', '#ffe3cf'], ['#5e9a3f', '#e9f6cf'], ['#46536a', '#d9e2ec'], ['#d8a21f', '#fff3c4'], ['#3b3f86', '#8f8bd6'], ['#1f86a6', '#bdeaf0'], ['#c44d9a', '#fbdcf1'], ['#7a5236', '#f0dcc2']];
/** Twelve magazine covers on one sheet, four across. */
export const covers = (text) => (g, W, H) => TITLES.forEach(([kind, title], i) => {
  const w = W / 4, h = H / 3, [deep, pale] = TONES[i], q = random(50 + i);
  g.save(); g.translate((i % 4) * w, Math.floor(i / 4) * h); g.beginPath(); g.rect(0, 0, w, h); g.clip();
  const s = g.createLinearGradient(0, 0, 0, h); s.addColorStop(0, pale); s.addColorStop(1, '#ffffff'); g.fillStyle = s; g.fillRect(0, 0, w, h);
  const x = w / 2, y = h * 0.6;
  if (i === 0 || i === 2 || i === 10) { // a face
    const hair = ['#39456e', '', '#6b3f34'][i] ?? '#a35a86';
    ellipse(g, x, y - 6, 72, 80, hair); g.fillStyle = hair; g.fillRect(x - 72, y, 144, i === 0 ? 40 : 96);
    g.fillStyle = deep; g.beginPath(); g.moveTo(x - 92, h); g.quadraticCurveTo(x - 80, y + 78, x, y + 74); g.quadraticCurveTo(x + 80, y + 78, x + 92, h); g.fill();
    g.fillStyle = '#f3c9ae'; g.fillRect(x - 16, y + 44, 32, 36); ellipse(g, x, y + 14, 53, 56, '#ffe3d1');
    g.fillStyle = hair; g.beginPath(); g.moveTo(x - 58, y + 6); g.quadraticCurveTo(x - 40, y - 58, x, y - 56); g.quadraticCurveTo(x + 46, y - 56, x + 58, y + 6); g.lineTo(x + 30, y - 14); g.lineTo(x + 8, y - 2); g.lineTo(x - 18, y - 16); g.lineTo(x - 36, y); g.fill();
    for (const e of [-1, 1]) { ellipse(g, x + e * 23, y + 20, 9, 13, '#33303f'); ellipse(g, x + e * 23 - 3, y + 14, 3.4, 4.4, '#fff'); ellipse(g, x + e * 34, y + 38, 9, 5, '#ffb7ae'); }
    g.strokeStyle = '#b8604f'; g.lineWidth = 3; g.beginPath(); g.arc(x, y + 40, 9, 0.3, 2.8); g.stroke();
  } else if (i === 1) { ellipse(g, x, y + 50, 82, 62, '#f0a74a'); ellipse(g, x, y - 12, 62, 54, '#f7b65c'); g.fillStyle = '#f7b65c'; for (const e of [-1, 1]) { g.beginPath(); g.moveTo(x + e * 58, y - 20); g.lineTo(x + e * 52, y - 86); g.lineTo(x + e * 14, y - 58); g.fill(); ellipse(g, x + e * 24, y - 14, 7, 10, '#3a2b22'); } ellipse(g, x, y + 8, 22, 15, '#fff4e0'); ellipse(g, x, y, 6, 4, '#d9647a');
  } else if (i === 3) { g.fillStyle = '#8fc7ea'; g.fillRect(0, 70, w, h * 0.5); g.fillStyle = '#78b26a'; g.fillRect(0, y + 40, w, h); g.fillStyle = '#f7f4ea'; g.beginPath(); g.roundRect(34, y - 30, w, 84, 34); g.fill(); g.fillStyle = deep; g.fillRect(34, y + 20, w, 18); g.fillStyle = '#35506b'; g.beginPath(); g.roundRect(52, y - 14, 46, 28, 9); g.fill(); for (let k = 0; k < 4; k++) g.fillRect(116 + k * 34, y - 12, 24, 22);
  } else if (i === 4) { ellipse(g, x, y + 20, 92, 78, '#fff'); ellipse(g, x, y + 18, 76, 62, '#f2e2c4'); ellipse(g, x - 14, y + 8, 46, 34, '#f6c24a', -0.3); ellipse(g, x + 34, y + 36, 26, 20, '#d9543c'); ellipse(g, x + 24, y - 14, 22, 12, '#6fae52', 0.5);
  } else if (i === 5 || i === 7) { for (let k = 0; k < 9; k++) flower(g, 24 + q() * (w - 48), 110 + q() * (h - 150), 26 + q() * 20, ['#f58fa9', '#ffd35c', '#fff', '#c79be6'][k % 4], '#f0b43a'); 
  } else if (i === 6) { g.fillStyle = '#2f333d'; g.beginPath(); g.roundRect(x - 84, y - 40, 168, 112, 14); g.fill(); g.fillRect(x - 30, y - 60, 60, 26); ellipse(g, x, y + 16, 46, 46, '#737d8c'); ellipse(g, x, y + 16, 34, 34, '#26406b'); ellipse(g, x - 11, y + 4, 10, 8, '#bfe0ff');
  } else if (i === 8) { g.fillStyle = '#23265c'; g.fillRect(0, 0, w, h); for (let k = 0; k < 60; k++) ellipse(g, q() * w, q() * h, 1 + q() * 2, 1 + q() * 2, '#fff'); ellipse(g, x, y, 54, 54, '#f0b86a'); g.strokeStyle = '#ffe6b0'; g.lineWidth = 9; g.beginPath(); g.ellipse(x, y, 92, 22, -0.3, 0, TAU); g.stroke(); ellipse(g, x, y - 14, 50, 36, '#f6cb86');
  } else if (i === 9) { g.fillStyle = '#5fc0d8'; g.fillRect(0, 70, w, h); for (let k = 0; k < 6; k++) { const a = 30 + q() * (w - 70), b = 110 + q() * (h - 160), c = ['#ffb03a', '#ff7f6b', '#fff06a'][k % 3]; ellipse(g, a, b, 26, 15, c); g.fillStyle = c; g.beginPath(); g.moveTo(a + 20, b); g.lineTo(a + 42, b - 15); g.lineTo(a + 42, b + 15); g.fill(); ellipse(g, a - 12, b - 3, 3, 3, '#24303a'); }
  } else { ellipse(g, x, y + 58, 84, 18, '#fff'); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(x - 58, y - 14); g.quadraticCurveTo(x - 46, y + 56, x, y + 56); g.quadraticCurveTo(x + 46, y + 56, x + 58, y - 14); g.fill(); ellipse(g, x, y - 14, 58, 17, '#e9e1d2'); ellipse(g, x, y - 13, 48, 12, '#6a3c22'); g.strokeStyle = '#fff'; g.lineWidth = 9; g.beginPath(); g.arc(x + 58, y + 12, 18, -1.4, 1.6); g.stroke(); }
  g.fillStyle = deep; g.fillRect(0, 0, w, 66);
  text(g, title, w / 2 + 18, 35, w - 66, 44, '#fff', 'sans', 900);
  text(g, kind, 27, 35, 44, 20, '#fff', 'sans', 800);
  g.fillStyle = deep; g.fillRect(12, h - 42, w * 0.55, 8); g.fillRect(12, h - 26, w * 0.4, 8);
  text(g, `${420 + (i % 5) * 90}円`, w - 40, h - 26, 64, 22, deep, 'sans', 900);
  g.strokeStyle = 'rgba(60,50,50,.45)'; g.lineWidth = 3; g.strokeRect(0, 0, w, h);
  g.restore();
});
