#!/usr/bin/env node
/**
 * 创建 / 更新管理员账号（写入 D1 user 表，is_admin=1）。
 *
 * 用法（在项目根目录 garden-station 下）：
 *   node scripts/seed-admin.mjs --id admin --password '你的密码' [--nickname 站长] [--local|--remote]
 *
 *   --id       管理员登录 ID（任意字符串，不参与 8 位玩家 ID 规则）
 *   --password 密码（6-72 位）；不传则交互式输入
 *   --nickname 昵称，默认「管理员」
 *   --local    写入本地 D1（wrangler d1 ... --local，用于开发）
 *   --remote   写入线上 D1（wrangler d1 ... --remote，需先 wrangler login）
 *
 *   不带 --local/--remote 时仅打印 SQL，不写库（便于人工审查）。
 *
 * 密码哈希与 worker/src/auth.ts 完全一致：PBKDF2 100000 次迭代 SHA-256，
 * 格式 pbkdf2$iterations$salt$hash（salt/hash 为 base64）。
 */
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';

const PBKDF2_ITERATIONS = 100_000;

function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, 32, 'sha256');
  return `pbkdf2$${PBKDF2_ITERATIONS}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function escapeSql(s) {
  return String(s).replace(/'/g, "''");
}

function parseArgs(argv) {
  const args = { id: null, password: null, nickname: '管理员', env: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--id') args.id = argv[++i];
    else if (a === '--password') args.password = argv[++i];
    else if (a === '--nickname') args.nickname = argv[++i];
    else if (a === '--local') args.env = 'local';
    else if (a === '--remote') args.env = 'remote';
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));

if (!args.id) {
  console.error('缺少 --id（管理员登录 ID）。');
  process.exit(1);
}

let password = args.password;
if (!password) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  password = await rl.question('请输入管理员密码：');
  rl.close();
}
if (!password || password.length < 6 || password.length > 72) {
  console.error('密码长度需在 6-72 位之间。');
  process.exit(1);
}

const now = Date.now();
const hash = hashPassword(password);
const sql = `INSERT INTO user (id, nickname, password_hash, is_admin, coin, total_earned, level, water, water_updated_at, steal_used, steal_reset_date, created_at, last_login_at)
VALUES ('${escapeSql(args.id)}', '${escapeSql(args.nickname)}', '${hash}', 1, 0, 0, 1, 20, ${now}, 0, '', ${now}, ${now})
ON CONFLICT(id) DO UPDATE SET password_hash = excluded.password_hash, nickname = excluded.nickname, is_admin = 1;`;

console.log('生成的管理员账号 SQL：');
console.log('----------------------------------------');
console.log(sql);
console.log('----------------------------------------');
console.log(`管理员 ID：${args.id}`);
console.log(`昵称：${args.nickname}`);

if (args.env) {
  const file = join(mkdtempSync(join(tmpdir(), 'garden-admin-')), 'seed-admin.sql');
  writeFileSync(file, sql, 'utf8');
  const flag = args.env === 'remote' ? '--remote' : '--local';
  console.log(`\n正在写入 ${args.env === 'remote' ? '线上' : '本地'} D1 ...`);
  const r = spawnSync(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['wrangler', 'd1', 'execute', 'garden-db', flag, '--file', file],
    { cwd: join(process.cwd(), 'worker'), stdio: 'inherit' },
  );
  if (r.status !== 0) {
    console.error(`\n写入失败（exit ${r.status}）。可手动在 worker/ 目录执行：`);
    console.error(`  npx wrangler d1 execute garden-db ${flag} --file "${file}"`);
    process.exit(1);
  }
  console.log('\n写入完成。');
} else {
  console.log('\n未指定 --local/--remote，仅打印 SQL。写入请运行：');
  console.log('  node scripts/seed-admin.mjs --id admin --password xxx --remote');
}
