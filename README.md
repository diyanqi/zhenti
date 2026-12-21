# 浙大真题库

Vite + React 前端，Go API，PostgreSQL。数据模型以 `schools` 为租户根，后续接入全国高校无需重构核心表。

前端由 [chalaoshi](https://github.com/macanine/chalaoshi) `frontend/` 迁移改造，沿用其留白、圆角卡片、ZJU 校徽品牌和搜索优先布局，内容改为浙江大学历年真题检索。

## 启动

```bash
# 依赖（在仓库根目录）
npm install

# API
cd api
go run ./cmd/server

# Web
npm run dev
```

前端默认代理 `/api` 到 `http://127.0.0.1:8080`，可用 `VITE_API_PROXY` 覆盖。真题数据通过 `/api/papers` 加载。

## 环境变量

- `DATABASE_URL` PostgreSQL 连接串
- `CC98_CLIENT_ID`、`CC98_CLIENT_SECRET`、`CC98_REDIRECT_URL` CC98 OpenID/OAuth 配置
- `COOKIE_SECURE` session cookie 是否带 Secure

## 结构

- `web/`：Vite + React 前端（首页检索、课程页、API 文档页）
- `api/`：Go HTTP API（`/api/papers`、`/api/health`、CC98 登录）
- `db/migrations/`：PostgreSQL 初始化脚本
