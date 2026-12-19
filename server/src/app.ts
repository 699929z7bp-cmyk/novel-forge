import { Hono } from 'hono'
import { mountRpc } from './rpc.ts'
import { cors } from 'hono/cors'
import { backend, q } from './db.ts'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

/**
 * 自托管服务的全部对外接口：nf_* 网关替身 + 健康检查 + 前端静态文件。
 *
 * 阶段 C 起不再有第二套 REST API（/auth /projects /sync）。
 * 以前那套和 nf_* 各写一遍密码哈希 / 令牌 / 限流 / 邀请码规则，
 * 前端又一行都不调用——留着只会让人以为「测试覆盖很全」，还多一个走 Math.random()
 * 的弱邀请码后门。真接口只有 nf_* 一条路，自托管和线上网关行为一致。
 *
 * 请求身份只在 SQL 函数里认（x-client-info 令牌 → request.headers → nf_uid），
 * 这一层不解析、不转发任何自建 token，避免两套鉴权漂移。
 */

// 浏览器里跑的界面和 API 不同源（预览 4173 / 正式由 Caddy 同源反代）。
// 默认只放行本机预览端口，线上用 CORS_ORIGINS 显式列域名；不带 cookie，token 走 x-client-info。
const ORIGINS = (process.env.CORS_ORIGINS ?? 'http://localhost:4173,http://127.0.0.1:4173,http://localhost:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

export const app = new Hono()

app.use(
  '*',
  cors({
    /* 绝不回显任意来源：未显式配置时只放行内置的本机预览白名单；
       同源部署根本不需要 CORS，反射 origin 只会扩大攻击面。 */
    origin: (o) => (ORIGINS.includes('*') ? (o || null) : o && ORIGINS.includes(o) ? o : null),
    allowHeaders: ['Authorization', 'Content-Type', 'x-client-info', 'x-nf-token'],
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    maxAge: 600,
  }),
)

/* 前端调的 nf_* 全落在这个入口（CloudBase 网关的替身）；必须在 /* 静态路由之前注册 */
mountRpc(app)

/* ---------------- 健康检查 ---------------- */
app.get('/health', async (c) => {
  const [r] = await q<{ n: number }>('select count(*)::int as n from nf_projects')
  return c.json({ ok: true, backend: backend(), projects: r.n, ts: Date.now() })
})

/* ---------------- 前端静态托管 ----------------
   把 dist 一起发出去，域名（或隧道）指到这一个端口就能打开 App；
   前端和 API 同源，也不用再配 CORS。没打包过就只是 404，不影响 API。 */
const STATIC_ROOT = path.resolve(process.env.STATIC_DIR ?? path.join(import.meta.dirname, '..', '..', 'dist'))
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
}

app.get('/*', async (c) => {
  let rel: string
  try {
    rel = decodeURIComponent(new URL(c.req.url).pathname)
  } catch {
    return c.notFound()
  }
  const safe = path.normalize(rel).replace(/^(\.\.[/\\])+/, '')
  /* 用 relative 判断是否越出根目录：startsWith 会被 /dist-evil 这类前缀骗过 */
  const target = path.join(STATIC_ROOT, safe)
  const relToRoot = path.relative(STATIC_ROOT, target)
  if (relToRoot.startsWith('..') || path.isAbsolute(relToRoot)) return c.notFound()
  // 没有扩展名的都当页面请求，交给 index.html（路由在 hash 里，刷新不 404）
  const file = safe === '/' || !path.extname(safe) ? path.join(STATIC_ROOT, 'index.html') : target
  try {
    const buf = await readFile(file)
    const ext = path.extname(file)
    return c.body(new Uint8Array(buf), 200, {
      'content-type': MIME[ext] ?? 'application/octet-stream',
      // 带哈希的静态资源可以长缓存，index.html 必须每次问一次
      'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
    })
  } catch {
    return c.notFound()
  }
})
