import { Hono } from 'hono';
import type { AuthResult, MeResult, UserPublic } from '@garden/shared';
import type { AppContext } from '../middleware';
import { hashPassword, signToken, verifyPassword } from '../auth';
import { generateUserId } from '../id';
import { first, now, run } from '../db';
import type { UserRow } from '../types';
import { Err, asNonEmptyString, ok } from '../lib';
import { getUnlockedPages, getUnlockedSeedRows } from '../helpers';
import { serverDate } from '../settle';

/**
 * 新用户初始 coin（积分）。需求文档未指定初始余额，为让新玩家可购买首个
 * 花种（rose 售价 50）而设，可随时调整；改这里即可，无需动前端。
 */
const STARTING_COIN = 100;

const PASSWORD_MIN = 6;
const PASSWORD_MAX = 72;
const NICKNAME_MAX = 20;

function toUserPublic(u: UserRow): UserPublic {
  return {
    id: u.id,
    nickname: u.nickname,
    is_admin: u.is_admin === 1,
    coin: u.coin,
    total_earned: u.total_earned,
    level: u.level,
    water: u.water,
    created_at: u.created_at,
    last_login_at: u.last_login_at,
  };
}

async function getInitialWater(c: AppContext): Promise<number> {
  const row = await first<{ value: string }>(
    c.env.DB,
    "SELECT value FROM global_config WHERE key = 'water_base_cap'",
  );
  return Number(row?.value) || 20;
}

export const authRoutes = new Hono<{ Bindings: import('../env').Env; Variables: import('../middleware').AppVariables }>();

authRoutes.post('/register', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const nickname = asNonEmptyString(body.nickname, '昵称');
  const password = asNonEmptyString(body.password, '密码');
  if (nickname.length > NICKNAME_MAX) throw Err.validation(`昵称最多 ${NICKNAME_MAX} 个字符`);
  if (password.length < PASSWORD_MIN) throw Err.validation(`密码至少 ${PASSWORD_MIN} 位`);
  if (password.length > PASSWORD_MAX) throw Err.validation(`密码最多 ${PASSWORD_MAX} 位`);

  const hash = await hashPassword(password);
  const t = now();
  const initialWater = await getInitialWater(c);

  let user: UserRow | null = null;
  for (let attempt = 0; attempt < 5 && !user; attempt++) {
    const id = generateUserId();
    const res = await run(
      c.env.DB,
      `INSERT INTO user (id, nickname, password_hash, is_admin, coin, total_earned, level, water,
        water_updated_at, steal_used, steal_reset_date, created_at, last_login_at)
       VALUES (?, ?, ?, 0, ?, 0, 1, ?, ?, 0, ?, ?, ?)`,
      id,
      nickname,
      hash,
      STARTING_COIN,
      initialWater,
      t,
      serverDate(t),
      t,
      t,
    );
    if (res.meta.changes > 0) {
      user = await first<UserRow>(c.env.DB, 'SELECT * FROM user WHERE id = ?', id);
    }
  }
  if (!user) throw Err.busy('系统繁忙，请重试');

  const token = await signToken(c.env.JWT_SECRET, { sub: user.id, is_admin: false });
  const data: AuthResult = { token, user: toUserPublic(user) };
  return c.json(ok(data));
});

authRoutes.post('/login', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const id = asNonEmptyString(body.id, '账号');
  const password = asNonEmptyString(body.password, '密码');

  const user = await first<UserRow>(c.env.DB, 'SELECT * FROM user WHERE id = ?', id);
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    throw Err.unauthorized('账号或密码错误');
  }
  const t = now();
  await run(c.env.DB, 'UPDATE user SET last_login_at = ? WHERE id = ?', t, user.id);
  user.last_login_at = t;
  const token = await signToken(c.env.JWT_SECRET, { sub: user.id, is_admin: user.is_admin === 1 });
  const data: AuthResult = { token, user: toUserPublic(user) };
  return c.json(ok(data));
});

authRoutes.get('/me', async (c: AppContext) => {
  const user = c.get('user');
  const [pages, seeds] = await Promise.all([
    getUnlockedPages(c.env, user.id),
    getUnlockedSeedRows(c.env, user.id),
  ]);
  const data: MeResult = {
    user: toUserPublic(user),
    unlocked_pages: pages,
    unlocked_seed_ids: seeds.map((s) => s.id),
  };
  return c.json(ok(data));
});
