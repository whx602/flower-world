# 《花园小站》部署指南

本指南带你从零把项目部署到 Cloudflare（Workers + D1 + R2 + Pages），并在本地跑起来。

> 技术栈：React 18 + TypeScript + Vite + Zustand + Tailwind（前端）/ Hono + Cloudflare Workers（后端）/ D1（SQLite）/ R2（素材）。密码 PBKDF2，鉴权 JWT（hono/jwt）。

---

## 0. 前置条件

| 项目 | 要求 |
| --- | --- |
| Node.js | ≥ 18（建议 20+） |
| pnpm | 9.x（`corepack enable` 后自动启用项目声明的 9.15.0） |
| Cloudflare 账号 | 免费版即可 |
| GitHub 账号 | 用于托管代码与自动部署（可选但推荐） |

安装依赖（在项目根目录 `garden-station` 下）：

```bash
pnpm install
```

登录 Cloudflare CLI（部署与 D1/R2 操作都需要）：

```bash
npx wrangler login
```

---

## 1. 项目结构

```
garden-station/
├── shared/                 # 前后端共享类型、常量、纯函数（@garden/shared）
├── worker/                 # 后端（Cloudflare Workers + Hono）
│   ├── migrations/0000_init.sql   # D1 建表 + 种子数据
│   ├── wrangler.toml              # Worker 配置（需填 D1 id）
│   └── src/routes/*               # auth/garden/shop/bag/shelf/friends/album/admin/assets
├── apps/web/               # 前端（Vite + React）
├── scripts/                # 工具脚本
│   ├── gen-placeholders.mjs   # 生成占位图
│   ├── upload-assets.mjs      # 上传占位图到 R2
│   └── seed-admin.mjs         # 创建管理员账号
└── assets/flowers/         # 占位图输出目录（生成后出现）
```

---

## 2. 本地开发（可选，先跑通）

本地用 Wrangler 模拟 D1/R2，无需真实云资源即可启动。

```bash
# 1. 初始化本地 D1 并应用迁移
pnpm db:migrate:local

# 2. 设置本地 JWT 密钥（dev 用，任意长随机串即可）
cd worker
npx wrangler secret put JWT_SECRET
# 交互输入一个长随机串（如 openssl rand -base64 48 的输出）
cd ..

# 3. 生成占位图并上传到本地 R2 模拟
pnpm gen:assets
node scripts/upload-assets.mjs --local

# 4. 创建本地管理员账号（写入本地 D1）
node scripts/seed-admin.mjs --id admin --password 你的密码 --local

# 5. 启动（前端 5173 + 后端 8787）
pnpm dev
```

浏览器打开 http://localhost:5173 即可。前端默认请求 `http://localhost:8787`（见 `apps/web/src/api.ts` 的 `API_BASE`），本地无需额外配置。

---

## 3. 创建线上资源（一次性）

### 3.1 创建 D1 数据库

```bash
cd worker
npx wrangler d1 create garden-db
cd ..
```

命令输出里有一行 `database_id = "xxxx-xxxx-xxxx"`，把它填进 `worker/wrangler.toml`：

```toml
[[d1_databases]]
binding = "DB"
database_name = "garden-db"
database_id = "把这里替换成你的 database_id"
```

### 3.2 创建 R2 桶

```bash
cd worker
npx wrangler r2 bucket create garden-assets
cd ..
```

`worker/wrangler.toml` 里已绑定 `bucket_name = "garden-assets"`，无需再改。

### 3.3 设置线上 JWT 密钥

```bash
cd worker
npx wrangler secret put JWT_SECRET
# 交互输入一个高熵随机串，务必记录保存
cd ..
```

> 生成随机串建议：`openssl rand -base64 48`（Windows PowerShell 可用 `node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"`）。

---

## 4. 初始化线上数据

```bash
# 1. 应用数据库迁移（建表 + 种子数据：默认花种/全局参数/等级配置）
pnpm db:migrate:remote

# 2. 生成并上传默认花种占位图到 R2
pnpm gen:assets
pnpm upload:assets

# 3. 创建管理员账号
node scripts/seed-admin.mjs --id admin --password 你的密码 --remote
```

