// ============================================================================
// 《花园小站》共享类型 —— 前端 / Worker 共用
// ============================================================================

// ---- 实体 ----

export interface User {
  id: string; // 8 位唯一 ID
  nickname: string;
  password_hash: string;
  is_admin: boolean;
  coin: number; // 可用积分
  total_earned: number; // 历史累计积分（决定等级，只增不减）
  level: number;
  water: number; // 水滴
  water_updated_at: number; // 上次水滴结算时间戳（ms）
  steal_used: number; // 今日已偷摘次数
  steal_reset_date: string; // 服务器日期 YYYY-MM-DD
  created_at: number;
  last_login_at: number;
}

/** 对外返回的用户信息（剔除敏感字段） */
export interface UserPublic {
  id: string;
  nickname: string;
  is_admin: boolean;
  coin: number;
  total_earned: number;
  level: number;
  water: number;
  created_at: number;
  last_login_at: number;
}

export type SeedStatus = 'active' | 'archived';

export interface Seed {
  id: string;
  name: string;
  icon_seed: string;
  icon_growing: string;
  icon_bud: string;
  icon_bloom: string;
  icon_flower_item: string;
  unlock_level: number;
  price: number; // 商店售价 coin
  harvest_coin: number; // 单次采摘产出积分
  harvest_exp: number; // 单次采摘产出经验（累计进 total_earned）
  grow_to_bud_ms: number; // 生长中持续时间
  bud_to_bloom_ms: number; // 花苞到开放持续时间
  sell_price: number; // 卖系统回收价
  description: string;
  status: SeedStatus;
}

export interface UserSeedUnlock {
  user_id: string;
  seed_id: string;
  unlocked_at: number;
}

export interface BagItem {
  instance_id: string;
  user_id: string;
  seed_id: string;
  can_trade: boolean; // 0/1
  locked_by: string | null; // shelf:entryId 或 null
  created_at: number;
}

export type GardenStage = 0 | 1 | 2 | 3; // 0种子 1生长中 2花苞 3开放

export interface GardenSlot {
  user_id: string;
  page: number;
  slot: number; // 0~8
  seed_id: string | null;
  stage: GardenStage;
  harvest_cycle: number; // 已采摘/偷摘轮数 0~3
  water_start_at: number | null;
  bud_ready_at: number | null;
  bloom_ready_at: number | null;
}

export interface GardenPageUnlock {
  user_id: string;
  page: number;
  unlocked_at: number;
}

export interface Friendship {
  user_a: string; // 排序后较小者
  user_b: string;
  created_at: number;
}

export type FriendRequestStatus = 'pending' | 'accepted' | 'rejected' | 'cancelled';

export interface FriendRequest {
  id: number; // 自增主键
  from_id: string;
  to_id: string;
  status: FriendRequestStatus;
  created_at: number;
  updated_at: number;
}

export type ShelfStatus = 'active' | 'removed';

export interface ShelfEntry {
  id: string;
  user_id: string;
  seed_id: string;
  unit_price: number;
  quantity: number;
  status: ShelfStatus;
  created_at: number;
}

export interface LevelConfigRow {
  level: number;
  total_earned_threshold: number;
  water_cap_bonus: number;
}

export interface GlobalConfigRow {
  key: string;
  value: string; // JSON 字符串
  updated_at: number;
  updated_by: string | null;
}

// ---- 视图聚合 ----

/** 花盆（含花种信息）视图 */
export interface GardenSlotView {
  page: number;
  slot: number;
  seed_id: string | null;
  seed_name: string | null;
  icon: string | null; // 当前阶段素材
  stage: GardenStage;
  harvest_cycle: number;
  remaining_ms: number; // 距下一阶段剩余毫秒，0 表示已就绪
  is_ready: boolean; // 是否已到可操作阶段
}

/** 仓库聚合条目 */
export interface BagAggregate {
  seed_id: string;
  seed_name: string;
  icon: string;
  quantity: number;
}

/** 仓库实例（展开） */
export interface BagInstanceView {
  instance_id: string;
  seed_id: string;
  seed_name: string;
  icon: string;
  can_trade: boolean;
  locked_by: string | null;
  created_at: number;
}

/** 花架条目视图 */
export interface ShelfEntryView {
  id: string;
  user_id: string;
  owner_nickname: string;
  seed_id: string;
  seed_name: string;
  icon: string;
  unit_price: number;
  quantity: number;
}

/** 好友条目视图 */
export interface FriendView {
  id: string;
  nickname: string;
  level: number;
}

