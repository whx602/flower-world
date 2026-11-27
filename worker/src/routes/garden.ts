import { Hono } from 'hono';
import {
  MAX_HARVEST_CYCLE,
  STAGE,
  pageUnlockPrice,
  type EffectEvent,
  type GardenPageView,
  type HarvestBatchResult,
  type HarvestResult,
  type PlantBatchResult,
  type PlantResult,
  type UnlockPageResult,
  type UprootResult,
  type WaterResult,
} from '@garden/shared';
import type { AppContext } from '../middleware';
import { first, now, run, withTx } from '../db';
import type { SeedRow, UserRow } from '../types';
import { Err, asNonNegInt, ok } from '../lib';
import { getPageUnlockPrice } from '../config';
import {
  addEarning,
  assertPageUnlocked,
  buildSlotView,
  getUnlockedPages,
  getUnlockedSeedRows,
  loadGardenSlots,
  loadUserSettled,
  pushLevelUp,
  runAction,
  seedMap,
  spendCoin,
} from '../helpers';
import { settleSlotStage, type SlotRow } from '../settle';

function parseSlot(body: Record<string, unknown>): { page: number; slot: number } {
  const page = asNonNegInt(body.page, '页码');
  const slot = asNonNegInt(body.slot, '花盆编号');
  if (page < 1) throw Err.validation('页码必须 ≥ 1');
  if (slot > 8) throw Err.validation('花盆编号必须在 0~8 之间');
  return { page, slot };
}

async function getSlotRow(env: import('../env').Env, userId: string, page: number, slot: number): Promise<SlotRow | null> {
  return first<SlotRow>(
    env.DB,
    'SELECT * FROM garden_slot WHERE user_id = ? AND page = ? AND slot = ?',
    userId,
    page,
    slot,
  );
}

async function writeSlot(env: import('../env').Env, slot: SlotRow): Promise<void> {
  await run(
    env.DB,
    `UPDATE garden_slot
     SET seed_id = ?, stage = ?, harvest_cycle = ?, water_start_at = ?, bud_ready_at = ?, bloom_ready_at = ?
     WHERE user_id = ? AND page = ? AND slot = ?`,
    slot.seed_id,
    slot.stage,
    slot.harvest_cycle,
    slot.water_start_at,
    slot.bud_ready_at,
    slot.bloom_ready_at,
    slot.user_id,
    slot.page,
    slot.slot,
  );
}

async function plantInto(env: import('../env').Env, userId: string, page: number, slot: number, seedId: string): Promise<void> {
  const existing = await getSlotRow(env, userId, page, slot);
  if (existing && existing.seed_id != null) throw Err.conflict('该花盆已有花');
  await run(
    env.DB,
    `INSERT INTO garden_slot (user_id, page, slot, seed_id, stage, harvest_cycle, water_start_at, bud_ready_at, bloom_ready_at)
     VALUES (?, ?, ?, ?, 0, 0, NULL, NULL, NULL)
     ON CONFLICT(user_id, page, slot) DO UPDATE SET
       seed_id = excluded.seed_id, stage = 0, harvest_cycle = 0,
       water_start_at = NULL, bud_ready_at = NULL, bloom_ready_at = NULL`,
    userId,
    page,
    slot,
    seedId,
  );
}

async function assertSeedUnlocked(env: import('../env').Env, userId: string, seedId: string): Promise<SeedRow> {
  const seed = await first<SeedRow>(env.DB, "SELECT * FROM seeds WHERE id = ? AND status = 'active'", seedId);
  if (!seed) throw Err.notFound('花种不存在或已下架');
  const unlocked = await first<{ x: number }>(
    env.DB,
    'SELECT 1 AS x FROM user_seed_unlock WHERE user_id = ? AND seed_id = ?',
    userId,
    seedId,
  );
  if (!unlocked) throw Err.validation('尚未解锁该花种，请先到商店购买');
  return seed;
}

/** 执行单盆采摘（事务内调用），返回本轮产出与是否清空 */
async function harvestOne(
  env: import('../env').Env,
  user: UserRow,
  slot: SlotRow,
  seed: SeedRow,
): Promise<{ coin: number; exp: number; cleared: boolean }> {
  slot.harvest_cycle += 1;
  const t = now();
  const cleared = slot.harvest_cycle >= MAX_HARVEST_CYCLE;
  if (cleared) {
    slot.seed_id = null;
    slot.stage = STAGE.SEED;
    slot.harvest_cycle = 0;
    slot.water_start_at = null;
    slot.bud_ready_at = null;
    slot.bloom_ready_at = null;
  } else {
    slot.stage = STAGE.BUD;
    slot.bloom_ready_at = t + seed.bud_to_bloom_ms;
  }
  await writeSlot(env, slot);
  // 成品花实例入仓库
  await run(
    env.DB,
    'INSERT INTO user_bag (instance_id, user_id, seed_id, can_trade, locked_by, created_at) VALUES (?, ?, ?, 1, NULL, ?)',
    crypto.randomUUID(),
    user.id,
    seed.id,
    t,
  );
  await addEarning(env, user, seed.harvest_coin, seed.harvest_exp);
  return { coin: seed.harvest_coin, exp: seed.harvest_exp, cleared };
}