> 管理员登录：在登录页「管理员登录」处用上面设置的 ID + 密码登录，即可进入「管理后台」Tab（花种管理 / 全局参数 / 玩家列表）。管理员账号不参与玩法数值。

---

## 5. 部署

### 5.1 部署后端 Worker

```bash
pnpm deploy:worker
```

部署成功后终端会输出 Worker 的访问地址，形如：

```
https://garden-station-worker.<你的子域>.workers.dev
```

记下这个地址，前端要用。

### 5.2 部署前端到 Pages

前端需要知道后端地址。在 `apps/web/` 下创建 `.env.production`：

```
VITE_API_BASE=https://garden-station-worker.<你的子域>.workers.dev
```

然后构建并部署：

```bash
# 方式 A：命令行直接部署（会生成一个 pages.dev 地址）
cd apps/web
npx wrangler pages deploy dist --project-name garden-station
cd ../..

# 方式 B：走 GitHub 自动部署（见第 6 节）
pnpm deploy:web   # 需先在 wrangler.toml / 命令行配置 Pages 项目名
```

> 方式 A 更直接：先 `pnpm build` 生成 `apps/web/dist`，再 `npx wrangler pages deploy`。部署后得到 `https://garden-station.pages.dev`（或自定义域名），这就是玩家访问入口。

---

## 6. GitHub 自动部署（可选，推荐）

把项目推送到 GitHub 后，用 GitHub Actions 实现「push 即部署」。

在仓库根目录创建 `.github/workflows/deploy.yml`：

```yaml
name: Deploy
on:
  push:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with:
          version: 9.15.0
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm build
      # 部署 Worker
      - name: Deploy Worker
        run: pnpm deploy:worker
        env:
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
      # 部署前端（构建时注入后端地址）
      - name: Deploy Pages
        run: pnpm deploy:web
        env:
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          VITE_API_BASE: ${{ vars.VITE_API_BASE }}
```

在 GitHub 仓库 `Settings → Secrets and variables → Actions` 中：
- 新增 Secret `CLOUDFLARE_API_TOKEN`（在 Cloudflare Dashboard → My Profile → API Tokens 创建，权限给 Workers/KV/D1/R2/Pages）。
- 新增 Variable `VITE_API_BASE` = 你的 Worker 地址。

> 需要为 Pages 项目指定名称：可在 `apps/web/` 下加 `wrangler.toml` 或把部署命令改为 `npx wrangler pages deploy dist --project-name garden-station`。D1/R2 的 `database_id`、`bucket_name`、`JWT_SECRET` 均已随仓库走（`JWT_SECRET` 通过 `wrangler secret put` 存在线上，Actions 无需重复设置）。

---

## 7. 日常运维

| 操作 | 命令 |
| --- | --- |
| 改表结构 | 新增 `worker/migrations/0001_xxx.sql` → `pnpm db:migrate:remote` |
| 更换/新增花种素材 | 管理后台「花种管理」上传，或替换 `assets/flowers/<id>/*.png` 后 `pnpm upload:assets` |
| 改全局参数（水滴/上限/偷摘次数等） | 管理后台「全局参数」Tab |
| 改等级配置 | 管理后台「全局参数」Tab 底部「等级配置」 |
| 重置某玩家密码 | 管理后台「玩家列表」→ 重置密码 |
| 新建/重置管理员 | `node scripts/seed-admin.mjs --id <id> --password <pw> --remote` |

---

## 8. 常见问题

- **`pnpm install` 报网络错误**：换用国内 npm 镜像 `pnpm config set registry https://registry.npmmirror.com` 后重试。
- **前端提示「接口不存在」/ 请求失败**：检查 `.env.production` 的 `VITE_API_BASE` 是否指向 Worker 正确地址，且已 `pnpm build` 重新构建。
- **图片裂开显示 emoji 兜底**：说明 R2 里缺少对应对象键，运行 `pnpm upload:assets`。
- **管理员登录失败**：确认账号已通过 `seed:admin --remote` 写入线上 D1（本地写入的账号在线上无效）。
- **偷摘/好友相关报错**：确认双方已互相成为好友（好友申请需对方在「好友」页同意）。
