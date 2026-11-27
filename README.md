# 花园小站 · Garden Station

一个 Cloudflare 全栈技术栈的**熟人社交种花小游戏**（5 人量级）。玩家注册获得唯一 8 位 ID，种花、浇水、采摘、偷好友的花、摆花架交易、收集图鉴，与好友在小花园里轻松互动。

## 技术栈

| 层 | 技术 |
| --- | --- |
| 前端 | React 18 · TypeScript · Vite · Zustand · Tailwind CSS |
| 后端 | Cloudflare Workers · Hono |
| 数据库 | Cloudflare D1（SQLite） |
| 素材存储 | Cloudflare R2 |
| 鉴权 | JWT（hono/jwt），密码 PBKDF2（Web Crypto，100000 次迭代 SHA-256） |
| 部署 | GitHub → Cloudflare Pages + Workers + D1 + R2 |

## 核心玩法

- **账号**：注册生成 8 位唯一 ID（去除 0/O/1/I/L 的 31 字符字母表），玩家按 ID 登录，管理员按特定名称登录（共用登录界面）。
- **花园**：3×3 花盆，多页解锁（第 1 页免费，其余按 `page_unlock_price` 花 coin 解锁）。花盆四阶段：种子 → 生长中 → 花苞 → 开放。
- **种植**：种植权即图鉴（`user_seed_unlock` 一张表）。一键种植/一键采集/浇水/铲除。
- **生长**：浇水耗 1 水滴激活生长，懒结算（读取时推进）。
- **数值**：`coin`（可花）、`total_earned`（只增，决定等级）、`water`（懒恢复）。
- **收获**：采摘得成品花实例 + coin + 经验；每株最多采/偷 3 轮（`harvest_cycle`），之后清盆。
- **偷摘**：双向好友才可偷，每日上限 `steal_daily_limit`（默认 3，懒重置），产出与采摘等价。
- **花架**：按花种+单价聚合挂单，FIFO 成交，好友间买卖（无抽成）。
- **仓库/图鉴**：仓库仅存成品花实例（可卖系统换 coin）；图鉴即已解锁花种。

## 项目结构

```
garden-station/
├── shared/       # 前后端共享类型/常量/纯函数
├── worker/       # 后端（Workers + Hono，原生 SQL + D1）
├── apps/web/     # 前端（Vite + React）
├── scripts/      # 占位图生成、R2 上传、管理员建号脚本
├── assets/       # 占位图输出目录
├── deploy-guide.md  # 完整部署指南（必读）
└── package.json
```

## 快速开始

```bash
pnpm install            # 安装依赖
pnpm db:migrate:local   # 本地 D1 建表
# 设置本地 JWT_SECRET（worker 目录）：npx wrangler secret put JWT_SECRET
pnpm gen:assets         # 生成占位图
node scripts/upload-assets.mjs --local   # 上传到本地 R2 模拟
node scripts/seed-admin.mjs --id admin --password 你的密码 --local  # 建管理员
pnpm dev                # 前端 5173 + 后端 8787
```

**完整部署到 Cloudflare 的步骤见 [deploy-guide.md](deploy-guide.md)。**

## 常用脚本

| 脚本 | 说明 |
| --- | --- |
| `pnpm dev` | 并行启动前端与后端 |
| `pnpm build` | 构建前端（`tsc --noEmit` + vite） |
| `pnpm typecheck` | 全包类型检查 |
| `pnpm db:migrate:local` / `db:migrate:remote` | 本地 / 线上 D1 迁移 |
| `pnpm deploy:worker` / `deploy:web` | 部署 Worker / 前端 |
| `pnpm gen:assets` | 生成默认花种占位图 |
| `pnpm upload:assets` | 上传占位图到线上 R2 |
| `pnpm seed:admin` | 创建/更新管理员账号（需带参数，见 deploy-guide） |

## 初始数值（可在管理后台调整）

- 新玩家初始 coin = 100（`worker/src/routes/auth.ts` 顶部 `STARTING_COIN` 常量）
- 默认花种：玫瑰(1级/50)、郁金香(2级/120)、向日葵(3级/260)、百合(4级/500)、兰花(5级/1000)
- 全局参数默认值见 `worker/migrations/0000_init.sql` 与 `shared/src/constants.ts`

## 说明

- 特效：接口返回 `effects` 数组，前端以 `console.log('[effect]', type, payload)` 占位，方便后续接入动画。
- 并发：写操作使用 `BEGIN IMMEDIATE` 事务 + `request_id` 幂等键（`request_log` 表），保证重复提交只生效一次。
- 密码：PBKDF2 100000 迭代 SHA-256，格式 `pbkdf2$iterations$salt$hash`，恒定时间比较。
