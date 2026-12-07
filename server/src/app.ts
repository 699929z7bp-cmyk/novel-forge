import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { backend, q } from './db.ts'
import { mergePayload } from './merge.ts'
import { hashCode, newCode, signToken, verifyToken } from './auth.ts'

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
    origin: (o) => (ORIGINS.includes(o) || ORIGINS.includes('*') ? o : null),
    allowHeaders: ['Authorization', 'Content-Type'],
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    maxAge: 600,
  }),
)
const bad = (c: any, msg: string, status = 400) => c.json({ error: msg }, status)

/* ---------------- 健康检查 ---------------- */
app.get('/health', async (c) => {
  const [r] = await q<{ n: number }>('select count(*)::int as n from projects')
  return c.json({ ok: true, backend: backend(), projects: r.n, ts: Date.now() })
})

/* ---------------- 账号：邮箱验证码 ---------------- */
app.post('/auth/code', async (c) => {
  const { email } = await c.req.json<{ email?: string }>()
  const e = (email ?? '').trim().toLowerCase()
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return bad(c, '邮箱格式不对')
  const code = newCode()
  await q(
    `insert into auth_codes(email, code_hash, expires_at, tries)
     values ($1, $2, now() + interval '10 minutes', 0)
     on conflict (email) do update
       set code_hash = excluded.code_hash, expires_at = excluded.expires_at, tries = 0`,
    [e, hashCode(e, code)],
  )
  /* 生产：接 SMTP 发信；开发：ALLOW_DEV_CODE=1 时直接把码回给客户端 */
  if (process.env.ALLOW_DEV_CODE === '1') return c.json({ ok: true, code })
  console.log(`[mail] ${e} 的验证码 ${code}（SMTP 未接，先打日志）`)
  return c.json({ ok: true })
})

app.post('/auth/verify', async (c) => {
  const { email, code } = await c.req.json<{ email?: string; code?: string }>()
  const e = (email ?? '').trim().toLowerCase()
  const [row] = await q<{ code_hash: string; expires_at: string; tries: number }>(
    'select code_hash, expires_at, tries from auth_codes where email = $1',
    [e],
  )
  if (!row) return bad(c, '先要验证码')
  if (new Date(row.expires_at).getTime() < Date.now()) return bad(c, '验证码过期，重新要一个')
  if (row.tries >= 5) return c.json({ error: '试太多次了，重新要验证码' }, 429)
  if (hashCode(e, (code ?? '').trim()) !== row.code_hash) {
    await q('update auth_codes set tries = tries + 1 where email = $1', [e])
    return bad(c, '验证码不对')
  }
  await q('delete from auth_codes where email = $1', [e])
  const [u] = await q<{ id: string }>(
    `insert into users(email) values ($1)
     on conflict (email) do update set email = excluded.email returning id`,
    [e],
  )
  return c.json({ token: signToken(u.id), user: { id: u.id, email: e } })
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

  const applied: string[] = []
  const merges: Array<{ opId: string; sections: string[] }> = []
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
      if (cur && !cur.deleted_at) {
        const remoteAt = Number((payload as any)?.__updatedAt) || Date.now()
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
    await q('insert into applied_ops(op_id, project_gid, rev) values ($1, $2, $3)', [op.opId, projectGid, rev])
    applied.push(op.opId)
    if (sections.length) merges.push({ opId: op.opId, sections })
    lastRev = rev
  }
  return c.json({ rev: lastRev, applied, merges })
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
  const [p] = await q<{ rev: string }>('select rev from projects where gid = $1', [projectGid])
  return c.json({
    rev: Number(p?.rev ?? 0),
    rows: rows.map((r: any) => ({ ...r, rev: Number(r.rev) })),
    hasMore: rows.length === limit,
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









