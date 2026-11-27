-- ============================================================================
-- 《花园小站》D1 初始建表迁移
-- 表结构与需求文档第十五章一致；时间戳均为 UTC 毫秒。
-- ============================================================================

-- 花种配置
CREATE TABLE IF NOT EXISTS seeds (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  icon_seed       TEXT NOT NULL,
  icon_growing    TEXT NOT NULL,
  icon_bud        TEXT NOT NULL,
  icon_bloom      TEXT NOT NULL,
  icon_flower_item TEXT NOT NULL,
  unlock_level    INTEGER NOT NULL DEFAULT 1,
  price           INTEGER NOT NULL DEFAULT 0,
  harvest_coin    INTEGER NOT NULL DEFAULT 0,
  harvest_exp     INTEGER NOT NULL DEFAULT 0,
  grow_to_bud_ms  INTEGER NOT NULL DEFAULT 900000,
  bud_to_bloom_ms INTEGER NOT NULL DEFAULT 900000,
  sell_price      INTEGER NOT NULL DEFAULT 0,
  description     TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'active'
);

-- 用户（玩家 + 管理员，管理员 is_admin=1）
CREATE TABLE IF NOT EXISTS user (
  id               TEXT PRIMARY KEY,
  nickname         TEXT NOT NULL,
  password_hash    TEXT NOT NULL,
  is_admin         INTEGER NOT NULL DEFAULT 0,
  coin             INTEGER NOT NULL DEFAULT 0,
  total_earned     INTEGER NOT NULL DEFAULT 0,
  level            INTEGER NOT NULL DEFAULT 1,
  water            INTEGER NOT NULL DEFAULT 20,
  water_updated_at INTEGER NOT NULL DEFAULT 0,
  steal_used       INTEGER NOT NULL DEFAULT 0,
  steal_reset_date TEXT NOT NULL DEFAULT '',
  created_at       INTEGER NOT NULL,
  last_login_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_nickname ON user(nickname);

-- 种植权 + 图鉴（同一张表）
CREATE TABLE IF NOT EXISTS user_seed_unlock (
  user_id     TEXT NOT NULL,
  seed_id     TEXT NOT NULL,
  unlocked_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, seed_id)
);
CREATE INDEX IF NOT EXISTS idx_usunlock_user ON user_seed_unlock(user_id);

-- 仓库成品花实例
CREATE TABLE IF NOT EXISTS user_bag (
  instance_id TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  seed_id     TEXT NOT NULL,
  can_trade   INTEGER NOT NULL DEFAULT 1,
  locked_by   TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bag_user ON user_bag(user_id, seed_id);
CREATE INDEX IF NOT EXISTS idx_bag_lock ON user_bag(locked_by);

-- 花园花盆
CREATE TABLE IF NOT EXISTS garden_slot (
  user_id         TEXT NOT NULL,
  page            INTEGER NOT NULL,
  slot            INTEGER NOT NULL,
  seed_id         TEXT,
  stage           INTEGER NOT NULL DEFAULT 0,
  harvest_cycle   INTEGER NOT NULL DEFAULT 0,
  water_start_at  INTEGER,
  bud_ready_at    INTEGER,
  bloom_ready_at  INTEGER,
  PRIMARY KEY (user_id, page, slot)
);

-- 花园分页解锁
CREATE TABLE IF NOT EXISTS garden_page_unlock (
  user_id     TEXT NOT NULL,
  page        INTEGER NOT NULL,
  unlocked_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, page)
);

-- 好友关系（排序去重存储）
CREATE TABLE IF NOT EXISTS friendship (
  user_a     TEXT NOT NULL,
  user_b     TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_a, user_b)
);
CREATE INDEX IF NOT EXISTS idx_friend_a ON friendship(user_a);
CREATE INDEX IF NOT EXISTS idx_friend_b ON friendship(user_b);

