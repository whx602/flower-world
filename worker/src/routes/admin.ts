import { Hono } from 'hono';
import {
  CONFIG_KEYS,
  CONFIG_META,
  type AdminPlayerRow,
  type ConfigKey,
  type GlobalConfigRow,
  type LevelConfigRow,
  type SeedStatus,
} from '@garden/shared';
import type { AppContext } from '../middleware';
import { all, first, now, run, withTx } from '../db';
import type { SeedRow } from '../types';
import { Err, asNonEmptyString, asNonNegInt, asPosInt, ok } from '../lib';
import { hashPassword } from '../auth';
import { invalidateConfigCache, invalidateLevelConfigCache } from '../config';

// ---- 管理员日志 ----

async function logAdmin(
  env: import('../env').Env,
  adminId: string,
  action: string,
  target: string | null,
  oldValue: string | null,
  newValue: string | null,
): Promise<void> {
  await run(
    env.DB,
    'INSERT INTO admin_log (admin_id, action, target, old_value, new_value, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    adminId,
    action,
    target,
    oldValue,
    newValue,
    now(),
  );
}

// ---- 校验 ----

function asSeedId(v: unknown): string {
  const s = asNonEmptyString(v, '花种 ID');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(s)) throw Err.validation('花种 ID 只能包含字母、数字、下划线、连字符');
  return s;
}

interface SeedInput {
  id: string;
  name: string;
  icon_seed: string;
  icon_growing: string;
  icon_bud: string;
  icon_bloom: string;
  icon_flower_item: string;
  unlock_level: number;
  price: number;
  harvest_coin: number;
  harvest_exp: number;
  grow_to_bud_ms: number;
  bud_to_bloom_ms: number;
  sell_price: number;
  description: string;
}

function parseSeedBody(body: Record<string, unknown>): SeedInput {
  const icons = [
    asNonEmptyString(body.icon_seed, '种子素材'),
    asNonEmptyString(body.icon_growing, '生长素材'),
    asNonEmptyString(body.icon_bud, '花苞素材'),
    asNonEmptyString(body.icon_bloom, '开放素材'),
    asNonEmptyString(body.icon_flower_item, '成品花素材'),
  ];
  return {
    id: asSeedId(body.id),
    name: asNonEmptyString(body.name, '花种名称'),
    icon_seed: icons[0],
    icon_growing: icons[1],
    icon_bud: icons[2],
    icon_bloom: icons[3],
    icon_flower_item: icons[4],
    unlock_level: asNonNegInt(body.unlock_level, '解锁等级'),
    price: asNonNegInt(body.price, '售价'),
    harvest_coin: asNonNegInt(body.harvest_coin, '采摘产出积分'),
    harvest_exp: asNonNegInt(body.harvest_exp, '采摘产出经验'),
    grow_to_bud_ms: asPosInt(body.grow_to_bud_ms, '生长时长'),
    bud_to_bloom_ms: asPosInt(body.bud_to_bloom_ms, '花苞时长'),
    sell_price: asNonNegInt(body.sell_price, '回收价'),
    description: typeof body.description === 'string' ? body.description : '',
  };
}

