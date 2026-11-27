import { Hono } from 'hono';
import type { ShelfBuyResult, ShelfDelistResult, ShelfEntryView, ShelfListResult } from '@garden/shared';
import type { AppContext } from '../middleware';
import { all, first, now, run, withTx } from '../db';
import type { ShelfEntryRow } from '../types';
import { Err, asPosInt, ok } from '../lib';
import {
  addEarning,
  buildShelfViews,
  isFriend,
  loadUserSettled,
  pushLevelUp,
  runAction,
  spendCoin,
} from '../helpers';
import { getMaxShelfEntries } from '../config';
import type { EffectEvent } from '@garden/shared';

const lockKey = (entryId: string) => `shelf:${entryId}`;

export const shelfRoutes = new Hono<{ Bindings: import('../env').Env; Variables: import('../middleware').AppVariables }>();

// 我的花架
shelfRoutes.get('/me', async (c: AppContext) => {
  const userId = c.get('userId');
  const entries = await all<ShelfEntryRow>(
    c.env.DB,
    "SELECT * FROM shelf_entry WHERE user_id = ? AND status = 'active' ORDER BY created_at DESC",
    userId,
  );
  const data = await buildShelfViews(c.env, entries);
  return c.json(ok(data));
});

// 上架
shelfRoutes.post('/list', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const ids = Array.isArray(body.instance_ids)
    ? (body.instance_ids.filter((x: unknown) => typeof x === 'string') as string[])
    : [];
  if (ids.length === 0) throw Err.validation('请选择要上架的成品花');
  if (ids.length > 100) throw Err.validation('一次最多上架 100 件');
  const unitPrice = asPosInt(body.unit_price, '单价');
  const userId = c.get('userId');

  return c.json(
    await runAction<ShelfListResult>(c.env, userId, 'shelf_list', body.request_id, async () =>
      withTx(c.env.DB, async () => {
        const placeholders = ids.map(() => '?').join(',');
        const instances = await all<{ instance_id: string; seed_id: string; can_trade: number; locked_by: string | null }>(
          c.env.DB,
          `SELECT instance_id, user_id, seed_id, can_trade, locked_by FROM user_bag WHERE instance_id IN (${placeholders})`,
          ...ids,
        );
        if (instances.length !== ids.length) throw Err.validation('部分成品花不存在或不属于你');
        for (const it of instances) {
          if (it.user_id !== userId) throw Err.validation('部分成品花不属于你');
          if (it.can_trade !== 1) throw Err.validation('部分成品花不可上架交易');
          if (it.locked_by != null) throw Err.validation('部分成品花已被锁定');
        }
        const seedIds = new Set(instances.map((i) => i.seed_id));
        if (seedIds.size !== 1) throw Err.validation('只能同时上架同一种花');

        // 按“花种 + 单价”聚合：同种同价合并到已有条目
        const seedId = instances[0].seed_id;
        let entry = await first<ShelfEntryRow>(
          c.env.DB,
          "SELECT * FROM shelf_entry WHERE user_id = ? AND seed_id = ? AND unit_price = ? AND status = 'active'",
          userId,
          seedId,
          unitPrice,
        );

        if (entry) {
          const newQty = entry.quantity + instances.length;
          await run(c.env.DB, 'UPDATE shelf_entry SET quantity = ? WHERE id = ?', newQty, entry.id);
        } else {
          const maxEntries = await getMaxShelfEntries(c.env);
          const cnt = await first<{ c: number }>(
            c.env.DB,
            "SELECT COUNT(*) AS c FROM shelf_entry WHERE user_id = ? AND status = 'active'",
            userId,
          );
          if ((cnt?.c ?? 0) >= maxEntries) throw Err.validation(`花架最多 ${maxEntries} 个条目`);
          const entryId = crypto.randomUUID();
          await run(
            c.env.DB,
            `INSERT INTO shelf_entry (id, user_id, seed_id, unit_price, quantity, status, created_at)
             VALUES (?, ?, ?, ?, ?, 'active', ?)`,
            entryId,
            userId,
            seedId,
            unitPrice,
            instances.length,
            now(),
          );
          entry = {
            id: entryId,
            user_id: userId,
            seed_id: seedId,
            unit_price: unitPrice,
            quantity: instances.length,
            status: 'active',
            created_at: now(),
          };
        }

        const key = lockKey(entry.id);
        await run(
          c.env.DB,
          `UPDATE user_bag SET locked_by = ? WHERE instance_id IN (${placeholders})`,
          key,
          ...ids,
        );
        return ok<ShelfListResult>({ entry_id: entry.id, quantity: entry.quantity }, [{ type: 'shelf_list_success' }]);
      }),
    ),
  );
});

