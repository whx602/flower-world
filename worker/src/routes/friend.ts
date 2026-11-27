import { Hono } from 'hono';
import {
  FRIEND_STATUS,
  MAX_HARVEST_CYCLE,
  STAGE,
  type EffectEvent,
  type FriendPageView,
  type FriendRelation,
  type FriendRequestView,
  type FriendRequestsResult,
  type FriendRespondResult,
  type FriendSearchResult,
  type FriendView,
  type StealResult,
} from '@garden/shared';
import type { AppContext } from '../middleware';
import { all, first, now, run, withTx } from '../db';
import type { FriendRequestRow, SeedRow, UserRow } from '../types';
import { Err, asNonNegInt, ok } from '../lib';
import { getReapplyCooldown, getStealDailyLimit } from '../config';
import {
  addEarning,
  buildShelfViews,
  buildSlotView,
  isFriend,
  loadGardenSlots,
  loadUserSettled,
  pushLevelUp,
  runAction,
  seedMap,
} from '../helpers';
import { persistUser, settleSlotStage, type SlotRow } from '../settle';

// ---- 工具 ----

async function toRequestView(env: import('../env').Env, row: FriendRequestRow): Promise<FriendRequestView> {
  const nicknames = new Map<string, string>();
  const users = await all<{ id: string; nickname: string }>(
    env.DB,
    'SELECT id, nickname FROM user WHERE id IN (?, ?)',
    row.from_id,
    row.to_id,
  );
  for (const u of users) nicknames.set(u.id, u.nickname);
  return {
    id: row.id,
    from_id: row.from_id,
    from_nickname: nicknames.get(row.from_id) ?? '未知',
    to_id: row.to_id,
    to_nickname: nicknames.get(row.to_id) ?? '未知',
    status: row.status as FriendRequestView['status'],
    created_at: row.created_at,
  };
}

/** 计算与目标用户的当前关系 */
async function relation(env: import('../env').Env, me: string, target: string): Promise<FriendRelation> {
  if (me === target) return 'self';
  if (await isFriend(env, me, target)) return 'friend';
  const pending = await first<FriendRequestRow>(
    env.DB,
    `SELECT * FROM friend_request
     WHERE status = 'pending' AND ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))
     LIMIT 1`,
    me,
    target,
    target,
    me,
  );
  if (pending) return pending.from_id === me ? 'pending_out' : 'pending_in';
  return 'none';
}

export const friendRoutes = new Hono<{ Bindings: import('../env').Env; Variables: import('../middleware').AppVariables }>();

// ---- 好友搜索 ----
friendRoutes.get('/search', async (c: AppContext) => {
  const me = c.get('userId');
  const q = (c.req.query('q') ?? '').trim();
  if (!q) throw Err.validation('请输入要搜索的用户 ID');
  const target = await first<UserRow>(c.env.DB, 'SELECT * FROM user WHERE id = ? AND is_admin = 0', q);
  if (!target) {
    const data: FriendSearchResult = { found: false, user: null, relation: 'none' };
    return c.json(ok(data));
  }
  const rel = await relation(c.env, me, target.id);
  const data: FriendSearchResult = {
    found: true,
    user: { id: target.id, nickname: target.nickname, level: target.level },
    relation: rel,
  };
  return c.json(ok(data));
});

// ---- 好友列表 ----
friendRoutes.get('/', async (c: AppContext) => {
  const me = c.get('userId');
  const rows = await all<{ id: string; nickname: string; level: number }>(
    c.env.DB,
    `SELECT u.id, u.nickname, u.level
     FROM friendship f
     JOIN user u ON u.id = CASE WHEN f.user_a = ? THEN f.user_b ELSE f.user_a END
     WHERE f.user_a = ? OR f.user_b = ?
     ORDER BY u.nickname ASC`,
    me,
    me,
    me,
  );
  const data: FriendView[] = rows.map((r) => ({ id: r.id, nickname: r.nickname, level: r.level }));
  return c.json(ok(data));
});

