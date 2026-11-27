import { Hono } from 'hono';
import type { AlbumItemView } from '@garden/shared';
import type { AppContext } from '../middleware';
import { all } from '../db';
import { ok } from '../lib';

export const albumRoutes = new Hono<{ Bindings: import('../env').Env; Variables: import('../middleware').AppVariables }>();

// 图鉴：全部 active 花种，标记是否已点亮（数据源 user_seed_unlock）
albumRoutes.get('/', async (c: AppContext) => {
  const userId = c.get('userId');
  const seeds = await all<import('../types').SeedRow>(
    c.env.DB,
    "SELECT * FROM seeds WHERE status = 'active' ORDER BY unlock_level ASC, id ASC",
  );
  const unlocked = await all<{ seed_id: string }>(
    c.env.DB,
    'SELECT seed_id FROM user_seed_unlock WHERE user_id = ?',
    userId,
  );
  const unlockedSet = new Set(unlocked.map((u) => u.seed_id));
  const data: AlbumItemView[] = seeds.map((s) => ({
    seed_id: s.id,
    name: s.name,
    icon_bloom: s.icon_bloom,
    description: s.description,
    unlocked: unlockedSet.has(s.id),
  }));
  return c.json(ok(data));
});