/** 好友申请视图 */
export interface FriendRequestView {
  id: number;
  from_id: string;
  from_nickname: string;
  to_id: string;
  to_nickname: string;
  status: FriendRequestStatus;
  created_at: number;
}

/** 好友搜索关系态 */
export type FriendRelation = 'self' | 'friend' | 'pending_out' | 'pending_in' | 'none';

export interface FriendSearchResult {
  found: boolean;
  user: FriendView | null;
  relation: FriendRelation;
}

export interface FriendRequestsResult {
  incoming: FriendRequestView[];
  outgoing: FriendRequestView[];
}

// ---- 特效事件 ----

export type EffectType =
  | 'water_success'
  | 'water_fail'
  | 'harvest_success'
  | 'harvest_fail'
  | 'steal_success'
  | 'steal_fail'
  | 'cycle_end'
  | 'plant_success'
  | 'plant_batch_success'
  | 'harvest_batch_success'
  | 'uproot_success'
  | 'buy_seed_right_success'
  | 'shelf_list_success'
  | 'shelf_buy_success'
  | 'shelf_delist_success'
  | 'sell_system_success'
  | 'level_up'
  | 'unlock_page_success';

export interface EffectEvent {
  type: EffectType;
  payload?: Record<string, unknown>;
}

// ---- API 响应 ----

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'SYSTEM_BUSY'
  | 'IDEMPOTENT';

export interface ApiError {
  code: ApiErrorCode;
  message: string;
}

export interface ApiOk<T> {
  ok: true;
  data: T;
  effects?: EffectEvent[];
}

export interface ApiFail {
  ok: false;
  error: ApiError;
}

export type ApiResponse<T> = ApiOk<T> | ApiFail;

// ---- 认证 ----

export interface AuthResult {
  token: string;
  user: UserPublic;
}

export interface LoginRequest {
  id: string; // 玩家：用户 ID；管理员：管理员名称
  password: string;
}

// ---- 各接口数据 ----

export interface MeResult {
  user: UserPublic;
  unlocked_pages: number[];
  unlocked_seed_ids: string[];
}

export interface GardenPageView {
  page: number;
  unlocked: boolean;
  unlock_price: number;
  slots: GardenSlotView[];
}

export interface ShopItemView {
  seed_id: string;
  name: string;
  icon_bloom: string;
  price: number;
  unlock_level: number;
  description: string;
  state: 'locked' | 'buyable' | 'owned'; // 等级不足 / 可购买 / 已拥有
}

export interface AlbumItemView {
  seed_id: string;
  name: string;
  icon_bloom: string;
  description: string;
  unlocked: boolean;
}

export interface FriendPageView {
  user: { id: string; nickname: string; level: number };
  garden: GardenSlotView[]; // 9 格
  shelf: ShelfEntryView[];
}

export interface AdminPlayerRow {
  id: string;
  nickname: string;
  level: number;
  coin: number;
  total_earned: number;
  created_at: number;
  last_login_at: number;
}

// ---- 各写接口返回数据 ----

export interface PlantResult {
  page: number;
  slot: number;
  seed_id: string;
}

export interface PlantBatchResult {
  planted: number;
  seed_id: string | null;
}

export interface WaterResult {
  success: boolean;
  water: number;
}

export interface HarvestResult {
  success: boolean;
  coin: number;
  total_earned: number;
  harvest_cycle: number;
  cleared: boolean;
}

export interface HarvestBatchResult {
  harvested: number;
  failed: number;
  coin: number;
  exp: number;
}

export interface UprootResult {
  page: number;
  slot: number;
}

export interface UnlockPageResult {
  page: number;
  coin: number;
}

export interface BuySeedResult {
  seed_id: string;
  coin: number;
}

export interface SellSystemResult {
  sold: number;
  coin: number;
  total_earned: number;
}

export interface ShelfListResult {
  entry_id: string;
  quantity: number;
}

export interface ShelfBuyResult {
  entry_id: string;
  quantity: number;
  coin: number;
}

export interface ShelfDelistResult {
  entry_id: string;
  returned: number;
}

export interface FriendActionResult {
  id: number;
}

export interface FriendRespondResult {
  id: number;
  status: FriendRequestStatus;
}

export interface StealResult {
  success: boolean;
  coin: number;
  total_earned: number;
  steal_used: number;
}

export interface BagResult {
  aggregates: BagAggregate[];
  instances: BagInstanceView[];
}
