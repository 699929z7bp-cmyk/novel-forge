import type { Hono } from 'hono'
import { callFn } from './db.ts'

/**
 * CloudBase 网关的替身。
 *
 * 前端打的地址是 POST /v1/rdb/rest/rpc/<fn>，参数按名字传（PostgREST 风格）。
 * 这里把它原样接到本地 PostgreSQL 里的 nf_* 函数上：
 * 函数签名、参数名、返回形状、错误码全都对齐，所以前端换一个 baseUrl 就能跑，
 * 同步、合并、幂等、墓碑这些逻辑一个字都不用重写。
 */

/** 每个函数吃什么参数、按什么类型转型。白名单写死，别的一律不认（挡住 SQL 拼接注入） */
const SPEC: Record<string, Array<[string, string]>> = {
  nf_register: [['p_username', 'text'], ['p_hash', 'text']],
  nf_signin: [['p_username', 'text'], ['p_hash', 'text']],
  nf_signout: [],
  nf_projects: [],
  nf_project_create: [['p_title', 'text'], ['p_gid', 'uuid']],
  nf_project_delete: [['p_gid', 'uuid']],
  nf_invite: [['p_gid', 'uuid'], ['p_role', 'text']],
  nf_join: [['p_code', 'text']],
  nf_push: [['p_gid', 'uuid'], ['p_ops', 'jsonb']],
  nf_pull: [['p_gid', 'uuid'], ['p_since', 'bigint'], ['p_lim', 'int']],
  nf_body_put: [['p_gid', 'uuid'], ['p_chapter', 'uuid'], ['p_base', 'bigint'], ['p_content', 'text']],
  nf_body_get: [['p_gid', 'uuid'], ['p_chapter', 'uuid']],
  nf_audit_list: [['p_gid', 'uuid']],
  nf_delete_account: [],
}

/** PG 错误码 → HTTP 语义，和云端网关返回的那套保持一致 */
const PG_STATUS: Record<string, number> = {
  '28000': 401,
  '28P01': 401,
  '42501': 403,
  '23505': 409,
  '40001': 409,
  '22023': 400,
}

/** 错误话说人话：前端某些分支只认状态码，但顶栏会把 message 直接显示给作者 */
const PG_TEXT: Record<string, string> = {
  '28000': '还没登录同步账号',
  '28P01': '用户名或密码不对',
  '42501': '没有权限（这本书只有所有者能做这件事）',
  '23505': '已经存在了',
  '40001': '内容冲突，请先同步再改',
  '22023': '参数不对',
}

const pgCode = (e: any): string => {
  const raw = e?.code ?? e?.cause?.code ?? e?.original?.code
  const s = raw === undefined || raw === null ? '' : String(raw)
  return /^[0-9A-Z]{5}$/.test(s) ? s : ''
}

export function mountRpc(app: Hono<any>): void {
  app.options('/v1/rdb/rest/rpc/:fn', (c) => c.body(null, 204))

  app.post('/v1/rdb/rest/rpc/:fn', async (c) => {
    const fn = c.req.param('fn')
    const spec = SPEC[fn]
    if (!spec) {
      return c.body(JSON.stringify({ code: 'DATABASE_22023', message: `没有这个接口：${fn}` }), 404, {
        'content-type': 'application/json',
      })
    }

    let payload: Record<string, unknown> = {}
    try {
      payload = (await c.req.json()) ?? {}
    } catch {
      payload = {}
    }

    /* 登录令牌：桌面版走 x-client-info，老写法走 x-nf-token，两个都收 */
    const token = (c.req.header('x-client-info') ?? c.req.header('x-nf-token') ?? '').trim()
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (token) {
      headers['x-nf-token'] = token
      headers['x-client-info'] = token
    }

    const vals: unknown[] = []
    const args = spec
      .map(([name, cast], i) => {
        const v = payload[name]
        if (v === undefined || v === null) {
          vals.push(null)
        } else if (cast === 'jsonb') {
          vals.push(typeof v === 'string' ? v : JSON.stringify(v))
        } else {
          vals.push(v)
        }
        return `${name} => $${i + 1}::${cast}`
      })
      .join(', ')

    const sql = `select ${fn}(${args}) as r`

    try {
      const r = await callFn(sql, vals, headers)
      return c.body(JSON.stringify(r ?? null), 200, { 'content-type': 'application/json' })
    } catch (e: any) {
      const code = pgCode(e)
      const status = PG_STATUS[code] ?? 500
      const message = PG_TEXT[code] ?? (e?.message ? String(e.message) : '服务端出错')
      return c.body(JSON.stringify({ code: code ? `DATABASE_${code}` : 'DATABASE_XX000', message }), status as any, {
        'content-type': 'application/json',
      })
    }
  })
}