-- 好友申请
CREATE TABLE IF NOT EXISTS friend_request (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id    TEXT NOT NULL,
  to_id      TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_freq_to ON friend_request(to_id, status);
CREATE INDEX IF NOT EXISTS idx_freq_from ON friend_request(from_id, status);

-- 花架挂单
CREATE TABLE IF NOT EXISTS shelf_entry (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  seed_id    TEXT NOT NULL,
  unit_price INTEGER NOT NULL,
  quantity   INTEGER NOT NULL DEFAULT 0,
  status     TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shelf_user ON shelf_entry(user_id, status);

-- 花架挂单实例明细
CREATE TABLE IF NOT EXISTS shelf_item (
  entry_id        TEXT NOT NULL,
  bag_instance_id TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'active',
  PRIMARY KEY (entry_id, bag_instance_id)
);

-- 等级配置
CREATE TABLE IF NOT EXISTS level_config (
  level                  INTEGER PRIMARY KEY,
  total_earned_threshold INTEGER NOT NULL,
  water_cap_bonus        INTEGER NOT NULL
);

-- 全局参数
CREATE TABLE IF NOT EXISTS global_config (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT
);

-- 偷摘日志
CREATE TABLE IF NOT EXISTS log_steal (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  thief_id   TEXT NOT NULL,
  owner_id   TEXT NOT NULL,
  page       INTEGER NOT NULL,
  slot       INTEGER NOT NULL,
  seed_id    TEXT NOT NULL,
  success    INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  request_id TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_steal_owner ON log_steal(owner_id);

-- 交易日志（花架买卖 / 卖系统）
CREATE TABLE IF NOT EXISTS log_trade (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  buyer_id    TEXT NOT NULL,
  seller_id   TEXT NOT NULL,
  trade_type  TEXT NOT NULL, -- shelf_buy | sell_system
  seed_id     TEXT NOT NULL,
  unit_price  INTEGER NOT NULL,
  quantity    INTEGER NOT NULL,
  coin_delta  TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  request_id  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_trade_user ON log_trade(buyer_id);

-- 管理员操作日志
CREATE TABLE IF NOT EXISTS admin_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id   TEXT NOT NULL,
  action     TEXT NOT NULL,
  target     TEXT,
  old_value  TEXT,
  new_value  TEXT,
  created_at INTEGER NOT NULL
);

-- 幂等请求日志
CREATE TABLE IF NOT EXISTS request_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  action     TEXT NOT NULL,
  result     TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (request_id, user_id, action)
);
CREATE INDEX IF NOT EXISTS idx_reqlog_user ON request_log(user_id, action);

-- ============================================================================
-- 种子数据：全局参数 + 等级配置 + 默认花种
-- ============================================================================

INSERT OR IGNORE INTO global_config (key, value, updated_at, updated_by) VALUES
  ('page_unlock_price',         '[0,200,500,1000]', 0, NULL),
  ('water_recover_interval_ms', '300000',           0, NULL),
  ('water_base_cap',            '20',               0, NULL),
  ('water_cap_per_level',       '2',                0, NULL),
  ('water_max_cap',             '100',              0, NULL),
  ('steal_daily_limit',         '3',                0, NULL),
  ('max_shelf_entries',         '8',                0, NULL),
  ('reapply_cooldown_ms',       '86400000',         0, NULL);

INSERT OR IGNORE INTO level_config (level, total_earned_threshold, water_cap_bonus) VALUES
  (1, 0,    0),
  (2, 100,  2),
  (3, 300,  2),
  (4, 600,  2),
  (5, 1000, 4);

-- 默认 5 个花种（图标为 R2 对象键，素材上传见 deploy-guide.md）
INSERT OR IGNORE INTO seeds
  (id, name, icon_seed, icon_growing, icon_bud, icon_bloom, icon_flower_item,
   unlock_level, price, harvest_coin, harvest_exp, grow_to_bud_ms, bud_to_bloom_ms, sell_price, description, status)
VALUES
  ('rose',      '玫瑰',   'flowers/rose/seed.png', 'flowers/rose/growing.png', 'flowers/rose/bud.png', 'flowers/rose/bloom.png', 'flowers/rose/item.png',
   1, 50,   20,  15,  900000, 900000, 10,  '经典红玫瑰，象征热烈的爱。', 'active'),
  ('tulip',     '郁金香', 'flowers/tulip/seed.png', 'flowers/tulip/growing.png', 'flowers/tulip/bud.png', 'flowers/tulip/bloom.png', 'flowers/tulip/item.png',
   2, 120,  45,  35,  900000, 900000, 22,  '优雅的郁金香，亭亭玉立。', 'active'),
  ('sunflower', '向日葵', 'flowers/sunflower/seed.png', 'flowers/sunflower/growing.png', 'flowers/sunflower/bud.png', 'flowers/sunflower/bloom.png', 'flowers/sunflower/item.png',
   3, 260,  90,  70,  900000, 900000, 45,  '永远追逐阳光的向日葵。', 'active'),
  ('lily',      '百合',   'flowers/lily/seed.png', 'flowers/lily/growing.png', 'flowers/lily/bud.png', 'flowers/lily/bloom.png', 'flowers/lily/item.png',
   4, 500,  160, 120, 900000, 900000, 80,  '清新高洁的百合花。', 'active'),
  ('orchid',    '兰花',   'flowers/orchid/seed.png', 'flowers/orchid/growing.png', 'flowers/orchid/bud.png', 'flowers/orchid/bloom.png', 'flowers/orchid/item.png',
   5, 1000, 320, 240, 900000, 900000, 160, '珍稀的兰花，王者之香。', 'active');
