#!/usr/bin/env node
/**
 * 将 assets/flowers/ 下全部 PNG 上传到 R2 桶 garden-assets，
 * 对象键保留相对路径：assets/flowers/rose/seed.png → flowers/rose/seed.png。
 *
 * 用法（项目根 garden-station 下）：
 *   node scripts/upload-assets.mjs [--local|--remote]
 *
 *   --local  上传到本地 R2 模拟（开发用）
 *   --remote 上传到线上 R2（需先 wrangler login；默认）
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(root, 'assets', 'flowers');

const argv = process.argv.slice(2);
const remote = argv.includes('--local') ? false : true;
const flag = remote ? '--remote' : '--local';

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (name.endsWith('.png')) yield p;
  }
}

const files = [...walk(srcDir)];
if (files.length === 0) {
  console.error('未找到任何 PNG。请先运行 node scripts/gen-placeholders.mjs');
  process.exit(1);
}

let failed = 0;
for (const file of files) {
  const key = relative(srcDir, file).split(sep).join('/'); // flowers/<id>/<name>.png
  console.log(`上传 ${key} ...`);
  const r = spawnSync(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['wrangler', 'r2', 'object', 'put', `garden-assets/${key}`, '--file', file, flag],
    { cwd: join(root, 'worker'), stdio: 'inherit' },
  );
  if (r.status !== 0) {
    failed++;
    console.error(`  ✗ ${key} 上传失败`);
  }
}

if (failed > 0) {
  console.error(`\n${failed}/${files.length} 个文件上传失败。请确认已 wrangler login 且 R2 桶 garden-assets 已创建。`);
  process.exit(1);
}
console.log(`\n全部 ${files.length} 个占位图上传完成。`);
