# novel-forge-server

小说工坊的同步 / 账号服务。一个 Node 进程 + Postgres，没有别的依赖。

## 本地跑（不用装 Postgres）

```bash
cd server
npm install
ALLOW_DEV_CODE=1 npm start          # http://localhost:8787
```

没设 `DATABASE_URL` 时用 PGlite（WASM 版 Postgres，数据落 `server/data/pg`），SQL 与线上完全一致。

## 自测

```bash
node test/e2e.mjs                    # 22 项：账号 → 项目 → 推送 → 拉取 → 幂等 → 冲突 → 权限
```

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/health` | 存活 + 后端类型（postgres / pglite） |
| POST | `/auth/code` | 发邮箱验证码（`ALLOW_DEV_CODE=1` 时直接回 `code`） |
| POST | `/auth/verify` | 验证码换 JWT（30 天） |
| POST | `/projects` | 建项目（自动成为 owner） |
| GET | `/projects` | 我的项目 + 角色 |
| POST | `/projects/:gid/invite` | 生成邀请码（7 天，editor / reader） |
| POST | `/projects/join` | 用邀请码加入 |
| POST | `/sync/push` | 批量推变更（≤200 条，`opId` 幂等） |
| GET | `/sync/pull?projectGid&since&limit` | 按 rev 游标增量拉 |
| POST | `/sync/body` | 写正文；`baseRev` 落后 → 409 + 远端内容，不自动合并 |
| GET | `/sync/body?projectGid&chapterGid` | 取单章正文 |

错误统一 `{ "error": "中文说明" }`，状态码 400/401/403/409/429。

## 上线（有域名 + 云主机）

```bash
cd server
cp .env.example .env                # 填 DOMAIN / 三个密钥
docker compose up -d --build
curl https://$DOMAIN/health         # {"ok":true,"backend":"postgres",...}
```

- 只暴露 80/443；API 绑在 `127.0.0.1:8787`，Caddy 反代并自动签 HTTPS。
- 备份：`docker compose exec db pg_dump -U nf novelforge | gzip > nf-$(date +%F).sql.gz`，建议每日 cron + 异地存一份。
- 国内机房需域名备案；没备案可先用 IP + 自签证书或通过你已装的 natapp 隧道联调。

## 还没做（按方案 S2–S4）

- SMTP 发信：现在只把验证码打日志，`ALLOW_DEV_CODE=1` 才回给客户端。
- 正文按段推送（现在整章）、`audit` 写入、成员改动提示。
- 限流（验证码 60s 一次、push 每分钟上限）。
