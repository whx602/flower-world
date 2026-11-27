import {
  CONFIG_DEFAULTS,
  parsePageUnlockPrice,
  parseIntConfig,
  type ConfigKey,
  type LevelConfigRow,
} from '@garden/shared';
import type { Env } from './env';
import { all, first } from './db';

const CACHE_TTL_MS = 60_000; // 60 秒内存缓存
const cache = new Map<string, { value: string; ts: number }>();

function cacheGet(key: string): string | undefined {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.ts < CACHE_TTL_MS) return hit.value;
  return undefined;
}

function cacheSet(key: string, value: string): void {
  cache.set(key, { value, ts: Date.now() });
}

/** 读取全局配置原始字符串（带 60s 内存缓存，缺行回退默认值） */
export async function getConfigRaw(env: Env, key: ConfigKey): Promise<string> {
  const hit = cacheGet(key);
  if (hit !== undefined) return hit;
  const row = await first<{ value: string }>(
    env.DB,
    'SELECT value FROM global_config WHERE key = ?',
    key,
  );
  const value = row ? row.value : (CONFIG_DEFAULTS[key] ?? '');
  cacheSet(key, value);
  return value;
}

export async function getConfigInt(env: Env, key: ConfigKey): Promise<number> {
  return parseIntConfig(await getConfigRaw(env, key), Number(CONFIG_DEFAULTS[key]) || 0);
}

export async function getPageUnlockPrice(env: Env): Promise<number[]> {
  return parsePageUnlockPrice(await getConfigRaw(env, 'page_unlock_price'));
}

export async function getStealDailyLimit(env: Env): Promise<number> {
  return getConfigInt(env, 'steal_daily_limit');
}

export async function getMaxShelfEntries(env: Env): Promise<number> {
  return getConfigInt(env, 'max_shelf_entries');
}

export async function getReapplyCooldown(env: Env): Promise<number> {
  return getConfigInt(env, 'reapply_cooldown_ms');
}

/** 主动失效缓存（管理员保存配置后调用） */
export function invalidateConfigCache(key?: ConfigKey): void {
  if (key) cache.delete(key);
  else cache.clear();
}

// ---- 等级配置 ----

const levelCache: { rows: LevelConfigRow[]; ts: number } = { rows: [], ts: 0 };

/** 读取等级配置（按 level 升序） */
export async function getLevelConfig(env: Env): Promise<LevelConfigRow[]> {
  if (Date.now() - levelCache.ts < CACHE_TTL_MS) return levelCache.rows;
  const rows = await all<LevelConfigRow>(
    env.DB,
    'SELECT level, total_earned_threshold, water_cap_bonus FROM level_config ORDER BY level ASC',
  );
  levelCache.rows = rows;
  levelCache.ts = Date.now();
  return rows;
}

export function invalidateLevelConfigCache(): void {
  levelCache.ts = 0;
}