export const gardenRoutes = new Hono<{ Bindings: import('../env').Env; Variables: import('../middleware').AppVariables }>();

// 花园页视图
gardenRoutes.get('/', async (c: AppContext) => {
  const user = c.get('user');
  const pageRaw = Number(c.req.query('page') ?? '1');
  const page = Number.isInteger(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
  const prices = await getPageUnlockPrice(c.env);
  if (page > prices.length) throw Err.validation('页码超出范围');

  const unlockedPages = await getUnlockedPages(c.env, user.id);
  const unlocked = page === 1 || unlockedPages.includes(page);
  const slots = await loadGardenSlots(c.env, user.id, page);
  const seeds = await seedMap(c.env);
  const t = now();
  const data: GardenPageView = {
    page,
    unlocked,
    unlock_price: pageUnlockPrice(prices, page),
    slots: slots.map((s) => buildSlotView(s, seeds, t)),
  };
  return c.json(ok(data));
});

// 单盆种植
gardenRoutes.post('/plant', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const { page, slot } = parseSlot(body);
  const seedId = typeof body.seed_id === 'string' ? body.seed_id.trim() : '';
  if (!seedId) throw Err.validation('请选择要种植的花种');
  const userId = c.get('userId');

  return c.json(
    await runAction<PlantResult>(c.env, userId, 'plant', body.request_id, async () =>
      withTx(c.env.DB, async () => {
        await assertPageUnlocked(c.env, userId, page);
        await assertSeedUnlocked(c.env, userId, seedId);
        await plantInto(c.env, userId, page, slot, seedId);
        return ok({ page, slot, seed_id: seedId }, [{ type: 'plant_success' }]);
      }),
    ),
  );
});

// 一键种植
gardenRoutes.post('/plant_batch', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const pageRaw = Number(body.page ?? 1);
  const page = Number.isInteger(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
  const userId = c.get('userId');

  return c.json(
    await runAction<PlantBatchResult>(c.env, userId, 'plant_batch', body.request_id, async () =>
      withTx(c.env.DB, async () => {
        await assertPageUnlocked(c.env, userId, page);
        const unlocked = await getUnlockedSeedRows(c.env, userId);
        if (unlocked.length === 0) throw Err.validation('先去商店解锁花种');
        const seedId = unlocked[0].id;
        const slots = await loadGardenSlots(c.env, userId, page);
        let planted = 0;
        for (const s of slots) {
          if (s.seed_id == null) {
            await plantInto(c.env, userId, page, s.slot, seedId);
            planted++;
          }
        }
        return ok({ planted, seed_id: planted > 0 ? seedId : null }, [{ type: 'plant_batch_success' }]);
      }),
    ),
  );
});

// 浇水
gardenRoutes.post('/water', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const { page, slot } = parseSlot(body);
  const userId = c.get('userId');

  return c.json(
    await runAction<WaterResult>(c.env, userId, 'water', body.request_id, async () =>
      withTx(c.env.DB, async () => {
        const { user } = await loadUserSettled(c.env, userId);
        const row = await getSlotRow(c.env, userId, page, slot);
        if (!row || row.seed_id == null) throw Err.validation('该花盆为空');
        const stage = settleSlotStage(row, now());
        if (stage !== STAGE.SEED) throw Err.validation('该花盆无需浇水');
        if (user.water < 1) {
          return ok<WaterResult>({ success: false, water: user.water }, [{ type: 'water_fail' }]);
        }
        const seed = await first<SeedRow>(c.env.DB, 'SELECT * FROM seeds WHERE id = ?', row.seed_id);
        if (!seed) throw Err.notFound('花种不存在');
        user.water -= 1;
        const t = now();
        row.stage = STAGE.GROWING;
        row.water_start_at = t;
        row.bud_ready_at = t + seed.grow_to_bud_ms;
        row.bloom_ready_at = row.bud_ready_at + seed.bud_to_bloom_ms;
        await writeSlot(c.env, row);
        await run(c.env.DB, 'UPDATE user SET water = ?, water_updated_at = ? WHERE id = ?', user.water, user.water_updated_at, user.id);
        return ok<WaterResult>({ success: true, water: user.water }, [{ type: 'water_success' }]);
      }),
    ),
  );
});

