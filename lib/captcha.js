'use strict';

// 服务端验证码生成器：字符与滑块输出 PNG 位图（不可被 XML/文本解析），点选输出坐标数据。
// 答案只留在服务端，校验在 checkAnswer 内完成。
const crypto = require('crypto');
const { Raster, hsl } = require('./bitmap');
const { GLYPHS } = require('./font5x7');

const LEVELS = {
  easy: { charLen: 4, charWarp: 1, charNoise: 40, sliderTol: 8, sliderPiece: 50, clickItems: 8, clickTargets: 2, trajMin: 0 },
  hard: { charLen: 6, charWarp: 3, charNoise: 120, sliderTol: 4, sliderPiece: 42, clickItems: 10, clickTargets: 3, trajMin: 55 },
  hell: { charLen: 6, charWarp: 5, charNoise: 200, sliderTol: 2, sliderPiece: 36, clickItems: 12, clickTargets: 4, trajMin: 65 }
};

const CHAR_BASE = 'ABCDEFGHJKLMNPQRSTUVWXY23456789';
const CATS = [
  { label: '动物', chars: '猫狗鸟鱼虫马羊猴牛虎兔龙鸡鸭鹅象鹿狼熊蜂蚁蛇' },
  { label: '植物', chars: '花草树木竹叶松柳莲梅兰菊稻麦荷藤' },
  { label: '自然', chars: '云雨雪风雷电雾霜山河海日月星天' }
];

function rand(a, b) { return a + Math.random() * (b - a); }
function randInt(a, b) { return Math.floor(rand(a, b + 1)); }
function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
function token(bytes) { return crypto.randomBytes(bytes).toString('hex'); }

/* ---------------- 位图工具 ---------------- */

// 最近邻旋转贴图，反向采样避免空洞
function blitRotated(dst, src, cx, cy, rot) {
  const cos = Math.cos(-rot), sin = Math.sin(-rot);
  const hw = src.w / 2, hh = src.h / 2;
  const R = Math.ceil(Math.hypot(hw, hh));
  for (let y = Math.floor(cy - R); y <= cy + R; y++) {
    for (let x = Math.floor(cx - R); x <= cx + R; x++) {
      const dx = x - cx, dy = y - cy;
      const sx = dx * cos - dy * sin + hw;
      const sy = dx * sin + dy * cos + hh;
      if (sx < 0 || sy < 0 || sx >= src.w || sy >= src.h) continue;
      const c = src.get(Math.floor(sx), Math.floor(sy));
      if (c[3] > 0) dst.px(x, y, c);
    }
  }
}

// 点阵字符 → 放大 → 竖条正弦扭曲
function makeGlyph(ch, scale, color, amp, freq) {
  const rows = GLYPHS[ch];
  if (!rows) return null;
  const w = 5 * scale, h = 7 * scale;
  const base = new Raster(w, h);
  for (let r = 0; r < 7; r++) {
    for (let c = 0; c < 5; c++) {
      if (rows[r] & (1 << (4 - c))) base.rect(c * scale, r * scale, scale, scale, color);
    }
  }
  const pad = Math.ceil(amp) + 1;
  const out = new Raster(w, h + pad * 2);
  const phase = rand(0, Math.PI * 2);
  for (let x = 0; x < w; x++) {
    const off = Math.round(Math.sin(x / w * Math.PI * 2 * freq + phase) * amp);
    for (let y = 0; y < h; y++) {
      const c = base.get(x, y);
      if (c[3] > 0) out.px(x, y + pad + off, c);
    }
  }
  return out;
}

function speckle(img, count) {
  for (let i = 0; i < count; i++) {
    img.px(rand(0, img.w), rand(0, img.h),
      hsl(randInt(140, 320), 0.8, rand(0.6, 0.9), rand(0.1, 0.5)));
  }
}

