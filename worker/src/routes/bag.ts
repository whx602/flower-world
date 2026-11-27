import { Hono } from 'hono';
import type { BagResult, SellSystemResult } from '@garden/shared';
import type { AppContext } from '../middleware';
import { all, now, run, withTx } from '../db';
import { Err, ok } from '../lib';
import { addEarning, loadUserSettled, runAction } from '../helpers';

interface BagRowJoined {
  instance_id: string;
  user_id: string;
  seed_id: string;
  can_trade: number;
  locked_by: string | null;
  created_at: number;
  name: string;
  icon_flower_item: string;
  sell_price: number;
}

export const bagRoutes = new Hono<{ Bindings: import('../env').Env; Variables: import('../middleware').AppVariables }>();

bagRoutes.get('/', async (c: AppContext) => {
  const userId = c.get('userId');
  const rows = await all<BagRowJoined>(
    c.env.DB,
    `SELECT b.*, s.name, s.icon_flower_item, s.sell_price
     FROM user_bag b JOIN seeds s ON s.id = b.seed_id
     WHERE b.user_id = ? ORDER BY b.created_at ASC`,
    userId,
  );
  const agg = new Map<string, { seed_id: string; seed_name: string; icon: string; quantity: number }>();
  for (const r of rows) {
    const a = agg.get(r.seed_id) ?? { seed_id: r.seed_id, seed_name: r.name, icon: r.icon_flower_item, quantity: 0 };
    a.quantity += 1;
    agg.set(r.seed_id, a);
  }
  const data: BagResult = {
    aggregates: [...agg.values()],
    instances: rows.map((r) => ({
      instance_id: r.instance_id,
      seed_id: r.seed_id,
      seed_name: r.name,
      icon: r.icon_flower_item,
      can_trade: r.can_trade === 1,
      locked_by: r.locked_by,
      created_at: r.created_at,
    })),
  };
  return c.json(ok(data));
});

bagRoutes.post('/sell', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const ids = Array.isArray(body.instance_ids)
    ? (body.instance_ids.filter((x: unknown) => typeof x === 'string') as string[])
    : [];
  if (ids.length === 0) throw Err.validation('请选择要出售的成品花');
  if (ids.length > 100) throw Err.validation('一次最多出售 100 件');
  const userId = c.get('userId');

  return c.json(
    await runAction<SellSystemResult>(c.env, userId, 'sell_system', body.request_id, async () =>
      withTx(c.env.DB, async () => {
        const { user } = await loadUserSettled(c.env, userId);
        const placeholders = ids.map(() => '?').join(',');
        const rows = await all<BagRowJoined>(
          c.env.DB,
          `SELECT b.*, s.name, s.icon_flower_item, s.sell_price
           FROM user_bag b JOIN seeds s ON s.id = b.seed_id
           WHERE b.instance_id IN (${placeholders})`,
          ...ids,
        );
        if (rows.length !== ids.length) throw Err.validation('部分成品花不存在或不属于你');
        for (const r of rows) {
          if (r.user_id !== userId) throw Err.validation('部分成品花不属于你');
          if (r.locked_by != null) throw Err.validation('部分成品花已上架锁定，无法出售');
        }
        let total = 0;
        const bySeed = new Map<string, { price: number; qty: number }>();
        for (const r of rows) {
          total += r.sell_price;
          const g = bySeed.get(r.seed_id) ?? { price: r.sell_price, qty: 0 };
          g.qty += 1;
          bySeed.set(r.seed_id, g);
        }
        await run(
          c.env.DB,
          `DELETE FROM user_bag WHERE instance_id IN (${placeholders}) AND user_id = ? AND locked_by IS NULL`,
          ...ids,
          userId,
        );
        const leveled = await addEarning(c.env, user, total, total);
        const t = now();
        for (const [seedId, g] of bySeed) {
          await run(
            c.env.DB,
            `INSERT INTO log_trade (buyer_id, seller_id, trade_type, seed_id, unit_price, quantity, coin_delta, created_at, request_id)
             VALUES ('system', ?, 'sell_system', ?, ?, ?, ?, ?, ?)`,
            user.id,
            seedId,
            g.price,
            g.qty,
            JSON.stringify({ user: total, system: -total }),
            t,
            typeof body.request_id === 'string' ? body.request_id : '',
          );
        }
        await run(
          c.env.DB,
          'UPDATE user SET coin = ?, total_earned = ?, level = ? WHERE id = ?',
          user.coin,
          user.total_earned,
          user.level,
          user.id,
        );
        const effects = [{ type: 'sell_system_success' as const }];
        if (leveled) effects.push({ type: 'level_up' as const, payload: { level: user.level } });
        return ok<SellSystemResult>({ sold: ids.length, coin: user.coin, total_earned: user.total_earned }, effects);
      }),
    ),
  );
});
