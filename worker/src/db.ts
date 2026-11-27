/**
 * D1 访问辅助。
 * 事务策略：SQLite 通过 `BEGIN IMMEDIATE` 在写事务开始时即取得写锁，
 * 串行化所有写操作 —— 等价满足需求文档「SELECT ... FOR UPDATE 行锁」的并发语义
 * （SQLite 无行级锁，写事务整体串行；5 人量级完全够用）。故不使用 FOR UPDATE 语法。
 */

/** 在单一写事务中执行 fn；失败自动回滚。 */
export async function withTx<T>(db: D1Database, fn: () => Promise<T>): Promise<T> {
  await db.exec('BEGIN IMMEDIATE');
  try {
    const result = await fn();
    await db.exec('COMMIT');
    return result;
  } catch (e) {
    try {
      await db.exec('ROLLBACK');
    } catch (_) {
      /* 忽略回滚失败 */
    }
    throw e;
  }
}

export async function first<T>(db: D1Database, sql: string, ...params: unknown[]): Promise<T | null> {
  return db.prepare(sql).bind(...params).first<T>();
}

export async function all<T>(db: D1Database, sql: string, ...params: unknown[]): Promise<T[]> {
  const res = await db.prepare(sql).bind(...params).all<T>();
  return res.results ?? [];
}

export async function run(db: D1Database, sql: string, ...params: unknown[]): Promise<D1Result> {
  return db.prepare(sql).bind(...params).run();
}

export const now = (): number => Date.now();
