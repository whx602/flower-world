import { ID_ALPHABET, ID_LENGTH } from '@garden/shared';

/**
 * 生成 8 位唯一用户 ID（大写字母 + 数字，去除易混淆 0/O/1/I/L）。
 * 随机生成 → 由调用方以数据库唯一约束兜底，冲突重试最多 5 次。
 */
export function generateUserId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ID_LENGTH));
  let out = '';
  for (let i = 0; i < ID_LENGTH; i++) {
    out += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
  }
  return out;
}

/** 生成内部使用的唯一实例/挂单 ID */
export function generateUuid(): string {
  return crypto.randomUUID();
}