/** 校验并归一化全局参数值，返回规范化后的字符串 */
async function validateConfigValue(
  env: import('../env').Env,
  key: ConfigKey,
  raw: unknown,
): Promise<string> {
  const str = typeof raw === 'string' ? raw.trim() : String(raw);
  switch (key) {
    case 'page_unlock_price': {
      let arr: unknown;
      try {
        arr = JSON.parse(str);
      } catch {
        throw Err.validation('page_unlock_price 必须是 JSON 数组');
      }
      if (!Array.isArray(arr) || arr.length < 1) throw Err.validation('至少包含第 1 页价格');
      const nums = arr.map((x) => asNonNegInt(x, '页码价格'));
      if (nums[0] !== 0) throw Err.validation('page1 价格必须为 0');
      // 缩短数组时不能裁掉已有用户解锁的页码
      const maxUnlocked = await first<{ m: number }>(
        env.DB,
        'SELECT MAX(page) AS m FROM garden_page_unlock',
      );
      if (maxUnlocked && maxUnlocked.m != null && nums.length < maxUnlocked.m) {
        throw Err.validation(`有用户已解锁第 ${maxUnlocked.m} 页，不能缩短价格数组`);
      }
      return JSON.stringify(nums);
    }
    case 'water_recover_interval_ms':
      return String(asPosInt(Number(str), '恢复间隔'));
    case 'water_base_cap': {
      const base = asPosInt(Number(str), '基础上限');
      const maxCap = Number(await first<{ value: string }>(env.DB, "SELECT value FROM global_config WHERE key = 'water_max_cap'")?.value ?? 100);
      if (maxCap < base) throw Err.validation('water_base_cap 不能大于 water_max_cap');
      return String(base);
    }
    case 'water_cap_per_level':
      return String(asNonNegInt(Number(str), '每级加成'));
    case 'water_max_cap': {
      const maxCap = asPosInt(Number(str), '硬上限');
      const base = Number(await first<{ value: string }>(env.DB, "SELECT value FROM global_config WHERE key = 'water_base_cap'")?.value ?? 20);
      if (maxCap < base) throw Err.validation('water_max_cap 必须 ≥ water_base_cap');
      return String(maxCap);
    }
    case 'steal_daily_limit':
      return String(asNonNegInt(Number(str), '偷摘上限'));
    case 'max_shelf_entries':
      return String(asPosInt(Number(str), '花架条目上限'));
    case 'reapply_cooldown_ms':
      return String(asNonNegInt(Number(str), '重新申请冷却'));
    default:
      throw Err.validation('未知配置项');
  }
}

export const adminRoutes = new Hono<{ Bindings: import('../env').Env; Variables: import('../middleware').AppVariables }>();

