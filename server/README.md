# novel-forge-server

小说工坊的同步 / 账号服务。一个 Node 进程 + Postgres，没有别的依赖。
账号只用「用户名 + 密码」，不收集邮箱，也不需要 SMTP。

## 本地跑（不用装 Postgres）

```bash
cd server
npm install
npm start                           # http://localhost:8787
```

没设 `DATABASE_URL` 时用 PGlite（WASM 版 Postgres，数据落 `server/data/pg`），SQL 与线上完全一致。
第一次启动要初始化，可能要一两分钟；之后再起只要几秒。

## 自测

```bash
node --test test/merge.test.mjs     # 分区级合并
node --test test/ratelimit.test.mjs # 限流窗口
node test/e2e.mjs                   # 端到端：账号 → 项目 → 推送 → 拉取 → 幂等 → 冲突 → 权限 → 墓碑 → 审计 → 限流
```

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/health` | 存活 + 后端类型（postgres / pglite） |
| POST | `/auth/register` | 注册（用户名 2–20 位，密码 6–72 位），直接给 token |
| POST | `/auth/signin` | 登录，错与不存在同一句「用户名或密码不对」 |
| POST | `/projects` | 建项目（自动成为 owner）；可带客户端自己的 `gid` |
| GET | `/projects` | 我的项目 + 角色 |
| GET | `/projects/:gid/audit` | 该项目的最近 50 条操作留痕（只记条数，不记正文） |
| POST | `/projects/:gid/invite` | 生成邀请码（7 天，editor / reader） |
| POST | `/projects/join` | 用邀请码加入 |
| POST | `/sync/push` | 批量推变更（≤200 条，`opId` 幂等；被墓碑挡下的回 `blocked`） |
| GET | `/sync/pull?projectGid&since&limit` | 按 rev 游标增量拉，附带该项目全部墓碑 |
| POST | `/sync/body` | 写正文；`baseRev` 落后 → 409 + 远端内容，不自动合并 |
| GET | `/sync/body?projectGid&chapterGid` | 取单章正文 |

错误统一 `{ "error": "中文说明" }`，状态码 400/401/403/404/409/429。
`/sync/push` 按账号限速（默认每分钟 120 次，`PUSH_PER_MIN` 可调），超了回 429 + `Retry-After`。

## 上线（有域名 + 云主机）

```bash
cd server
cp .env.example .env                # 填 DOMAIN / 密钥
docker compose up -d --build
curl https://$DOMAIN/health         # {"ok":true,"backend":"postgres",...}
```

- 只暴露 80/443；API 绑在 `127.0.0.1:8787`，Caddy 反代并自动签 HTTPS。
- 备份：`docker compose exec db pg_dump -U nf novelforge | gzip > nf-$(date +%F).sql.gz`，建议每日 cron + 异地存一份。
- 国内机房需域名备案；没备案可先用 IP + 自签证书，或者走 natapp 隧道联调。
- `CODE_PEPPER` 现在混进密码哈希：上线后别改，改了老密码就都登不上了。

## 授权码（服务端验签）

授权码不是前端能算出来的校验和，而是数据库里的一行记录。验签在服务端完成：
码不存在 / 已撤销 / 已过期 / 已被别的账号使用，都会被拒；同一账号换设备登录仍认。

在**服务器本地**签发（不要暴露成公网接口）：

```bash
npm run license:issue -- --plan pro --seats 3 --note "张三 2026 年度"
npm run license:issue -- --plan studio --seats 10 --expires 2027-12-31
npm run license:issue -- --help          # 看全部参数
```

把生成的码发给作者，他登录后在「套餐与席位」页填码校验即可。
撤销：`npm run license:issue -- --code MOGAO-XXXX-XXXX-XXXX --revoke`（撤销后立刻对所有人失效）。

新增/撤销码后不用重启服务：验签每次都查库。`nf_licenses` 表随 `cloud.sql` 在启动时自动建好，已有库也兼容。

对应的两个 RPC（供前端调用，都在白名单内）：
- `nf_license_redeem(p_code)`——登录状态下兑换并绑定；未登录/无效/撤销/过期/串号都会报错。
- `nf_license_status()`——查当前账号的有效授权，未登录返回 `valid:false`，不报错。

> 内测阶段验签只验真伪、不做功能门控：套餐档位仍全功能开放。真收费时需另加功能门控与支付回调。

## 还没做

- 正文按段推送（现在整章）、成员改动实时提示（现在是拉取时看到）。
- 多实例部署时把限流换成 Redis（现在是单进程内存窗口）。
- 支付的真实回调与套餐功能门控（当前只做授权码服务端验签，内测全功能开放）。
