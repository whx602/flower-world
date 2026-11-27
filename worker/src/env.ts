// Worker 环境绑定
export interface Env {
  DB: D1Database;
  ASSETS: R2Bucket;
  JWT_SECRET: string;
  FRONTEND_ORIGIN?: string;
}

/** JWT 载荷 */
export interface JwtPayload {
  sub: string; // 用户 ID
  is_admin: boolean;
  [key: string]: unknown;
}
