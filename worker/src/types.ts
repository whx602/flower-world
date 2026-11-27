// Worker 内部 DB 行类型（列名与 D1 表一致；INTEGER 布尔以 0/1 存储）

export interface UserRow {
  id: string;
  nickname: string;
  password_hash: string;
  is_admin: number; // 0/1
  coin: number;
  total_earned: number;
  level: number;
  water: number;
  water_updated_at: number;
  steal_used: number;
  steal_reset_date: string;
  created_at: number;
  last_login_at: number;
}

export interface SeedRow {
  id: string;
  name: string;
  icon_seed: string;
  icon_growing: string;
  icon_bud: string;
  icon_bloom: string;
  icon_flower_item: string;
  unlock_level: number;
  price: number;
  harvest_coin: number;
  harvest_exp: number;
  grow_to_bud_ms: number;
  bud_to_bloom_ms: number;
  sell_price: number;
  description: string;
  status: string;
}

export interface BagRow {
  instance_id: string;
  user_id: string;
  seed_id: string;
  can_trade: number; // 0/1
  locked_by: string | null;
  created_at: number;
}

export interface ShelfEntryRow {
  id: string;
  user_id: string;
  seed_id: string;
  unit_price: number;
  quantity: number;
  status: string;
  created_at: number;
}

export interface FriendRequestRow {
  id: number;
  from_id: string;
  to_id: string;
  status: string;
  created_at: number;
  updated_at: number;
}
