// ============================================================================
// 配置解析 / 数值计算（纯函数，前后端共用）
// ============================================================================

import type { LevelConfigRow } from './types';

/** 解析 page_unlock_price 数组；非法值回退默认 */
export function parsePageUnlockPrice(raw: string): number[] {
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) throw new Error('not array');
    const nums = arr.map((v) => Number(v));
    if (nums.some((n) => !Number.isInteger(n) || n < 0)) throw new Error('invalid');
    return nums;
  } catch {
    return [0, 200, 500, 1000];
  }
}

/** 第 page 页（从 1 开始）的解锁价格；page1 恒为 0 */
export function pageUnlockPrice(prices: number[], page: number): number {
  if (page <= 1) return 0;
  const idx = page - 1;
  return idx < prices.length ? prices[idx] : prices[prices.length - 1];
}

/** 解析整数配置值，带兜底 */
export function parseIntConfig(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

/** 水滴上限 = min(water_max_cap, water_base_cap + sum(bonus for level <= curLevel)) */
export function waterCap(
  baseCap: number,
  maxCap: number,
  levelConfig: LevelConfigRow[],
  curLevel: number,
): number {
  const bonus = levelConfig
    .filter((l) => l.level <= curLevel)
    .reduce((s, l) => s + l.water_cap_bonus, 0);
  return Math.min(maxCap, baseCap + bonus);
}

/** 懒结算水滴：water = min(cap, water + floor((now - updatedAt) / interval)) */
export function recoverWater(
  water: number,
  updatedAt: number,
  now: number,
  intervalMs: number,
  cap: number,
): { water: number; updatedAt: number } {
  if (now <= updatedAt || intervalMs <= 0) return { water, updatedAt };
  const gained = Math.floor((now - updatedAt) / intervalMs);
  if (gained <= 0) return { water, updatedAt };
  const newWater = Math.min(cap, water + gained);
  // 结算后 updated_at += 恢复数量 * interval，余量保留
  const newUpdatedAt = updatedAt + gained * intervalMs;
  return { water: newWater, updatedAt: newUpdatedAt };
}

/** 晋级判定：level = max(level where threshold <= total_earned) */
export function resolveLevel(totalEarned: number, levelConfig: LevelConfigRow[]): number {
  const sorted = [...levelConfig].sort((a, b) => a.level - b.level);
  let level = 1;
  for (const row of sorted) {
    if (row.total_earned_threshold <= totalEarned) level = row.level;
    else break;
  }
  return level;
}
