import { recoverWater, resolveLevel, waterCap, MAX_HARVEST_CYCLE } from '@garden/shared';
import type { Env } from './env';
import { getConfigInt, getLevelConfig } from './config';
import { now } from './db';

/** user 表结算相关字段 */
export interface SettleUserRow {
  id: string;
  total_earned: number;
  level: number;
  water: number;
  water_updated_at: number;
  steal_used: number;
  steal_reset_date: string;
}

export function serverDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10); // YYYY-MM-DD（UTC）
}

export interface SettleResult {
  row: SettleUserRow;
  changed: boolean;
  levelUp: boolean;
}

/**
 * 用户级懒结算：等级晋级 → 水滴恢复 → 偷摘次数重置。
 * 不写库，仅返回结算后的字段与是否变化，由调用方在事务内写回。
 */
export async function settleUser(env: Env, row: SettleUserRow): Promise<SettleResult> {
  let changed = false;
  let levelUp = false;
  const t = now();

  // 1. 等级（先于水滴，确保上限用最新等级）
  const levelConfig = await getLevelConfig(env);
  const newLevel = resolveLevel(row.total_earned, levelConfig);
  if (newLevel !== row.level) {
    row.level = newLevel;
    levelUp = true;
    changed = true;
  }

  // 2. 水滴恢复
  const interval = await getConfigInt(env, 'water_recover_interval_ms');
  const baseCap = await getConfigInt(env, 'water_base_cap');
  const maxCap = await getConfigInt(env, 'water_max_cap');
  const cap = waterCap(baseCap, maxCap, levelConfig, row.level);
  const r = recoverWater(row.water, row.water_updated_at, t, interval, cap);
  if (r.water !== row.water || r.updatedAt !== row.water_updated_at) {
    row.water = r.water;
    row.water_updated_at = r.updatedAt;
    changed = true;
  }

  // 3. 偷摘次数按服务器日期重置
  const today = serverDate(t);
  if (row.steal_reset_date !== today) {
    row.steal_used = 0;
    row.steal_reset_date = today;
    changed = true;
  }

  return { row, changed, levelUp };
}

/** 将结算后的用户字段写回 user 表（在调用方事务内执行） */
export async function persistUser(env: Env, row: SettleUserRow): Promise<void> {
  await env.DB.prepare(
    `UPDATE user SET level=?, water=?, water_updated_at=?, steal_used=?, steal_reset_date=? WHERE id=?`,
  )
    .bind(row.level, row.water, row.water_updated_at, row.steal_used, row.steal_reset_date, row.id)
    .run();
}

// ---- 花盆懒结算 ----

export interface SlotRow {
  user_id: string;
  page: number;
  slot: number;
  seed_id: string | null;
  stage: number;
  harvest_cycle: number;
  water_start_at: number | null;
  bud_ready_at: number | null;
  bloom_ready_at: number | null;
}

/**
 * 花盆阶段懒结算：stage=1 且 now>=bud_ready_at → 2；stage<3 且 now>=bloom_ready_at → 3。
 * 直接返回（可能已推进的）阶段；写接口应在事务内调用后按需写回。
 */
export function settleSlotStage(slot: SlotRow, t: number): number {
  if (slot.seed_id == null) return 0;
  let stage = slot.stage;
  if (stage === 1 && slot.bud_ready_at != null && t >= slot.bud_ready_at) stage = 2;
  if (stage === 2 && slot.bloom_ready_at != null && t >= slot.bloom_ready_at) stage = 3;
  return stage;
}

/** 花盆是否开放可采摘（stage=3 且轮数未满） */
export function isBloomable(slot: SlotRow, stage: number): boolean {
  return stage === 3 && slot.harvest_cycle < MAX_HARVEST_CYCLE;
}