/* ---------------- 字符验证码（PNG） ---------------- */
function createChar(level) {
  const c = LEVELS[level];
  const code = Array.from({ length: c.charLen }, () => pick(CHAR_BASE)).join('');
  const W = 260, H = 76, scale = 5;
  const glyphW = 5 * scale, adv = glyphW + 3;

  const img = new Raster(W, H);
  img.gradientV([[0, 22, 26, 40], [1, 30, 36, 54]]);
  speckle(img, 40);

  // 干扰假字：低透明度，避免盖过真字符
  for (let i = 0; i < (level === 'easy' ? 0 : 2); i++) {
    const g = makeGlyph(pick(CHAR_BASE), scale, hsl(randInt(150, 320), 0.7, 0.75, 0.12), c.charWarp, 1.5);
    blitRotated(img, g, rand(10, W - 10), rand(10, H - 10), rand(-0.4, 0.4));
  }

  const total = glyphW + adv * (code.length - 1);
  let x = (W - total) / 2 + glyphW / 2;
  for (const ch of code) {
    const color = hsl(randInt(150, 320), 0.85, rand(0.68, 0.84));
    const g = makeGlyph(ch, scale, color, c.charWarp, rand(1, 1.8));
    blitRotated(img, g, x, H / 2 + rand(-3, 3), rand(-0.3, 0.3));
    x += adv;
  }

  // 溶解噪块：啃掉部分笔画
  for (let i = 0; i < c.charNoise / 3; i++) {
    img.rect(rand(0, W) | 0, rand(0, H) | 0, randInt(2, 4), randInt(2, 3),
      hsl(randInt(200, 240), 0.3, rand(0.08, 0.16), rand(0.55, 0.95)));
  }

  // 干扰曲线
  const lines = level === 'easy' ? 3 : 5;
  for (let i = 0; i < lines; i++) {
    const x0 = rand(-10, 20), y0 = rand(0, H);
    const x1 = rand(0, W), y1 = rand(0, H);
    const x2 = rand(0, W), y2 = rand(0, H);
    const x3 = rand(W - 20, W + 10), y3 = rand(0, H);
    const col = hsl(randInt(150, 320), 0.8, 0.72, rand(0.28, 0.6));
    let px = x0, py = y0;
    for (let t = 0.04; t <= 1; t += 0.04) {
      const mt = 1 - t;
      const bx = mt * mt * mt * x0 + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x3;
      const by = mt * mt * mt * y0 + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y3;
      img.line(px, py, bx, by, col, 1);
      px = bx; py = by;
    }
  }
  speckle(img, c.charNoise);

  return {
    answer: { code },
    payload: { image: img.toDataUri(), width: W, height: H, length: c.charLen, caseSensitive: false, format: 'png' }
  };
}

/* ---------------- 滑块拼图（PNG） ---------------- */

// 拼图形状 = 矩形 + 右侧半圆凸包
function inPiece(x, y, pw, knob) {
  if (x >= 0 && x <= pw && y >= 0 && y <= pw) return true;
  const dx = x - pw, dy = y - pw / 2;
  return dx * dx + dy * dy <= knob * knob;
}

function makeScene(W, H) {
  const img = new Raster(W, H);
  const h = randInt(0, 359);
  const top = hsl(h, 0.68, 0.5), mid = hsl((h + 35) % 360, 0.8, 0.66), bot = hsl((h + 55) % 360, 0.85, 0.76);
  img.gradientV([[0, top[0], top[1], top[2]], [0.6, mid[0], mid[1], mid[2]], [1, bot[0], bot[1], bot[2]]]);

  img.ellipse(rand(50, W - 50), rand(34, 66), rand(13, 20), rand(13, 20),
    hsl((h + 190) % 360, 1, 0.92, 0.92));

  for (let i = 0; i < 4; i++) {
    const r = rand(10, 24);
    img.ellipse(rand(0, W), rand(24, 92), r, r * 0.55, [255, 255, 255, 76]);
  }

  for (let l = 0; l < 3; l++) {
    const baseY = H - 22 - l * 16;
    const pts = [[0, H], [0, baseY]];
    let x = 0;
    while (x < W) {
      x += rand(16, 42);
      pts.push([Math.min(x, W), baseY - rand(6, 44)]);
    }
    pts.push([W, H]);
    const col = hsl((h + 185 + l * 22) % 360, 0.52, (20 + l * 10) / 100);
    img.polygon(pts, col);
  }

  // 细颗粒，保证缺口附近有可辨识纹理
  for (let i = 0; i < 1400; i++) {
    img.px(rand(0, W), rand(0, H), [255, 255, 255, randInt(5, 26)]);
  }
  return img;
}

