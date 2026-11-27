import type { Context, Next } from 'hono';
import type { Env } from './env';
import type { UserRow } from './types';
import { first } from './db';
import { verifyToken } from './auth';
import { Err } from './lib';

export interface AppVariables {
  user: UserRow;
  userId: string;
}

export type AppContext = Context<{ Bindings: Env; Variables: AppVariables }>;

/** 提取 Bearer token 并校验，加载用户挂到上下文 */
export async function requireAuth(c: AppContext, next: Next): Promise<void> {
  const header = c.req.header('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) throw Err.unauthorized();
  const payload = await verifyToken(c.env.JWT_SECRET, token);
  if (!payload || typeof payload.sub !== 'string') throw Err.unauthorized();
  const user = await first<UserRow>(c.env.DB, 'SELECT * FROM user WHERE id = ?', payload.sub);
  if (!user) throw Err.unauthorized();
  c.set('user', user);
  c.set('userId', user.id);
  await next();
}

/** 仅管理员可用 */
export async function requireAdmin(c: AppContext, next: Next): Promise<void> {
  const user = c.get('user');
  if (!user || user.is_admin !== 1) throw Err.forbidden();
  await next();
}