// ---- 申请列表（收到的 + 发出的）----
friendRoutes.get('/requests', async (c: AppContext) => {
  const me = c.get('userId');
  const incoming = await all<FriendRequestRow>(
    c.env.DB,
    "SELECT * FROM friend_request WHERE to_id = ? AND status = 'pending' ORDER BY created_at DESC",
    me,
  );
  const outgoing = await all<FriendRequestRow>(
    c.env.DB,
    "SELECT * FROM friend_request WHERE from_id = ? AND status = 'pending' ORDER BY created_at DESC",
    me,
  );
  const data: FriendRequestsResult = {
    incoming: await Promise.all(incoming.map((r) => toRequestView(c.env, r))),
    outgoing: await Promise.all(outgoing.map((r) => toRequestView(c.env, r))),
  };
  return c.json(ok(data));
});

// ---- 发送好友申请 ----
friendRoutes.post('/request', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const toId = typeof body.to_id === 'string' ? body.to_id.trim() : '';
  if (!toId) throw Err.validation('请输入对方用户 ID');
  const me = c.get('userId');

  return c.json(
    await runAction<{ id: number }>(c.env, me, 'friend_request', body.request_id, async () =>
      withTx(c.env.DB, async () => {
        if (toId === me) throw Err.validation('不能添加自己为好友');
        const target = await first<UserRow>(c.env.DB, 'SELECT * FROM user WHERE id = ? AND is_admin = 0', toId);
        if (!target) throw Err.notFound('用户不存在');

        const rel = await relation(c.env, me, toId);
        if (rel === 'friend') throw Err.validation('你们已经是好友');
        if (rel === 'pending_out') throw Err.validation('已申请，等待处理');
        if (rel === 'pending_in') throw Err.validation('对方已向你发出申请，请直接同意');

        // 被拒后重新申请的冷却
        const cooldown = await getReapplyCooldown(c.env);
        const lastRejected = await first<FriendRequestRow>(
          c.env.DB,
          "SELECT * FROM friend_request WHERE from_id = ? AND to_id = ? AND status = 'rejected' ORDER BY updated_at DESC LIMIT 1",
          me,
          toId,
        );
        if (lastRejected && now() - lastRejected.updated_at < cooldown) {
          throw Err.validation('对方拒绝了你的申请，请稍后再试');
        }

        const t = now();
        const res = await run(
          c.env.DB,
          `INSERT INTO friend_request (from_id, to_id, status, created_at, updated_at)
           VALUES (?, ?, 'pending', ?, ?)`,
          me,
          toId,
          t,
          t,
        );
        return ok<{ id: number }>({ id: Number(res.meta.last_row_id) });
      }),
    ),
  );
});

// ---- 同意 / 拒绝申请 ----
friendRoutes.post('/respond', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const reqId = asNonNegInt(body.id, '申请编号');
  const action = body.action === 'accept' ? 'accept' : body.action === 'reject' ? 'reject' : '';
  if (!action) throw Err.validation('action 必须是 accept 或 reject');
  const me = c.get('userId');

  return c.json(
    await runAction<FriendRespondResult>(c.env, me, 'friend_respond', body.request_id, async () =>
      withTx(c.env.DB, async () => {
        const req = await first<FriendRequestRow>(c.env.DB, 'SELECT * FROM friend_request WHERE id = ?', reqId);
        if (!req) throw Err.notFound('申请不存在');
        if (req.status !== FRIEND_STATUS.PENDING) throw Err.validation('该申请已处理');
        if (req.to_id !== me) throw Err.validation('只有被申请人可以处理该申请');

        const t = now();
        if (action === 'accept') {
          const [lo, hi] = req.from_id < req.to_id ? [req.from_id, req.to_id] : [req.to_id, req.from_id];
          await run(c.env.DB, 'INSERT OR IGNORE INTO friendship (user_a, user_b, created_at) VALUES (?, ?, ?)', lo, hi, t);
          await run(c.env.DB, "UPDATE friend_request SET status = 'accepted', updated_at = ? WHERE id = ?", t, reqId);
        } else {
          await run(c.env.DB, "UPDATE friend_request SET status = 'rejected', updated_at = ? WHERE id = ?", t, reqId);
        }
        const status = action === 'accept' ? FRIEND_STATUS.ACCEPTED : FRIEND_STATUS.REJECTED;
        return ok<FriendRespondResult>({ id: reqId, status });
      }),
    ),
  );
});

