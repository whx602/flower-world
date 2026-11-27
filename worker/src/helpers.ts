import { resolveLevel } from '@garden/shared';
import type { ApiOk, EffectEvent, GardenSlotView, ShelfEntryView } from '@garden/shared';
import { STAGE } from '@garden/shared';
import type { Env } from './env';
import type { SeedRow, UserRow } from './types';
import { all, first, now } from './db';
import { persistUser, settleSlotStage, settleUser, type SlotRow } from './settle';
import { Err, withIdempotency } from './lib';
import { getLevelConfig } from './config';

/** 加载全部花种（含已下架，用于已种下花盆的展示） */
export async function seedMap(env: Env): Promise<Map<string, SeedRow>> {
  const rows = await all<SeedRow>(env.DB, 'SELECT * FROM seeds');
  return new Map(rows.map((s) => [s.id, s]));
}

/** 当前用户已解锁种植权列表（unlock_level 升序，同等级按购买时间升序） */
export async function getUnlockedSeedRows(env: Env, userId: string): Promise<SeedRow[]> {
  return all<SeedRow>(
    env.DB,
    `SELECT s.* FROM seeds s
     JOIN user_seed_unlock u ON u.seed_id = s.id
     WHERE u.user_id = ? AND s.status = 'active'
     ORDER BY s.unlock_level ASC, u.unlocked_at ASC, s.id ASC`,
    userId,
  );
}

/** 当前用户已解锁的页码（page1 恒为已解锁，无需存行） */
export async function getUnlockedPages(env: Env, userId: string): Promise<number[]> {
  const rows = await all<{ page: number }>(
    env.DB,
    'SELECT page FROM garden_page_unlock WHERE user_id = ?',
    userId,
  );
  const set = new Set<number>([1]);
  for (const r of rows) set.add(r.page);
  return [...set].sort((a, b) => a - b);
}

/** 是否为双向好友（排序去重存储） */
export async function isFriend(env: Env, a: string, b: string): Promise<boolean> {
  const [lo, hi] = a < b ? [a, b] : [b, a];
  const row = await first<{ x: number }>(
    env.DB,
    'SELECT 1 AS x FROM friendship WHERE user_a = ? AND user_b = ?',
    lo,
    hi,
  );
  return !!row;
}

/** 加载用户行并懒结算（等级→水滴→偷摘重置），变化即写回 */
export async function loadUserSettled(env: Env, userId: string): Promise<{
  user: UserRow;
  levelUp: boolean;
}> {
  const user = await first<UserRow>(env.DB, 'SELECT * FROM user WHERE id = ?', userId);
  if (!user) throw Err.notFound('用户不存在');
  const settled = await settleUser(env, user);
  if (settled.changed) await persistUser(env, settled.row);
  return { user: settled.row, levelUp: settled.levelUp };
}

/** 读取某页 9 个花盆（按 slot 升序，缺失行补空） */
export async function loadGardenSlots(env: Env, userId: string, page: number): Promise<SlotRow[]> {
  const rows = await all<SlotRow>(
    env.DB,
    'SELECT * FROM garden_slot WHERE user_id = ? AND page = ? ORDER BY slot ASC',
    userId,
    page,
  );
  const bySlot = new Map(rows.map((r) => [r.slot, r]));
  const out: SlotRow[] = [];
  for (let i = 0; i < 9; i++) {
    out.push(
      bySlot.get(i) ?? {
        user_id: userId,
        page,
        slot: i,
        seed_id: null,
        stage: 0,
        harvest_cycle: 0,
        water_start_at: null,
        bud_ready_at: null,
        bloom_ready_at: null,
      },
    );
  }
  return out;
}