// ---- Tab3：玩家列表（只读）----
adminRoutes.get('/players', async (c: AppContext) => {
  const q = (c.req.query('q') ?? '').trim();
  const pageRaw = Number(c.req.query('page') ?? '1');
  const page = Number.isInteger(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
  const pageSizeRaw = Number(c.req.query('page_size') ?? '50');
  const pageSize = Number.isInteger(pageSizeRaw) && pageSizeRaw >= 1 ? pageSizeRaw : 50;
  const offset = (page - 1) * pageSize;

  let sql = 'SELECT id, nickname, level, coin, total_earned, created_at, last_login_at FROM user WHERE is_admin = 0';
  const params: unknown[] = [];
  if (q) {
    sql += ' AND (id LIKE ? OR nickname LIKE ?)';
    params.push(`%${q}%`, `%${q}%`);
  }
  sql += ' ORDER BY level DESC, created_at ASC LIMIT ? OFFSET ?';
  params.push(pageSize, offset);

  const rows = await all<AdminPlayerRow>(c.env.DB, sql, ...params);
  return c.json(ok(rows));
});

// ---- Tab1：花种管理 ----

adminRoutes.get('/seeds', async (c: AppContext) => {
  const rows = await all<SeedRow>(c.env.DB, 'SELECT * FROM seeds ORDER BY unlock_level ASC, id ASC');
  return c.json(ok(rows));
});

adminRoutes.post('/seeds', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const input = parseSeedBody(body);
  const adminId = c.get('userId');

  return withTx(c.env.DB, async () => {
    const dupId = await first<{ x: number }>(c.env.DB, 'SELECT 1 AS x FROM seeds WHERE id = ?', input.id);
    if (dupId) throw Err.conflict('花种 ID 已存在');
    const dupName = await first<{ x: number }>(c.env.DB, 'SELECT 1 AS x FROM seeds WHERE name = ?', input.name);
    if (dupName) throw Err.validation('花种名称已存在');

    await run(
      c.env.DB,
      `INSERT INTO seeds
       (id, name, icon_seed, icon_growing, icon_bud, icon_bloom, icon_flower_item,
        unlock_level, price, harvest_coin, harvest_exp, grow_to_bud_ms, bud_to_bloom_ms, sell_price, description, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
      input.id,
      input.name,
      input.icon_seed,
      input.icon_growing,
      input.icon_bud,
      input.icon_bloom,
      input.icon_flower_item,
      input.unlock_level,
      input.price,
      input.harvest_coin,
      input.harvest_exp,
      input.grow_to_bud_ms,
      input.bud_to_bloom_ms,
      input.sell_price,
      input.description,
    );
    await logAdmin(c.env, adminId, 'seed_create', input.id, null, JSON.stringify(input));
    return c.json(ok({ id: input.id }));
  });
});

adminRoutes.post('/seeds/:id', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const seedId = c.req.param('id');
  const input = parseSeedBody(body);
  const adminId = c.get('userId');

  return withTx(c.env.DB, async () => {
    const existing = await first<SeedRow>(c.env.DB, 'SELECT * FROM seeds WHERE id = ?', seedId);
    if (!existing) throw Err.notFound('花种不存在');
    const dupName = await first<{ x: number }>(c.env.DB, 'SELECT 1 AS x FROM seeds WHERE name = ? AND id != ?', input.name, seedId);
    if (dupName) throw Err.validation('花种名称已存在');

    await run(
      c.env.DB,
      `UPDATE seeds SET
         name = ?, icon_seed = ?, icon_growing = ?, icon_bud = ?, icon_bloom = ?, icon_flower_item = ?,
         unlock_level = ?, price = ?, harvest_coin = ?, harvest_exp = ?,
         grow_to_bud_ms = ?, bud_to_bloom_ms = ?, sell_price = ?, description = ?
       WHERE id = ?`,
      input.name,
      input.icon_seed,
      input.icon_growing,
      input.icon_bud,
      input.icon_bloom,
      input.icon_flower_item,
      input.unlock_level,
      input.price,
      input.harvest_coin,
      input.harvest_exp,
      input.grow_to_bud_ms,
      input.bud_to_bloom_ms,
      input.sell_price,
      input.description,
      seedId,
    );
    await logAdmin(c.env, adminId, 'seed_edit', seedId, JSON.stringify(existing), JSON.stringify(input));
    return c.json(ok({ id: seedId }));
  });
});

adminRoutes.post('/seeds/:id/archive', async (c: AppContext) => {
  const seedId = c.req.param('id');
  const adminId = c.get('userId');
  return withTx(c.env.DB, async () => {
    const existing = await first<SeedRow>(c.env.DB, 'SELECT * FROM seeds WHERE id = ?', seedId);
    if (!existing) throw Err.notFound('花种不存在');
    await run(c.env.DB, "UPDATE seeds SET status = 'archived' WHERE id = ?", seedId);
    await logAdmin(c.env, adminId, 'seed_archive', seedId, existing.status, 'archived');
    return c.json(ok({ id: seedId, status: 'archived' as SeedStatus }));
  });
});

// ---- Tab2：全局参数 + 等级配置 ----

adminRoutes.get('/config', async (c: AppContext) => {
  const globalRows = await all<GlobalConfigRow>(c.env.DB, 'SELECT * FROM global_config');
  const levelRows = await all<LevelConfigRow>(
    c.env.DB,
    'SELECT level, total_earned_threshold, water_cap_bonus FROM level_config ORDER BY level ASC',
  );
  return c.json(ok({ global: globalRows, level: levelRows, meta: CONFIG_META }));
});

adminRoutes.post('/config', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const key = asNonEmptyString(body.key, '配置键') as ConfigKey;
  if (!(key in CONFIG_KEYS)) throw Err.validation('未知配置项');
  const adminId = c.get('userId');

  return withTx(c.env.DB, async () => {
    const existing = await first<GlobalConfigRow>(c.env.DB, 'SELECT * FROM global_config WHERE key = ?', key);
    const value = await validateConfigValue(c.env, key, body.value);
    const oldValue = existing?.value ?? null;
    await run(
      c.env.DB,
      `INSERT INTO global_config (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      key,
      value,
      now(),
      adminId,
    );
    invalidateConfigCache(key);
    await logAdmin(c.env, adminId, 'config_update', key, oldValue, value);
    return c.json(ok({ key, value }));
  });
});

adminRoutes.post('/level-config', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const rows = Array.isArray(body.rows) ? body.rows : null;
  if (!rows || rows.length === 0) throw Err.validation('等级配置不能为空');
  const adminId = c.get('userId');

  // 解析与校验
  const parsed: LevelConfigRow[] = [];
  for (const r of rows as unknown[]) {
    const rec = (r ?? {}) as Record<string, unknown>;
    parsed.push({
      level: asPosInt(rec.level, '等级'),
      total_earned_threshold: asNonNegInt(rec.total_earned_threshold, '累计积分阈值'),
      water_cap_bonus: asNonNegInt(rec.water_cap_bonus, '水滴加成'),
    });
  }
  parsed.sort((a, b) => a.level - b.level);
  for (let i = 0; i < parsed.length; i++) {
    if (parsed[i].level !== i + 1) throw Err.validation('等级必须从 1 开始连续');
    if (i > 0 && parsed[i].total_earned_threshold <= parsed[i - 1].total_earned_threshold) {
      throw Err.validation('累计积分阈值必须单调递增');
    }
  }

  return withTx(c.env.DB, async () => {
    const oldRows = await all<LevelConfigRow>(c.env.DB, 'SELECT level, total_earned_threshold, water_cap_bonus FROM level_config ORDER BY level ASC');
    await run(c.env.DB, 'DELETE FROM level_config');
    for (const r of parsed) {
      await run(
        c.env.DB,
        'INSERT INTO level_config (level, total_earned_threshold, water_cap_bonus) VALUES (?, ?, ?)',
        r.level,
        r.total_earned_threshold,
        r.water_cap_bonus,
      );
    }
    invalidateLevelConfigCache();
    await logAdmin(c.env, adminId, 'level_config_update', null, JSON.stringify(oldRows), JSON.stringify(parsed));
    return c.json(ok({ rows: parsed }));
  });
});

