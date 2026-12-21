# AccountHub · 账号采购与 JSON-RT 自动交付平台

100% 运行在 **Cloudflare Workers Free Plan**（Workers + Static Assets + D1 + KV + Workers AI）的账号采购、弱 AI 智能解析、RT 验证与交付平台，采用 Apple 浅色极简风格设计。

## 本地开发

```bash
# 1. 安装依赖
pnpm install

# 2. 初始化本地 D1 数据库表结构
pnpm db:migrate:local

# 3. 启动前后端一体化开发服务（Vite + Cloudflare Workers 本地模拟）
pnpm dev
```

## 部署到 Cloudflare（零月费）

```bash
# 1. 登录 Cloudflare
npx wrangler login

# 2. 创建 D1 数据库并把返回的 database_id 填入 wrangler.jsonc
npx wrangler d1 create account-hub-db

# 3. 创建 KV Namespace 并把返回的 id 填入 wrangler.jsonc
npx wrangler kv namespace create SESSION_KV

# 4. 注入线上 AES-256-GCM 主密钥（至少 32 字符随机串）
npx wrangler secret put ENCRYPTION_SECRET

# 5. 执行线上 D1 迁移
pnpm db:migrate:remote

# 6. 构建并发布
pnpm deploy
```