function createSlider(level) {
  const c = LEVELS[level];
  const W = 320, H = 180, pw = c.sliderPiece, knob = Math.round(pw * 0.2);
  const pieceY = 58, maxX = W - pw - knob;
  const targetX = Math.round(rand(56, maxX - 8));
  const scene = makeScene(W, H);

  // 底图 + 缺口
  const bg = new Raster(W, H);
  scene.data.copy(bg.data);
  for (let y = 0; y <= pw; y++) {
    for (let x = 0; x <= pw + knob; x++) {
      if (!inPiece(x, y, pw, knob)) continue;
      const p = scene.get(targetX + x, pieceY + y);
      const edge = !inPiece(x - 1, y, pw, knob) || !inPiece(x + 1, y, pw, knob) ||
        !inPiece(x, y - 1, pw, knob) || !inPiece(x, y + 1, pw, knob);
      bg.px(targetX + x, pieceY + y, edge ? [255, 255, 255, 60] : [p[0] * 0.35 | 0, p[1] * 0.35 | 0, p[2] * 0.35 | 0, 255]);
    }
  }

  // 拼图块（带透明通道）
  const piece = new Raster(pw + knob + 1, pw + 1);
  for (let y = 0; y <= pw; y++) {
    for (let x = 0; x <= pw + knob; x++) {
      if (!inPiece(x, y, pw, knob)) continue;
      const p = scene.get(targetX + x, pieceY + y);
      const edge = !inPiece(x - 1, y, pw, knob) || !inPiece(x + 1, y, pw, knob) ||
        !inPiece(x, y - 1, pw, knob) || !inPiece(x, y + 1, pw, knob);
      piece.px(x, y, edge ? [255, 255, 255, 230] : p);
    }
  }

  return {
    answer: { targetX, tolerance: c.sliderTol, trajMin: c.trajMin },
    payload: {
      image: bg.toDataUri(), pieceImage: piece.toDataUri(),
      width: W, height: H, pieceY, maxX, pieceWidth: pw + knob,
      format: 'png', trajectoryRequired: c.trajMin > 0
    }
  };
}

/* ---------------- 点选文字（坐标数据） ---------------- */
function createClick(level) {
  const c = LEVELS[level];
  const target = pick(CATS);
  const others = CATS.filter(x => x.label !== target.label);
  const wanted = shuffle(target.chars.split('')).slice(0, c.clickTargets);
  let distract = [];
  others.forEach(o => { distract = distract.concat(o.chars.split('')); });
  distract = shuffle(distract).slice(0, c.clickItems - c.clickTargets);

  const all = shuffle(
    wanted.map(ch => ({ ch, real: true })).concat(distract.map(ch => ({ ch, real: false })))
  );

  const cols = 4, rows = Math.ceil(c.clickItems / cols);
  const colW = 80, rowH = 78;
  const W = cols * colW, H = rows * rowH;

  const items = all.map((o, i) => {
    const col = i % cols, row = Math.floor(i / cols);
    return {
      ch: o.ch,
      x: Math.round(col * colW + colW / 2 + rand(-10, 10)),
      y: Math.round(row * rowH + rowH / 2 + rand(-12, 12)),
      rot: Math.round(rand(-45, 45)),
      size: randInt(24, 34)
    };
  });

  return {
    answer: { chars: wanted.slice().sort() },
    payload: {
      width: W, height: H, items,
      prompt: { label: target.label, count: wanted.length }
    }
  };
}

const GENERATORS = { char: createChar, slider: createSlider, click: createClick };

function createChallenge(type, level) {
  const gen = GENERATORS[type];
  if (!gen) return null;
  return gen(LEVELS[level] ? level : 'hard');
}

// 校验只在这里做，答案永不随响应下发。
function checkAnswer(challenge, answer) {
  const a = challenge.answer;
  if (challenge.type === 'char') {
    return typeof answer === 'string' && answer.trim().toUpperCase() === a.code;
  }
  if (challenge.type === 'slider') {
    const x = answer && typeof answer === 'object' ? Number(answer.x) : NaN;
    return Number.isFinite(x) && Math.abs(x - a.targetX) <= a.tolerance;
  }
  if (challenge.type === 'click') {
    if (!Array.isArray(answer)) return false;
    const got = answer.map(String).sort();
    return got.length === a.chars.length && got.every((v, i) => v === a.chars[i]);
  }
  return false;
}

module.exports = { createChallenge, checkAnswer, token, LEVELS };