// ---- 重置玩家密码 ----
adminRoutes.post('/players/:id/reset-password', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const targetId = c.req.param('id');
  const newPassword = asNonEmptyString(body.new_password, '新密码');
  if (newPassword.length < 6 || newPassword.length > 72) throw Err.validation('密码长度需在 6~72 之间');
  const adminId = c.get('userId');

  return withTx(c.env.DB, async () => {
    const target = await first<import('../types').UserRow>(
      c.env.DB,
      'SELECT * FROM user WHERE id = ? AND is_admin = 0',
      targetId,
    );
    if (!target) throw Err.notFound('玩家不存在');
    const hash = await hashPassword(newPassword);
    await run(c.env.DB, 'UPDATE user SET password_hash = ? WHERE id = ?', hash, targetId);
    await logAdmin(c.env, adminId, 'reset_password', targetId, null, null);
    return c.json(ok({ id: targetId }));
  });
});

// ---- 素材上传（R2 转存）----
adminRoutes.post('/upload', async (c: AppContext) => {
  const form = await c.req.formData().catch(() => null);
  if (!form) throw Err.validation('请使用 multipart/form-data 上传');
  const file = form.get('file');
  if (!(file instanceof File)) throw Err.validation('缺少文件字段 file');
  if (!['image/png', 'image/webp'].includes(file.type)) throw Err.validation('仅支持 png/webp 格式');
  if (file.size > 500 * 1024) throw Err.validation('单张图片不能超过 500KB');

  const ext = file.type === 'image/webp' ? 'webp' : 'png';
  const key = `flowers/${crypto.randomUUID()}.${ext}`;
  const buf = await file.arrayBuffer();
  await c.env.ASSETS.put(key, buf, { httpMetadata: { contentType: file.type } });
  return c.json(ok({ key }));
});
