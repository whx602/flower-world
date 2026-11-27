import { Hono } from 'hono';
import type { Env } from '../env';

export const assetRoutes = new Hono<{ Bindings: Env }>();

// 素材代理：/assets/<R2 对象键> → R2 内容（icon 字段存相对键，前端拼 /assets/ 前缀）
assetRoutes.get('/*', async (c) => {
  const key = c.req.param('*') ?? '';
  if (!key) return c.notFound();
  const obj = await c.env.ASSETS.get(key);
  if (!obj) return c.notFound();
  const headers = new Headers();
  headers.set('Content-Type', obj.httpMetadata?.contentType ?? 'application/octet-stream');
  headers.set('Cache-Control', 'public, max-age=86400');
  headers.set('ETag', obj.httpEtag);
  return new Response(obj.body, { headers });
});