// 采摘
gardenRoutes.post('/harvest', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const { page, slot } = parseSlot(body);
  const userId = c.get('userId');

  return c.json(
    await runAction<HarvestResult>(c.env, userId, 'harvest', body.request_id, async () =>
      withTx(c.env.DB, async () => {
        const { user, levelUp } = await loadUserSettled(c.env, userId);
        const row = await getSlotRow(c.env, userId, page, slot);
        if (!row || row.seed_id == null) throw Err.validation('该花盆为空');
        const stage = settleSlotStage(row, now());
        if (stage !== STAGE.BLOOM || row.harvest_cycle >= MAX_HARVEST_CYCLE) {
          return ok<HarvestResult>(
            { success: false, coin: user.coin, total_earned: user.total_earned, harvest_cycle: row.harvest_cycle, cleared: false },
            [{ type: 'harvest_fail' }],
          );
        }
        const seed = await first<SeedRow>(c.env.DB, 'SELECT * FROM seeds WHERE id = ?', row.seed_id);
        if (!seed) throw Err.notFound('花种不存在');
        const effects: EffectEvent[] = [{ type: 'harvest_success' }];
        const beforeLevel = user.level;
        const res = await harvestOne(c.env, user, row, seed);
        if (res.cleared) effects.push({ type: 'cycle_end' });
        if (levelUp || user.level > beforeLevel) pushLevelUp(effects, user.level);
        await run(
          c.env.DB,
          'UPDATE user SET coin = ?, total_earned = ?, level = ? WHERE id = ?',
          user.coin,
          user.total_earned,
          user.level,
          user.id,
        );
        return ok<HarvestResult>(
          { success: true, coin: user.coin, total_earned: user.total_earned, harvest_cycle: res.cleared ? 0 : row.harvest_cycle, cleared: res.cleared },
          effects,
        );
      }),
    ),
  );
});

// 一键采集
gardenRoutes.post('/harvest_batch', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const pageRaw = Number(body.page ?? 1);
  const page = Number.isInteger(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
  const userId = c.get('userId');

  return c.json(
    await runAction<HarvestBatchResult>(c.env, userId, 'harvest_batch', body.request_id, async () =>
      withTx(c.env.DB, async () => {
        const { user } = await loadUserSettled(c.env, userId);
        const slots = await loadGardenSlots(c.env, userId, page);
        const t = now();
        let harvested = 0;
        let failed = 0;
        let coin = 0;
        let exp = 0;
        for (const s of slots) {
          if (s.seed_id == null) continue;
          const stage = settleSlotStage(s, t);
          if (stage !== STAGE.BLOOM || s.harvest_cycle >= MAX_HARVEST_CYCLE) {
            failed++;
            continue;
          }
          const seed = await first<SeedRow>(c.env.DB, 'SELECT * FROM seeds WHERE id = ?', s.seed_id);
          if (!seed) {
            failed++;
            continue;
          }
          await harvestOne(c.env, user, s, seed);
          harvested++;
          coin += seed.harvest_coin;
          exp += seed.harvest_exp;
        }
        await run(
          c.env.DB,
          'UPDATE user SET coin = ?, total_earned = ?, level = ? WHERE id = ?',
          user.coin,
          user.total_earned,
          user.level,
          user.id,
        );
        return ok<HarvestBatchResult>({ harvested, failed, coin, exp }, [{ type: 'harvest_batch_success' }]);
      }),
    ),
  );
});

// 铲除
gardenRoutes.post('/uproot', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const { page, slot } = parseSlot(body);
  const userId = c.get('userId');

  return c.json(
    await runAction<UprootResult>(c.env, userId, 'uproot', body.request_id, async () =>
      withTx(c.env.DB, async () => {
        const row = await getSlotRow(c.env, userId, page, slot);
        if (!row || row.seed_id == null) throw Err.validation('该花盆为空');
        await run(
          c.env.DB,
          `UPDATE garden_slot SET seed_id = NULL, stage = 0, harvest_cycle = 0,
           water_start_at = NULL, bud_ready_at = NULL, bloom_ready_at = NULL
           WHERE user_id = ? AND page = ? AND slot = ?`,
          userId,
          page,
          slot,
        );
        return ok<UprootResult>({ page, slot }, [{ type: 'uproot_success' }]);
      }),
    ),
  );
});

// 解锁地块
gardenRoutes.post('/unlock_page', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const page = asNonNegInt(body.page, '页码');
  if (page <= 1) throw Err.validation('第 1 页无需解锁');
  const userId = c.get('userId');

  return c.json(
    await runAction<UnlockPageResult>(c.env, userId, 'unlock_page', body.request_id, async () =>
      withTx(c.env.DB, async () => {
        const { user } = await loadUserSettled(c.env, userId);
        const prices = await getPageUnlockPrice(c.env);
        if (page > prices.length) throw Err.validation('页码超出范围');
        const price = pageUnlockPrice(prices, page);
        const existing = await first<{ x: number }>(
          c.env.DB,
          'SELECT 1 AS x FROM garden_page_unlock WHERE user_id = ? AND page = ?',
          userId,
          page,
        );
        if (existing) throw Err.validation('该页已解锁');
        spendCoin(user, price);
        await run(
          c.env.DB,
          'INSERT INTO garden_page_unlock (user_id, page, unlocked_at) VALUES (?, ?, ?)',
          userId,
          page,
          now(),
        );
        await run(c.env.DB, 'UPDATE user SET coin = ? WHERE id = ?', user.coin, user.id);
        return ok<UnlockPageResult>({ page, coin: user.coin }, [{ type: 'unlock_page_success' }]);
      }),
    ),
  );
});
