#!/usr/bin/env node
/**
 * 生成默认花种的占位图（纯 Node 实现，无第三方依赖，zlib 内置）。
 * 每个花种生成 5 张 PNG（seed/growing/bud/bloom/item）到 assets/flowers/<id>/。
 * 用户可随时用真实素材覆盖，或在管理后台逐个上传替换（键名不变即可）。
 *
 * 用法（项目根 garden-station 下）：
 *   node scripts/gen-placeholders.mjs
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// ---------- 最小 PNG 编码器 ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  // 每行前加 filter 字节 0
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// ---------- 简易像素绘制 ----------
function makeCanvas(w, h) {
  return { w, h, buf: Buffer.alloc(w * h * 4) };
}

function setPx(c, x, y, [r, g, b, a = 255]) {
  x = Math.round(x);
  y = Math.round(y);
  if (x < 0 || y < 0 || x >= c.w || y >= c.h) return;
  const i = (y * c.w + x) * 4;
  c.buf[i] = r;
  c.buf[i + 1] = g;
  c.buf[i + 2] = b;
  c.buf[i + 3] = a;
}

function fillRect(c, x0, y0, x1, y1, color) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) setPx(c, x, y, color);
}

function fillCircle(c, cx, cy, radius, color) {
  const r2 = radius * radius;
  for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y++) {
    for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r2) setPx(c, x, y, color);
    }
  }
}

function fillEllipse(c, cx, cy, rx, ry, color) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) setPx(c, x, y, color);
    }
  }
}

// 粗线（沿 x 方向扫描，避免稀疏）
function thickLine(c, x0, y0, x1, y1, width, color) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  for (let i = 0; i <= steps; i++) {
    const x = x0 + ((x1 - x0) * i) / steps;
    const y = y0 + ((y1 - y0) * i) / steps;
    fillCircle(c, x, y, width / 2, color);
  }
}

// ---------- 各阶段绘制 ----------
const SKY = [245, 248, 240];
const SOIL = [168, 124, 86];
const STEM = [76, 142, 60];
const LEAF = [98, 168, 78];
const SEED_BROWN = [120, 82, 40];

function drawBackground(c, seedColor) {
  fillRect(c, 0, 0, c.w - 1, c.h - 1, SKY);
  // 顶部浅色渐隐标签条（区分图片用途，不遮挡主体）
  fillRect(c, 0, 0, c.w - 1, 10, [seedColor[0], seedColor[1], seedColor[2], 60]);
  // 土壤
  fillRect(c, 0, c.h - 42, c.w - 1, c.h - 1, SOIL);
}

function drawStem(c) {
  thickLine(c, c.w / 2, c.h - 42, c.w / 2, c.h * 0.45, 7, STEM);
  fillEllipse(c, c.w / 2 - 16, c.h - 30, 13, 6, LEAF);
  fillEllipse(c, c.w / 2 + 16, c.h - 24, 13, 6, LEAF);
}

function drawSeed(c) {
  drawBackground(c, SEED_BROWN);
  fillEllipse(c, c.w / 2, c.h / 2, 22, 14, SEED_BROWN);
  fillEllipse(c, c.w / 2 - 6, c.h / 2 - 4, 5, 3, [90, 60, 28]);
}

function drawGrowing(c) {
  drawBackground(c, LEAF);
  drawStem(c);
}

function drawBud(c, seedColor) {
  drawBackground(c, seedColor);
  drawStem(c);
  fillEllipse(c, c.w / 2, c.h * 0.38, 12, 18, [seedColor[0], seedColor[1], seedColor[2]]);
  fillEllipse(c, c.w / 2 - 6, c.h * 0.42, 4, 8, [44, 96, 40]);
  fillEllipse(c, c.w / 2 + 6, c.h * 0.42, 4, 8, [44, 96, 40]);
}

function drawBloom(c, seedColor) {
  drawBackground(c, seedColor);
  drawStem(c);
  const cx = c.w / 2;
  const cy = c.h * 0.32;
  const petal = 20;
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI * 2 * i) / 6;
    fillEllipse(c, cx + Math.cos(a) * 18, cy + Math.sin(a) * 18, petal * 0.55, petal, seedColor);
  }
  fillCircle(c, cx, cy, 11, [250, 200, 60]);
}

function drawItem(c, seedColor) {
  fillRect(c, 0, 0, c.w - 1, c.h - 1, [255, 253, 246]);
  fillRect(c, 0, 0, c.w - 1, c.h - 1, [255, 253, 246]);
  // 花束：3 朵 + 茎
  const cx = c.w / 2;
  thickLine(c, cx, c.h * 0.55, cx, c.h * 0.82, 6, STEM);
  thickLine(c, cx, c.h * 0.55, cx - 16, c.h * 0.82, 6, STEM);
  thickLine(c, cx, c.h * 0.55, cx + 16, c.h * 0.82, 6, STEM);
  const dots = [[cx, c.h * 0.42], [cx - 16, c.h * 0.5], [cx + 16, c.h * 0.5]];
  for (const [px, py] of dots) {
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI * 2 * i) / 6;
      fillEllipse(c, px + Math.cos(a) * 8, py + Math.sin(a) * 8, 5, 9, seedColor);
    }
    fillCircle(c, px, py, 5, [250, 200, 60]);
  }
  fillEllipse(c, cx, c.h * 0.82, 14, 8, [210, 190, 160]);
}

// ---------- 默认花种与主色 ----------
const SEEDS = [
  ['rose', [216, 68, 72]],
  ['tulip', [232, 120, 150]],
  ['sunflower', [240, 180, 60]],
  ['lily', [236, 224, 236]],
  ['orchid', [150, 96, 200]],
];

const STAGES = [
  ['seed', drawSeed],
  ['growing', drawGrowing],
  ['bud', drawBud],
  ['bloom', drawBloom],
  ['item', drawItem],
];

const SIZE = 160;
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'assets', 'flowers');

for (const [id, color] of SEEDS) {
  for (const [stage, draw] of STAGES) {
    const canvas = makeCanvas(SIZE, SIZE);
    draw(canvas, color);
    const png = encodePng(SIZE, SIZE, canvas.buf);
    const dir = join(outDir, id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${stage}.png`), png);
    console.log(`生成 assets/flowers/${id}/${stage}.png`);
  }
}
console.log('完成。占位图已写入 assets/flowers/，可用 scripts/upload-assets.mjs 上传到 R2。');
