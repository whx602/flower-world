import { Hono } from 'hono';
import type { BuySeedResult, ShopItemView } from '@garden/shared';
import type { AppContext } from '../middleware';
import { all, first, now, run, withTx } from '../db';
import type { SeedRow } from '../types';
import { Err, asNonEmptyString, ok } from '../lib';
import { loadUserSettled, runAction, spendCoin } from '../helpers';

export const shopRoutes = new Hono<{ Bindings: import('../env').Env; Variables: import('../middleware').AppVariables }>();

shopRoutes.get('/', async (c: AppContext) => {
  const { user } = await loadUserSettled(c.env, c.get('userId'));
  const seeds = await all<SeedRow>(c.env.DB, "SELECT * FROM seeds WHERE status = 'active' ORDER BY unlock_level ASC, id ASC");
  const unlocked = await all<{ seed_id: string }>(
    c.env.DB,
    'SELECT seed_id FROM user_seed_unlock WHERE user_id = ?',
    user.id,
  );
  const owned = new Set(unlocked.map((u) => u.seed_id));
  const data: ShopItemView[] = seeds.map((s) => ({
    seed_id: s.id,
    name: s.name,
    icon_bloom: s.icon_bloom,
    price: s.price,
    unlock_level: s.unlock_level,
    description: s.description,
    state: owned.has(s.id) ? 'owned' : user.level >= s.unlock_level ? 'buyable' : 'locked',
  }));
  return c.json(ok(data));
});

shopRoutes.post('/buy', async (c: AppContext) => {
  const body = await c.req.json().catch(() => ({}));
  const seedId = asNonEmptyString(body.seed_id, '花种');
  const userId = c.get('userId');

  return c.json(
    await runAction<BuySeedResult>(c.env, userId, 'buy_seed_right', body.request_id, async () =>
      withTx(c.env.DB, async () => {
        const { user } = await loadUserSettled(c.env, userId);
        const seed = await first<SeedRow>(c.env.DB, "SELECT * FROM seeds WHERE id = ? AND status = 'active'", seedId);
        if (!seed) throw Err.notFound('花种不存在或已下架');
        const owned = await first<{ x: number }>(
          c.env.DB,
          'SELECT 1 AS x FROM user_seed_unlock WHERE user_id = ? AND seed_id = ?',
          userId,
          seedId,
        );
        if (owned) throw Err.validation('已拥有该花种，不可重复购买');
        if (user.level < seed.unlock_level) throw Err.validation(`需要 ${seed.unlock_level} 级才能购买`);
        spendCoin(user, seed.price);
        await run(
          c.env.DB,
          'INSERT OR IGNORE INTO user_seed_unlock (user_id, seed_id, unlocked_at) VALUES (?, ?, ?)',
          userId,
          seedId,
          now(),
        );
        await run(c.env.DB, 'UPDATE user SET coin = ? WHERE id = ?', user.coin, user.id);
        return ok<BuySeedResult>({ seed_id: seedId, coin: user.coin }, [{ type: 'buy_seed_right_success' }]);
      }),
    ),
  );
});
