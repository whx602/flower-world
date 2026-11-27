// ============================================================================
// 常量：枚举 / 字符集 / 配置键 / 默认值
// ============================================================================

// ---- 花盆阶段 ----
export const STAGE = {
  SEED: 0, // 种子（未浇水）
  GROWING: 1, // 生长中
  BUD: 2, // 花苞
  BLOOM: 3, // 开放
} as const;

export const STAGE_LABEL: Record<number, string> = {
  0: '种子',
  1: '生长中',
  2: '花苞',
  3: '开放',
};

/** 单盆最大可采摘/偷摘轮数 */
export const MAX_HARVEST_CYCLE = 3;

/** 单页花盆数 */
export const SLOTS_PER_PAGE = 9;

// ---- 用户 ID 字符集（去除易混淆 0/O/1/I/L，共 31 个字符）----
export const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ID_LENGTH = 8;

// ---- 好友申请状态机 ----
export const FRIEND_STATUS = {
  PENDING: 'pending',
  ACCEPTED: 'accepted',
  REJECTED: 'rejected',
  CANCELLED: 'cancelled',
} as const;

// ---- 花种 / 花架状态 ----
export const SEED_ACTIVE = 'active';
export const SEED_ARCHIVED = 'archived';
export const SHELF_ACTIVE = 'active';
export const SHELF_REMOVED = 'removed';

// ---- 全局配置键 ----
export const CONFIG_KEYS = {
  PAGE_UNLOCK_PRICE: 'page_unlock_price',
  WATER_RECOVER_INTERVAL_MS: 'water_recover_interval_ms',
  WATER_BASE_CAP: 'water_base_cap',
  WATER_CAP_PER_LEVEL: 'water_cap_per_level',
  WATER_MAX_CAP: 'water_max_cap',
  STEAL_DAILY_LIMIT: 'steal_daily_limit',
  MAX_SHELF_ENTRIES: 'max_shelf_entries',
  REAPPLY_COOLDOWN_MS: 'reapply_cooldown_ms',
} as const;

export type ConfigKey = (typeof CONFIG_KEYS)[keyof typeof CONFIG_KEYS];

/** 全局参数默认值（与需求文档 2.2 一致） */
export const CONFIG_DEFAULTS: Record<ConfigKey, string> = {
  page_unlock_price: JSON.stringify([0, 200, 500, 1000]),
  water_recover_interval_ms: '300000',
  water_base_cap: '20',
  water_cap_per_level: '2',
  water_max_cap: '100',
  steal_daily_limit: '3',
  max_shelf_entries: '8',
  reapply_cooldown_ms: '86400000',
};

/** 全局参数中文名与说明（管理员页展示用） */
export const CONFIG_META: Record<ConfigKey, { label: string; desc: string }> = {
  page_unlock_price: { label: '解锁每页花盆价格', desc: 'JSON 数组，index 为页码，page1 恒为 0' },
  water_recover_interval_ms: { label: '水滴恢复间隔(ms)', desc: '默认 300000（5 分钟）' },
  water_base_cap: { label: '水滴基础上限', desc: '默认 20' },
  water_cap_per_level: { label: '每级水滴上限加成', desc: '备用字段，当前公式不使用' },
  water_max_cap: { label: '水滴硬上限', desc: '默认 100，≥ 基础上限' },
  steal_daily_limit: { label: '每日偷摘次数上限', desc: '默认 3' },
  max_shelf_entries: { label: '单用户花架最大条目数', desc: '默认 8' },
  reapply_cooldown_ms: { label: '被拒后重新申请冷却(ms)', desc: '默认 86400000（24h）' },
};

// ---- 等级配置默认值（需求文档 13 章）----
export const LEVEL_CONFIG_DEFAULT = [
  { level: 1, total_earned_threshold: 0, water_cap_bonus: 0 },
  { level: 2, total_earned_threshold: 100, water_cap_bonus: 2 },
  { level: 3, total_earned_threshold: 300, water_cap_bonus: 2 },
  { level: 4, total_earned_threshold: 600, water_cap_bonus: 2 },
  { level: 5, total_earned_threshold: 1000, water_cap_bonus: 4 },
] as const;

// ---- 特效事件枚举 ----
export const EFFECT_TYPES = [
  'water_success',
  'water_fail',
  'harvest_success',
  'harvest_fail',
  'steal_success',
  'steal_fail',
  'cycle_end',
  'plant_success',
  'plant_batch_success',
  'harvest_batch_success',
  'uproot_success',
  'buy_seed_right_success',
  'shelf_list_success',
  'shelf_buy_success',
  'shelf_delist_success',
  'sell_system_success',
  'level_up',
  'unlock_page_success',
] as const;

// ---- 管理员动作（admin_log）----
export const ADMIN_ACTIONS = [
  'seed_create',
  'seed_edit',
  'seed_archive',
  'config_update',
  'level_config_update',
  'reset_password',
] as const;

// ---- 幂等键动作 ----
export const IDEMPOTENT_ACTIONS = [
  'register',
  'plant',
  'plant_batch',
  'water',
  'harvest',
  'harvest_batch',
  'uproot',
  'buy_seed_right',
  'sell_system',
  'shelf_list',
  'shelf_buy',
  'shelf_delist',
  'unlock_page',
  'friend_request',
  'friend_respond',
  'friend_cancel',
  'steal',
] as const;