/** 花盆 → 视图（懒结算 stage，计算剩余毫秒与就绪态） */
export function buildSlotView(slot: SlotRow, seeds: Map<string, SeedRow>, t: number): GardenSlotView {
  const stage = slot.seed_id == null ? STAGE.SEED : settleSlotStage(slot, t);
  let remaining = 0;
  if (stage === STAGE.GROWING && slot.bud_ready_at != null) remaining = Math.max(0, slot.bud_ready_at - t);
  else if (stage === STAGE.BUD && slot.bloom_ready_at != null) remaining = Math.max(0, slot.bloom_ready_at - t);
  const seed = slot.seed_id ? seeds.get(slot.seed_id) : undefined;
  const icons = seed
    ? [seed.icon_seed, seed.icon_growing, seed.icon_bud, seed.icon_bloom]
    : [null, null, null, null];
  return {
    page: slot.page,
    slot: slot.slot,
    seed_id: slot.seed_id,
    seed_name: seed?.name ?? null,
    icon: icons[stage] ?? null,
    stage,
    harvest_cycle: slot.harvest_cycle,
    remaining_ms: remaining,
    is_ready: stage === STAGE.BLOOM,
  };
}

/** 花架条目 → 视图（带卖家昵称与花种信息） */
export async function buildShelfViews(env: Env, entries: { id: string; user_id: string; seed_id: string; unit_price: number; quantity: number }[]): Promise<ShelfEntryView[]> {
  if (entries.length === 0) return [];
  const seeds = await seedMap(env);
  const nicknames = new Map<string, string>();
  const uniqUsers = [...new Set(entries.map((e) => e.user_id))];
  const users = await all<{ id: string; nickname: string }>(
    env.DB,
    `SELECT id, nickname FROM user WHERE id IN (${uniqUsers.map(() => '?').join(',')})`,
    ...uniqUsers,
  );
  for (const u of users) nicknames.set(u.id, u.nickname);
  return entries.map((e) => {
    const seed = seeds.get(e.seed_id);
    return {
      id: e.id,
      user_id: e.user_id,
      owner_nickname: nicknames.get(e.user_id) ?? '未知',
      seed_id: e.seed_id,
      seed_name: seed?.name ?? '未知',
      icon: seed?.icon_flower_item ?? '',
      unit_price: e.unit_price,
      quantity: e.quantity,
    };
  });
}

/** 追加 level_up 特效 */
export function pushLevelUp(effects: EffectEvent[], level: number): void {
  effects.push({ type: 'level_up', payload: { level } });
}

/** 收入结算：coin 与 total_earned 同步增加，并重算等级；返回是否晋级 */
export async function addEarning(
  env: Env,
  user: UserRow,
  coinDelta: number,
  earnedDelta: number,
): Promise<boolean> {
  user.coin += coinDelta;
  user.total_earned += earnedDelta;
  const levelConfig = await getLevelConfig(env);
  const newLevel = resolveLevel(user.total_earned, levelConfig);
  if (newLevel !== user.level) {
    user.level = newLevel;
    return true;
  }
  return false;
}

/** 纯消费 coin（不改变 total_earned 与等级） */
export function spendCoin(user: UserRow, amount: number): void {
  if (amount > user.coin) throw Err.validation('积分不足');
  user.coin -= amount;
}

/** 断言页码已解锁（page1 恒解锁） */
export async function assertPageUnlocked(env: Env, userId: string, page: number): Promise<void> {
  if (page <= 1) return;
  const row = await first<{ x: number }>(
    env.DB,
    'SELECT 1 AS x FROM garden_page_unlock WHERE user_id = ? AND page = ?',
    userId,
    page,
  );
  if (!row) throw Err.validation('该页花盆尚未解锁');
}

export { now };

/**
 * 幂等包装：client 传 request_id 时以 (request_id, user_id, action) 去重；
 * 未传则直接执行。业务函数须返回 ApiOk<T>（内部自行处理事务）。
 */
export async function runAction<T>(
  env: Env,
  userId: string,
  action: string,
  requestId: unknown,
  fn: () => Promise<ApiOk<T>>,
): Promise<ApiOk<T>> {
  if (typeof requestId === 'string' && requestId.length > 0 && requestId.length <= 100) {
    return withIdempotency(env.DB, requestId, userId, action, fn);
  }
  return fn();
}
