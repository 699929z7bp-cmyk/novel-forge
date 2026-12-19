import type { Hono } from 'hono'
import { getConnInfo } from '@hono/node-server/conninfo'
import { callFn } from './db.ts'
import { mailConfigured, resetMailText, sendMail } from './mail.ts'
import { allowGateway, pickClientIp } from './ratelimit.ts'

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
  nf_delete_account: [['p_username', 'text'], ['p_hash', 'text']],
  /* 账号安全：改密 / 绑邮箱 / 找回密码 */
  nf_me: [],
  nf_set_email: [['p_email', 'text']],
  nf_change_password: [['p_old', 'text'], ['p_new', 'text']],
  nf_reset_confirm: [['p_username', 'text'], ['p_code', 'text'], ['p_hash', 'text']],
  /* 授权码：服务端验签 */
  nf_license_redeem: [['p_code', 'text']],
  nf_license_status: [],
  /* 只读分享上云：token 即能力凭证，读匿名、写 / 作废要登录（权限在函数里判） */
  nf_share_put: [
    ['p_token', 'text'], ['p_project_title', 'text'], ['p_by', 'text'],
    ['p_doc', 'jsonb'], ['p_doc_version', 'int'],
  ],
  nf_share_get: [['p_token', 'text']],
  nf_share_view: [['p_token', 'text']],
  nf_share_revoke: [['p_token', 'text']],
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

/** 每个接口的每分钟额度：匿名认证类收紧，同步类放宽（自动同步两端轮流推） */
const FN_LIMIT: Record<string, number> = {
  nf_register: 10,
  nf_signin: 10,
  nf_reset_ask: 5,
  nf_reset_confirm: 10,
  nf_join: 10,
  nf_invite: 20,
  nf_set_email: 20,
  nf_change_password: 10,
  nf_delete_account: 5,
  nf_project_create: 30,
  nf_push: 300,
  nf_pull: 600,
  nf_body_put: 300,
  nf_body_get: 600,
  nf_projects: 600,
  nf_audit_list: 120,
  nf_me: 600,
  nf_signout: 60,
  /* 兑换是低频敏感操作，收紧；查状态随启动调用，放宽 */
  nf_license_redeem: 10,
  nf_license_status: 600,
  /* 分享：写收紧（防刷垃圾链接），读放宽（编辑打开链接），浏览计数随读走 */
  nf_share_put: 30,
  nf_share_get: 600,
  nf_share_view: 600,
  nf_share_revoke: 30,
}
const DEFAULT_FN_LIMIT = 120

/**
 * 取真实来源 IP。XFF 只在「来自可信反代」时才采信（见 ratelimit.pickClientIp），
 * 否则一律用 socket 对端地址——这样伪造的 XFF 换不了限流桶。
 * Caddy 已用 header_up X-Forwarded-For {remote_host} 覆盖入站头，双保险。
 */
function clientIp(c: any): string {
  let socketAddr = ''
  try {
    socketAddr = getConnInfo(c).remote.address ?? ''
  } catch {
    /* 非 node-server 环境（单测里手搓的 ctx）取不到连接信息，按 unknown 处理 */
  }
  if (!socketAddr && typeof c.env?.remote?.addr === 'string') socketAddr = c.env.remote.addr
  return pickClientIp(socketAddr, c.req.header('x-forwarded-for'))
}

export function mountRpc(app: Hono<any>): void {
  app.options('/v1/rdb/rest/rpc/:fn', (c) => c.body(null, 204))

  app.post('/v1/rdb/rest/rpc/:fn', async (c) => {
    const fn = c.req.param('fn')

    /* 网关限流：所有 nf_* 一律过，防止匿名接口被在线爆破、同步接口被刷库 */
    const quota = FN_LIMIT[fn] ?? DEFAULT_FN_LIMIT
    if (!allowGateway(clientIp(c), fn, quota)) {
      c.header('Retry-After', '60')
      return c.body(JSON.stringify({ code: 'RATE_LIMITED', message: '请求太频繁，稍后再试' }), 429, {
        'content-type': 'application/json',
      })
    }

    /**
     * 找回密码第一步：要验证码。
     * 只有它能「发信」，所以必须由服务端进程处理，不能像别的函数那样直通 SQL。
     * 无论账号是否存在，返回形状都一模一样（防用户名枚举）。
     */
    if (fn === 'nf_reset_ask') {
      let body: Record<string, unknown> = {}
      try {
        body = (await c.req.json()) ?? {}
      } catch {
        body = {}
      }
      const username = String(body.p_username ?? '')
      try {
        const r = await callFn('select nf_reset_issue($1::text) as r', [username], {})
        const code: string | null = r?.code ?? null
        const email: string | null = r?.email ?? null
        let channel: 'mail' | 'none' = 'none'
        if (code && email && mailConfigured()) {
          const sent = await sendMail(email, '墨稿 · 重置密码验证码', resetMailText(r.username ?? username, code))
          if (sent.ok) channel = 'mail'
          else console.error('[nf_reset_ask] 发信失败：', sent.detail)
        }
        const out: Record<string, unknown> = { ok: true, channel }
        /*
         * 应急回显：仅当显式开关 + 请求来自回环地址时成立。
         * 单独一个环境变量不够 —— 公网可达的服务器上一旦误开，任何人输入用户名
         * 就能重置任意账号。加上来源限制后，远端请求永远拿不到 code。
         */
        const ip = clientIp(c)
        const loopback = /^(127\.|::1$|localhost$|unknown$)/i.test(ip)
        if (process.env.NF_RESET_SHOW_CODE === '1' && loopback && code) out.code = code
        return c.body(JSON.stringify(out), 200, { 'content-type': 'application/json' })
      } catch (e: any) {
        return c.body(JSON.stringify({ code: 'DATABASE_XX000', message: e?.message ?? '服务端出错' }), 500, {
          'content-type': 'application/json',
        })
      }
    }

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