// 购买
shelfRoutes.post('/buy', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const entryId = typeof body.entry_id === 'string' ? body.entry_id.trim() : '';
  if (!entryId) throw Err.validation('请选择要购买的商品');
  const k = typeof body.quantity === 'undefined' ? 1 : asPosInt(body.quantity, '数量');
  const buyerId = c.get('userId');

  return c.json(
    await runAction<ShelfBuyResult>(c.env, buyerId, 'shelf_buy', body.request_id, async () =>
      withTx(c.env.DB, async () => {
        const entry = await first<ShelfEntryRow>(
          c.env.DB,
          "SELECT * FROM shelf_entry WHERE id = ? AND status = 'active'",
          entryId,
        );
        if (!entry) throw Err.notFound('商品不存在或已下架');
        if (entry.user_id === buyerId) throw Err.validation('不能购买自己上架的商品');
        if (entry.quantity < k) throw Err.validation('库存不足');
        if (!(await isFriend(c.env, buyerId, entry.user_id))) throw Err.validation('仅互为好友可购买');

        const { user: buyer } = await loadUserSettled(c.env, buyerId);
        const { user: seller } = await loadUserSettled(c.env, entry.user_id);
        const cost = entry.unit_price * k;
        spendCoin(buyer, cost);

        // FIFO：按实例创建时间取最早的 K 个
        const key = lockKey(entry.id);
        const items = await all<{ instance_id: string }>(
          c.env.DB,
          'SELECT instance_id FROM user_bag WHERE locked_by = ? ORDER BY created_at ASC LIMIT ?',
          key,
          k,
        );
        if (items.length < k) throw Err.validation('库存不足');
        const itemPlaceholders = items.map(() => '?').join(',');
        const itemIds = items.map((i) => i.instance_id);
        await run(
          c.env.DB,
          `UPDATE user_bag SET user_id = ?, can_trade = 0, locked_by = NULL WHERE instance_id IN (${itemPlaceholders})`,
          buyerId,
          ...itemIds,
        );

        const newQty = entry.quantity - k;
        if (newQty <= 0) {
          await run(c.env.DB, "UPDATE shelf_entry SET quantity = 0, status = 'removed' WHERE id = ?", entry.id);
          await run(c.env.DB, 'DELETE FROM shelf_item WHERE entry_id = ?', entry.id);
        } else {
          await run(c.env.DB, 'UPDATE shelf_entry SET quantity = ? WHERE id = ?', newQty, entry.id);
          await run(
            c.env.DB,
            `DELETE FROM shelf_item WHERE entry_id = ? AND bag_instance_id IN (${itemPlaceholders})`,
            entry.id,
            ...itemIds,
          );
        }

        const sellerLeveled = await addEarning(c.env, seller, cost, cost);
        await run(c.env.DB, 'UPDATE user SET coin = ? WHERE id = ?', buyer.coin, buyer.id);
        await run(
          c.env.DB,
          'UPDATE user SET coin = ?, total_earned = ?, level = ? WHERE id = ?',
          seller.coin,
          seller.total_earned,
          seller.level,
          seller.id,
        );
        await run(
          c.env.DB,
          `INSERT INTO log_trade (buyer_id, seller_id, trade_type, seed_id, unit_price, quantity, coin_delta, created_at, request_id)
           VALUES (?, ?, 'shelf_buy', ?, ?, ?, ?, ?, ?)`,
          buyerId,
          seller.id,
          entry.seed_id,
          entry.unit_price,
          k,
          JSON.stringify({ buyer: -cost, seller: cost }),
          now(),
          typeof body.request_id === 'string' ? body.request_id : '',
        );

        const effects: EffectEvent[] = [{ type: 'shelf_buy_success' }];
        if (sellerLeveled) pushLevelUp(effects, seller.level);
        return ok<ShelfBuyResult>({ entry_id: entry.id, quantity: k, coin: buyer.coin }, effects);
      }),
    ),
  );
});

// 下架
shelfRoutes.post('/delist', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const entryId = typeof body.entry_id === 'string' ? body.entry_id.trim() : '';
  if (!entryId) throw Err.validation('请选择要下架的条目');
  const userId = c.get('userId');

  return c.json(
    await runAction<ShelfDelistResult>(c.env, userId, 'shelf_delist', body.request_id, async () =>
      withTx(c.env.DB, async () => {
        const entry = await first<ShelfEntryRow>(
          c.env.DB,
          "SELECT * FROM shelf_entry WHERE id = ? AND status = 'active'",
          entryId,
        );
        if (!entry || entry.user_id !== userId) throw Err.notFound('条目不存在或已下架');
        const key = lockKey(entry.id);
        const returned = await run(c.env.DB, 'UPDATE user_bag SET locked_by = NULL WHERE locked_by = ?', key);
        await run(c.env.DB, 'DELETE FROM shelf_item WHERE entry_id = ?', entry.id);
        await run(c.env.DB, "UPDATE shelf_entry SET status = 'removed' WHERE id = ?", entry.id);
        return ok<ShelfDelistResult>(
          { entry_id: entry.id, returned: returned.meta.changes },
          [{ type: 'shelf_delist_success' }],
        );
      }),
    ),
  );
});
