import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Env } from './env';
import { AppError } from './lib';
import { requireAdmin, requireAuth, type AppVariables } from './middleware';
import { adminRoutes } from './routes/admin';
import { albumRoutes } from './routes/album';
import { assetRoutes } from './routes/assets';
import { authRoutes } from './routes/auth';
import { bagRoutes } from './routes/bag';
import { friendRoutes } from './routes/friend';
import { gardenRoutes } from './routes/garden';
import { shelfRoutes } from './routes/shelf';
import { shopRoutes } from './routes/shop';

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

// CORS：认证走 Bearer token（非 cookie），允许所有来源即可；
// 5 人量级熟人游戏，安全风险可控。如需收紧可改为 c.env.FRONTEND_ORIGIN 白名单。
app.use(
  '*',
  cors({
    origin: (origin) => origin ?? '*',
    allowHeaders: ['Content-Type', 'Authorization'],
    allowMethods: ['GET', 'POST', 'PUT', 'OPTIONS'],
    maxAge: 86400,
  }),
);

// 健康检查
app.get('/health', (c) => c.json({ ok: true, service: 'garden-station-worker' }));

// 素材代理（无需鉴权）
app.route('/assets', assetRoutes);

// 认证（/register /login 公开，/me 需鉴权）
app.use('/auth/me', requireAuth);
app.route('/auth', authRoutes);

// 玩家业务接口（均需登录）
app.use('/garden', requireAuth);
app.route('/garden', gardenRoutes);
app.use('/shop', requireAuth);
app.route('/shop', shopRoutes);
app.use('/bag', requireAuth);
app.route('/bag', bagRoutes);
app.use('/shelf', requireAuth);
app.route('/shelf', shelfRoutes);
app.use('/friends', requireAuth);
app.route('/friends', friendRoutes);
app.use('/album', requireAuth);
app.route('/album', albumRoutes);

// 管理员接口（需登录 + is_admin）
app.use('/admin', requireAuth, requireAdmin);
app.route('/admin', adminRoutes);

// 统一错误处理
app.onError((err, c) => {
  if (err instanceof AppError) {
    return c.json({ ok: false, error: { code: err.code, message: err.message } }, err.status);
  }
  console.error('[worker:unhandled]', err);
  return c.json({ ok: false, error: { code: 'SYSTEM_BUSY', message: '服务器内部错误' } }, 500);
});

app.notFound((c) =>
  c.json({ ok: false, error: { code: 'NOT_FOUND', message: '接口不存在' } }, 404),
);

export default app;
