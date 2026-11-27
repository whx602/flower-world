import type { ApiErrorCode, ApiOk, EffectEvent } from '@garden/shared';
import { now } from './db';

/** 业务错误：携带错误码 + HTTP 状态码 */
export class AppError extends Error {
  constructor(
    public readonly code: ApiErrorCode,
    message: string,
    public readonly status: number = 400,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const Err = {
  unauthorized: (m = '未登录或登录已过期') => new AppError('UNAUTHORIZED', m, 401),
  forbidden: (m = '无权限执行此操作') => new AppError('FORBIDDEN', m, 403),
  validation: (m = '参数不合法') => new AppError('VALIDATION', m, 400),
  notFound: (m = '资源不存在') => new AppError('NOT_FOUND', m, 404),
  conflict: (m = '操作冲突，请刷新后重试') => new AppError('CONFLICT', m, 409),
  busy: (m = '系统繁忙，请重试') => new AppError('SYSTEM_BUSY', m, 503),
};

export function ok<T>(data: T, effects?: EffectEvent[]): ApiOk<T> {
  return effects && effects.length > 0 ? { ok: true, data, effects } : { ok: true, data };
}

// ---- 校验辅助 ----

export function isNonNegInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

export function isPosInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v > 0;
}

export function asNonNegInt(v: unknown, name: string): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!isNonNegInt(n)) throw Err.validation(`${name} 必须为非负整数`);
  return n;
}

export function asPosInt(v: unknown, name: string): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!isPosInt(n)) throw Err.validation(`${name} 必须为正整数`);
  return n;
}

export function asNonEmptyString(v: unknown, name: string): string {
  if (typeof v !== 'string' || v.trim().length === 0) throw Err.validation(`${name} 不能为空`);
  return v.trim();
}

// ---- 幂等 ----

/**
 * 幂等包装：以 request_id + user_id + action 唯一约束去重。
 * 先插入占位行（空 result 表示处理中），抢到即执行业务，结束后回写结果；
 * 未抢到则返回首次结果，若仍在处理中则返回冲突。
 */
export async function withIdempotency<T>(
  db: D1Database,
  requestId: string,
  userId: string,
  action: string,
  fn: () => Promise<ApiOk<T>>,
): Promise<ApiOk<T>> {
  const row = () =>
    db
      .prepare('SELECT result FROM request_log WHERE request_id=? AND user_id=? AND action=?')
      .bind(requestId, userId, action)
      .first<{ result: string }>();

  const existing = await row();
  if (existing && existing.result) {
    try {
      return JSON.parse(existing.result) as ApiOk<T>;
    } catch {
      return ok(JSON.parse(existing.result) as T);
    }
  }

  const ins = await db
    .prepare(
      'INSERT OR IGNORE INTO request_log (request_id, user_id, action, result, created_at) VALUES (?, ?, ?, ?, ?)',
    )
    .bind(requestId, userId, action, '', now())
    .run();

  if (ins.meta.changes === 0) {
    // 已有并发请求在处理或已完成
    const again = await row();
    if (again && again.result) {
      try {
        return JSON.parse(again.result) as ApiOk<T>;
      } catch {
        /* fallthrough */
      }
    }
    throw Err.conflict('相同请求正在处理中，请稍后');
  }

  try {
    const result = await fn();
    await db
      .prepare('UPDATE request_log SET result=? WHERE request_id=? AND user_id=? AND action=?')
      .bind(JSON.stringify(result), requestId, userId, action)
      .run();
    return result;
  } catch (e) {
    await db
      .prepare('DELETE FROM request_log WHERE request_id=? AND user_id=? AND action=?')
      .bind(requestId, userId, action)
      .run()
      .catch(() => undefined);
    throw e;
  }
}