// ---- 取消申请 ----
friendRoutes.post('/cancel', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const reqId = asNonNegInt(body.id, '申请编号');
  const me = c.get('userId');

  return c.json(
    await runAction<{ id: number }>(c.env, me, 'friend_cancel', body.request_id, async () =>
      withTx(c.env.DB, async () => {
        const req = await first<FriendRequestRow>(c.env.DB, 'SELECT * FROM friend_request WHERE id = ?', reqId);
        if (!req) throw Err.notFound('申请不存在');
        if (req.status !== FRIEND_STATUS.PENDING) throw Err.validation('该申请已处理');
        if (req.from_id !== me) throw Err.validation('只有申请人可以取消该申请');
        await run(c.env.DB, "UPDATE friend_request SET status = 'cancelled', updated_at = ? WHERE id = ?", now(), reqId);
        return ok<{ id: number }>({ id: reqId });
      }),
    ),
  );
});

// ---- 好友主页（对方花园 + 对方花架）----
friendRoutes.get('/:id', async (c: AppContext) => {
  const me = c.get('userId');
  const targetId = c.req.param('id');
  const target = await first<UserRow>(c.env.DB, 'SELECT * FROM user WHERE id = ? AND is_admin = 0', targetId);
  if (!target) throw Err.notFound('用户不存在');
  if (!(await isFriend(c.env, me, targetId))) throw Err.forbidden('仅互为好友可访问');

  const pageRaw = Number(c.req.query('page') ?? '1');
  const page = Number.isInteger(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
  const seeds = await seedMap(c.env);
  const slots = await loadGardenSlots(c.env, targetId, page);
  const t = now();
  const shelfEntries = await all<import('../types').ShelfEntryRow>(
    c.env.DB,
    "SELECT * FROM shelf_entry WHERE user_id = ? AND status = 'active' ORDER BY created_at DESC",
    targetId,
  );

  const data: FriendPageView = {
    user: { id: target.id, nickname: target.nickname, level: target.level },
    garden: slots.map((s) => buildSlotView(s, seeds, t)),
    shelf: await buildShelfViews(c.env, shelfEntries),
  };
  return c.json(ok(data));
});

// ---- 偷摘 ----
friendRoutes.post('/:id/steal', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const page = asNonNegInt(body.page, '页码');
  const slot = asNonNegInt(body.slot, '花盆编号');
  if (page < 1) throw Err.validation('页码必须 ≥ 1');
  if (slot > 8) throw Err.validation('花盆编号必须在 0~8 之间');
  const thiefId = c.get('userId');
  const ownerId = c.req.param('id');

  return c.json(
    await runAction<StealResult>(c.env, thiefId, 'steal', body.request_id, async () =>
      withTx(c.env.DB, async () => {
        const owner = await first<UserRow>(c.env.DB, 'SELECT * FROM user WHERE id = ? AND is_admin = 0', ownerId);
        if (!owner) throw Err.notFound('用户不存在');
        if (!(await isFriend(c.env, thiefId, ownerId))) throw Err.forbidden('仅互为好友可偷摘');

        const { user: thief } = await loadUserSettled(c.env, thiefId);
        const limit = await getStealDailyLimit(c.env);
        if (thief.steal_used >= limit) {
          return ok<StealResult>(
            { success: false, coin: thief.coin, total_earned: thief.total_earned, steal_used: thief.steal_used },
            [{ type: 'steal_fail' }],
          );
        }

        // 先扣次数（成功失败均消耗）
        thief.steal_used += 1;
        await persistUser(c.env, thief);

        const slotRow = await first<SlotRow>(
          c.env.DB,
          'SELECT * FROM garden_slot WHERE user_id = ? AND page = ? AND slot = ?',
          ownerId,
          page,
          slot,
        );
        const stage = slotRow ? settleSlotStage(slotRow, now()) : 0;
        const seedId = slotRow?.seed_id ?? null;
        if (!slotRow || seedId == null || stage !== STAGE.BLOOM || slotRow.harvest_cycle >= MAX_HARVEST_CYCLE) {
          // 校验失败：记录失败日志，次数已消耗
          await run(
            c.env.DB,
            `INSERT INTO log_steal (thief_id, owner_id, page, slot, seed_id, success, created_at, request_id)
             VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
            thiefId,
            ownerId,
            page,
            slot,
            seedId ?? '',
            now(),
            typeof body.request_id === 'string' ? body.request_id : '',
          );
          return ok<StealResult>(
            { success: false, coin: thief.coin, total_earned: thief.total_earned, steal_used: thief.steal_used },
            [{ type: 'steal_fail' }],
          );
        }

        const seed = await first<SeedRow>(c.env.DB, 'SELECT * FROM seeds WHERE id = ?', seedId);
        if (!seed) throw Err.notFound('花种不存在');

        // 产出结算给偷摘者（与采摘等价）
        slotRow.harvest_cycle += 1;
        const t = now();
        const cleared = slotRow.harvest_cycle >= MAX_HARVEST_CYCLE;
        if (cleared) {
          await run(
            c.env.DB,
            `UPDATE garden_slot SET seed_id = NULL, stage = 0, harvest_cycle = 0,
             water_start_at = NULL, bud_ready_at = NULL, bloom_ready_at = NULL
             WHERE user_id = ? AND page = ? AND slot = ?`,
            ownerId,
            page,
            slot,
          );
        } else {
          await run(
            c.env.DB,
            'UPDATE garden_slot SET stage = ?, harvest_cycle = ?, bloom_ready_at = ? WHERE user_id = ? AND page = ? AND slot = ?',
            STAGE.BUD,
            slotRow.harvest_cycle,
            t + seed.bud_to_bloom_ms,
            ownerId,
            page,
            slot,
          );
        }

        await run(
          c.env.DB,
          'INSERT INTO user_bag (instance_id, user_id, seed_id, can_trade, locked_by, created_at) VALUES (?, ?, ?, 1, NULL, ?)',
          crypto.randomUUID(),
          thiefId,
          seed.id,
          t,
        );
        const leveled = await addEarning(c.env, thief, seed.harvest_coin, seed.harvest_exp);
        await run(
          c.env.DB,
          'UPDATE user SET coin = ?, total_earned = ?, level = ? WHERE id = ?',
          thief.coin,
          thief.total_earned,
          thief.level,
          thiefId,
        );
        await run(
          c.env.DB,
          `INSERT INTO log_steal (thief_id, owner_id, page, slot, seed_id, success, created_at, request_id)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
          thiefId,
          ownerId,
          page,
          slot,
          seed.id,
          t,
          typeof body.request_id === 'string' ? body.request_id : '',
        );

        const effects: EffectEvent[] = [{ type: 'steal_success' }];
        if (cleared) effects.push({ type: 'cycle_end' });
        if (leveled) pushLevelUp(effects, thief.level);
        return ok<StealResult>(
          { success: true, coin: thief.coin, total_earned: thief.total_earned, steal_used: thief.steal_used },
          effects,
        );
      }),
    ),
  );
});
