import { Hono } from 'hono'
import { mountRpc } from './rpc.ts'
import { cors } from 'hono/cors'
import { backend, q } from './db.ts'
import { mergePayload } from './merge.ts'
import { hashPassword, signToken, verifyPassword, verifyToken } from './auth.ts'
import { allow } from './ratelimit.ts'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

type Vars = { Variables: { uid: string } }

export const app = new Hono<Vars>()

// 浏览器里跑的界面和 API 不同源（预览 4173 / 正式由 Caddy 同源反代）。
// 默认只放行本机预览端口，线上用 CORS_ORIGINS 显式列域名；不带 cookie，token 走 Authorization。
const ORIGINS = (process.env.CORS_ORIGINS ?? 'http://localhost:4173,http://127.0.0.1:4173,http://localhost:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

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
/* 前端调的 11 个 nf_* 全落在这个入口（CloudBase 网关的替身）；必须在 /* 静态路由之前注册 */
mountRpc(app)

const bad = (c: any, msg: string, status = 400) => c.json({ error: msg }, status)

/* ---------------- 健康检查 ---------------- */
app.get('/health', async (c) => {
  const [r] = await q<{ n: number }>('select count(*)::int as n from projects')
  return c.json({ ok: true, backend: backend(), projects: r.n, ts: Date.now() })
})

/* ---------------- 账号：用户名 + 密码（不收集邮箱，不需要 SMTP） ---------------- */
const NAME_RE = /^[A-Za-z0-9_\u4e00-\u9fa5]{2,20}$/

app.post('/auth/register', async (c) => {
  const { username, password } = await c.req.json<{ username?: string; password?: string }>()
  const u = (username ?? '').trim()
  const pw = String(password ?? '')
  if (!NAME_RE.test(u)) return bad(c, '用户名 2–20 位，只能是字母、数字、下划线或汉字')
  if (pw.length < 6) return bad(c, '密码至少 6 位')
  if (pw.length > 72) return bad(c, '密码最多 72 位')

  const [taken] = await q('select id from users where lower(username) = lower($1)', [u])
  if (taken) return c.json({ error: '这个用户名已经有人用了', code: 'taken' }, 409)
  const [row] = await q<{ id: string }>(
    'insert into users(username, password_hash) values ($1, $2) returning id',
    [u, hashPassword(pw)],
  )
  return c.json({ token: signToken(row.id), user: { id: row.id, username: u } }, 201)
})

app.post('/auth/signin', async (c) => {
  const { username, password } = await c.req.json<{ username?: string; password?: string }>()
  const u = (username ?? '').trim()
  const pw = String(password ?? '')
  if (!u || !pw) return bad(c, '用户名和密码都要填')
  const [row] = await q<{ id: string; username: string; password_hash: string }>(
    'select id, username, password_hash from users where lower(username) = lower($1)',
    [u],
  )
  /* 账号不存在和密码错给同一句话：别让人拿这个接口试出谁注册过 */
  if (!row || !verifyPassword(pw, row.password_hash)) return bad(c, '用户名或密码不对', 401)
  return c.json({ token: signToken(row.id), user: { id: row.id, username: row.username } })
})

/* ---------------- 鉴权 ---------------- */
const auth = async (c: any, next: any) => {
  const h = c.req.header('authorization') ?? ''
  const token = h.startsWith('Bearer ') ? h.slice(7) : ''
  const uid = token ? verifyToken(token) : null
  if (!uid) return bad(c, '没登录', 401)
  c.set('uid', uid)
  await next()
}

async function roleOf(projectGid: string, uid: string): Promise<string | null> {
  const [m] = await q<{ role: string }>(
    'select role from members where project_gid = $1 and user_id = $2',
    [projectGid, uid],
  )
  return m?.role ?? null
}

const canWrite = (role: string | null) => role === 'owner' || role === 'editor'

/* ---------------- 项目 / 成员 ---------------- */
app.post('/projects', auth, async (c) => {
  const uid = c.get('uid')
  const { title, gid } = await c.req.json<{ title?: string; gid?: string }>()
  const t = (title ?? '').trim().slice(0, 40) || '未命名'
  /* 客户端离线先写的书，gid 是它自己生成的；允许带着 gid 上来，否则本地 22 张表的
     projectId → gid 映射在上线那一刻全要重写。
     只允许「这个 gid 还没人占」的情况，免得拿别人的 gid 直接抢项目。 */
  const wantGid = gid && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(gid) ? gid : null
  if (wantGid) {
    const [taken] = await q<{ gid: string }>('select gid from projects where gid = $1', [wantGid])
    if (taken) return c.json({ error: '这个项目已经在线上了', code: 'taken' }, 409)
  }
  const [p] = await q<{ gid: string; title: string; rev: string }>(
    wantGid
      ? 'insert into projects(owner_id, title, gid) values ($1, $2, $3) returning gid, title, rev'
      : 'insert into projects(owner_id, title) values ($1, $2) returning gid, title, rev',
    wantGid ? [uid, t, wantGid] : [uid, t],
  )
  await q(`insert into members(project_gid, user_id, role) values ($1, $2, 'owner')`, [p.gid, uid])
  return c.json({ gid: p.gid, title: p.title, rev: Number(p.rev), role: 'owner' })
})

app.get('/projects', auth, async (c) => {
  const uid = c.get('uid')
  const rows = await q(
    `select p.gid, p.title, p.rev, m.role, p.created_at
     from projects p join members m on m.project_gid = p.gid
     where m.user_id = $1 and p.deleted_at is null
     order by p.created_at desc`,
    [uid],
  )
  return c.json({ projects: rows.map((r: any) => ({ ...r, rev: Number(r.rev) })) })
})

/* 审计：只看最近 50 条，只给这个项目的人看；正文不在这里，只有条数和时间 */
app.get('/projects/:gid/audit', auth, async (c) => {
  const uid = c.get('uid')
  const gid = c.req.param('gid')
  const role = await roleOf(gid, uid)
  if (!role) return bad(c, '没有这个项目', 404)
  const rows = await q(
    'select at, user_id, action, detail from audit where project_gid = $1 order by at desc limit 50',
    [gid],
  )
  return c.json({ entries: rows })
})
app.post('/projects/:gid/invite', auth, async (c) => {
  const uid = c.get('uid')
  const gid = c.req.param('gid')
  const { role } = await c.req.json<{ role?: string }>()
  const r = role === 'reader' ? 'reader' : 'editor'
  if ((await roleOf(gid, uid)) !== 'owner') return bad(c, '只有所有者能邀请', 403)
  const code = Math.random().toString(36).slice(2, 10).toUpperCase()
  await q(
    `insert into invites(code, project_gid, role, expires_at)
     values ($1, $2, $3, now() + interval '7 days')`,
    [code, gid, r],
  )
  return c.json({ code, role: r, expiresInDays: 7 })
})

app.post('/projects/join', auth, async (c) => {
  const uid = c.get('uid')
  const { code } = await c.req.json<{ code?: string }>()
  const [inv] = await q<{ project_gid: string; role: string; expires_at: string; used_by: string | null }>(
    'select project_gid, role, expires_at, used_by from invites where code = $1',
    [(code ?? '').trim().toUpperCase()],
  )
  if (!inv) return bad(c, '邀请码不存在')
  if (inv.used_by) return bad(c, '邀请码已被使用')
  if (new Date(inv.expires_at).getTime() < Date.now()) return bad(c, '邀请码过期')
  await q(
    `insert into members(project_gid, user_id, role) values ($1, $2, $3)
     on conflict (project_gid, user_id) do update set role = excluded.role`,
    [inv.project_gid, uid, inv.role],
  )
  await q('update invites set used_by = $1, used_at = now() where code = $2', [uid, (code ?? '').trim().toUpperCase()])
  return c.json({ projectGid: inv.project_gid, role: inv.role })
})

/* ---------------- 同步：小表 ---------------- */
app.post('/sync/push', auth, async (c) => {
  const uid = c.get('uid')
  const { projectGid, ops } = await c.req.json<{
    projectGid?: string
    ops?: Array<{ opId: string; tbl: string; gid: string; op: 'upsert' | 'delete'; payload?: unknown }>
  }>()
  if (!projectGid || !Array.isArray(ops)) return bad(c, '参数不全')
  const role = await roleOf(projectGid, uid)
  if (!canWrite(role)) return bad(c, '没有写权限', 403)
  /* 每分钟 120 次够两台机器轮流自动同步；再多基本是脚本，或者有人在拿它压测 */
  if (!allow(`push:${uid}`, Number(process.env.PUSH_PER_MIN ?? 120))) {
    c.header('Retry-After', '60')
    return c.json({ error: '推得太快了，歇一分钟再试', code: 'slow_down' }, 429)
  }

  const applied: string[] = []
  const merges: Array<{ opId: string; sections: string[] }> = []
  /** 被墓碑挡下的旧稿：不写库，只记一笔，让客户端知道这条没生效 */
  const blocked: Array<{ opId: string; at: number }> = []
  let lastRev = 0
  for (const op of ops.slice(0, 200)) {
    const [dup] = await q<{ rev: string }>('select rev from applied_ops where op_id = $1 and project_gid = $2', [op.opId, projectGid])
    if (dup) {
      applied.push(op.opId)
      lastRev = Number(dup.rev)
      continue
    }
    /* 分区级合并：同一行的两块被两台设备分别改过时，按 __at 逐块裁决，不整行顶掉 */
    let payload = op.payload ?? {}
    let sections: string[] = []
    if (op.op === 'upsert') {
      const [cur] = await q<{ payload: any; updated_at: string; deleted_at: string | null }>(
        'select payload, updated_at, deleted_at from entities where project_gid = $1 and tbl = $2 and gid = $3',
        [projectGid, op.tbl, op.gid],
      )
      const remoteAt = Number((payload as any)?.__updatedAt) || Date.now()
      // 行已经被删过、而这份稿子比墓碑还老：直接挡掉，否则删除会被离线旧稿悄悄复活
      const [tomb] = await q<{ at: string }>(
        'select at from tombstones where project_gid = $1 and tbl = $2 and gid = $3',
        [projectGid, op.tbl, op.gid],
      )
      if (tomb && Number(tomb.at) >= remoteAt) {
        const [pp] = await q<{ rev: string }>('select rev from projects where gid = $1', [projectGid])
        await q('insert into applied_ops(op_id, project_gid, rev) values ($1, $2, $3)', [op.opId, projectGid, Number(pp?.rev ?? 0)])
        applied.push(op.opId)
        blocked.push({ opId: op.opId, at: Number(tomb.at) })
        continue
      }
      if (cur && !cur.deleted_at) {
        const merged = mergePayload(cur.payload, payload, new Date(cur.updated_at).getTime(), remoteAt)
        if (!merged.error) {
          payload = merged.payload
          sections = merged.sections
        }
      }
    }

    const [p] = await q<{ rev: string }>('update projects set rev = rev + 1 where gid = $1 returning rev', [projectGid])
    const rev = Number(p.rev)
    await q(
      `insert into entities(project_gid, tbl, gid, rev, payload, updated_by, deleted_at)
       values ($1, $2, $3, $4, $5::jsonb, $6, $7)
       on conflict (project_gid, tbl, gid) do update
         set rev = excluded.rev, payload = excluded.payload, updated_at = now(),
             updated_by = excluded.updated_by, deleted_at = excluded.deleted_at`,
      [projectGid, op.tbl, op.gid, rev, JSON.stringify(payload), uid,
       op.op === 'delete' ? new Date().toISOString() : null],
    )
    if (op.op === 'delete') {
      const at = Number((payload as any)?.__updatedAt) || Date.now()
      await q(
        `insert into tombstones(project_gid, tbl, gid, at) values ($1, $2, $3, $4)
         on conflict (project_gid, tbl, gid) do update set at = greatest(tombstones.at, excluded.at)`,
        [projectGid, op.tbl, op.gid, at],
      )
    }
    await q('insert into applied_ops(op_id, project_gid, rev) values ($1, $2, $3)', [op.opId, projectGid, rev])
    applied.push(op.opId)
    if (sections.length) merges.push({ opId: op.opId, sections })
    lastRev = rev
  }
  /* 留痕只记条数，不记正文——别把用户的小说抄进日志表 */
  try {
    await q('insert into audit(project_gid, user_id, action, detail) values ($1, $2, $3, $4::jsonb)', [
      projectGid,
      uid,
      'sync.push',
      JSON.stringify({ ops: ops.length, applied: applied.length, blocked: blocked.length }),
    ])
  } catch {
    /* 审计写失败不该把同步搞失败 */
  }
  return c.json({ rev: lastRev, applied, merges, blocked })
})

app.get('/sync/pull', auth, async (c) => {
  const uid = c.get('uid')
  const projectGid = c.req.query('projectGid') ?? ''
  const since = Number(c.req.query('since') ?? 0)
  const limit = Math.min(Number(c.req.query('limit') ?? 500), 1000)
  const role = await roleOf(projectGid, uid)
  if (!role) return bad(c, '不在这个项目里', 403)
  const rows = await q(
    `select tbl, gid, payload, rev, deleted_at from entities
     where project_gid = $1 and rev > $2 order by rev asc limit $3`,
    [projectGid, since, limit],
  )
  const tombs = await q(
    'select tbl, gid, at from tombstones where project_gid = $1',
    [projectGid],
  )
  const [p] = await q<{ rev: string }>('select rev from projects where gid = $1', [projectGid])
  return c.json({
    rev: Number(p?.rev ?? 0),
    rows: rows.map((r: any) => ({ ...r, rev: Number(r.rev) })),
    hasMore: rows.length === limit,
    // 墓碑随 pull 一起下发：离线太久、从没拉到过删除行的设备，也能把本地那行清掉
    tombs: tombs.map((t: any) => ({ tbl: t.tbl, gid: t.gid, at: Number(t.at) })),
  })
})

/* ---------------- 同步：正文（不自动合并） ---------------- */
app.post('/sync/body', auth, async (c) => {
  const uid = c.get('uid')
  const { projectGid, chapterGid, baseRev, content } = await c.req.json<{
    projectGid?: string; chapterGid?: string; baseRev?: number; content?: string
  }>()
  if (!projectGid || !chapterGid || typeof content !== 'string') return bad(c, '参数不全')
  const role = await roleOf(projectGid, uid)
  if (!canWrite(role)) return bad(c, '没有写权限', 403)

  const [cur] = await q<{ rev: string; content: string }>(
    'select rev, content from bodies where project_gid = $1 and chapter_gid = $2',
    [projectGid, chapterGid],
  )
  if (cur && Number(cur.rev) !== Number(baseRev ?? -1)) {
    return c.json({ conflict: true, rev: Number(cur.rev), content: cur.content }, 409)
  }
  const [p] = await q<{ rev: string }>('update projects set rev = rev + 1 where gid = $1 returning rev', [projectGid])
  const rev = Number(p.rev)
  await q(
    `insert into bodies(project_gid, chapter_gid, rev, content, updated_by)
     values ($1, $2, $3, $4, $5)
     on conflict (project_gid, chapter_gid) do update
       set rev = excluded.rev, content = excluded.content,
           updated_at = now(), updated_by = excluded.updated_by`,
    [projectGid, chapterGid, rev, content, uid],
  )
  return c.json({ rev })
})

app.get('/sync/body', auth, async (c) => {
  const uid = c.get('uid')
  const projectGid = c.req.query('projectGid') ?? ''
  const chapterGid = c.req.query('chapterGid') ?? ''
  if (!(await roleOf(projectGid, uid))) return bad(c, '不在这个项目里', 403)
  const [row] = await q<{ rev: string; content: string }>(
    'select rev, content from bodies where project_gid = $1 and chapter_gid = $2',
    [projectGid, chapterGid],
  )
  return c.json(row ? { rev: Number(row.rev), content: row.content } : { rev: 0, content: '' })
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
