import { bytesToBase64, pbkdf2Sha256 } from './pbkdf2'
/**
 * 云开发直连层：浏览器直接打腾讯云开发的网关，调到 public schema 里的 nf_* 函数。
 *
 * 关键点：这里没有任何服务端进程。数据库、鉴权、幂等、合并都在云上的 PostgreSQL 里，
 * 所以「不用哪台电脑开着」也能同步 —— 和墨稿用的是同一类做法。
 *
 * 鉴权分两层：
 *  ① Authorization: Bearer <CloudBase 的匿名公钥> —— 只能进网关，只能调被 grant 过的函数，读不到任何表
 *  ② x-client-info: <本应用自己的登录令牌> —— 函数里用它认出「你是谁」，一切读写都按这个身份走
 */
export const CLOUD_BASE = 'https://yawning-salamander-d4ca250310e92.api.tcloudbasegateway.com'
/**
 * 服务器地址可换：默认是 CloudBase 网关。
 * 自托管（server/ 那套）时在设置页填一个地址，存在 localStorage，桌面版和网页版都生效；
 * 换回云端就点「恢复默认」。
 */
const BASE_KEY = 'nf:cloud-base'

const cleanBase = (u: string) => u.trim().replace(/\/+$/, '')

export function getBaseUrl(): string {
  try {
    const v = localStorage.getItem(BASE_KEY)
    if (v && v.trim()) return cleanBase(v)
  } catch {
    /* 隐私模式：退回默认 */
  }
  /* 页面本身就是自托管服务发出来的：同源即接口，别人打开你的网址什么都不用填。
     要排除两种源：桌面版的 http://tauri.localhost（不是真服务，直接走云端网关），
     以及线上版所在的 github.io（那里仍然该连云端）。
     桌面版默认就连云端网关：Rust 的 cloud_post 不带 Origin，网关按普通请求放行，
     不必在安全域名里登记 tauri.localhost；要连本机自托管，在设置页填地址即可。 */
  try {
    if (typeof location !== 'undefined') {
      const o = location.origin
      if (/^https?:/.test(o) && !/\/\/tauri\.localhost/.test(o) && !o.includes('github.io') && o !== CLOUD_BASE) {
        return cleanBase(o)
      }
    }
  } catch {
    /* 取不到就退回默认 */
  }
  return CLOUD_BASE
}

/** 只收 http(s)，填错当场报，别让后面一串请求都变成难懂的错 */
export function setBaseUrl(url: string): void {
  const u = cleanBase(url)
  if (!/^https?:\/\//i.test(u)) throw new CloudError(400, '服务器地址要以 http:// 或 https:// 开头')
  try {
    localStorage.setItem(BASE_KEY, u)
  } catch {
    throw new CloudError(400, '这个浏览器存不住设置（隐私模式）')
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('nf:base'))
}

export function resetBaseUrl(): void {
  try {
    localStorage.removeItem(BASE_KEY)
  } catch {
    /* 同上 */
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('nf:base'))
}

export function isCustomBase(): boolean {
  try {
    return !!localStorage.getItem(BASE_KEY)
  } catch {
    return false
  }
}

/** CloudBase 的 Publishable Key：设计上就允许放在前端，只放行被显式授权的公开资源 */
export const CLOUD_KEY = 'eyJhbGciOiJSUzI1NiIsImtpZCI6IjllMWE5Mjg2LWY2NzktNGVhZC1hNTQ0LTQ3ZTM4MDRiMDI3NiJ9.eyJpc3MiOiJodHRwczovL3lhd25pbmctc2FsYW1hbmRlci1kNGNhMjUwMzEwZTkyLmFwLXNoYW5naGFpLnRjYi1hcGkudGVuY2VudGNsb3VkYXBpLmNvbSIsInN1YiI6ImFub24iLCJhdWQiOiJ5YXduaW5nLXNhbGFtYW5kZXItZDRjYTI1MDMxMGU5MiIsImV4cCI6NDA5NzQ2MjMxMiwiaWF0IjoxNzkzNzc5MTEyLCJub25jZSI6Ijh2Tk1qTVJVUmxLY29ST3pQLWpHZkEiLCJhdF9oYXNoIjoiOHZOTWpNUlVSbEtjb1JPelAtakdmQSIsIm5hbWUiOiJBbm9ueW1vdXMiLCJzY29wZSI6ImFub255bW91cyIsInByb2plY3RfaWQiOiJ5YXduaW5nLXNhbGFtYW5kZXItZDRjYTI1MDMxMGU5MiIsIm1ldGEiOnsicGxhdGZvcm0iOiJQdWJsaXNoYWJsZUtleSJ9LCJyb2xlIjoiYW5vbiIsImlzX2Fub255bW91cyI6dHJ1ZSwiYXBwX21ldGFkYXRhIjp7InByb3ZpZGVyIjoiYW5vbnltb3VzIiwicHJvdmlkZXJzIjpbImFub255bW91cyJdfSwidXNlcl9tZXRhZGF0YSI6eyJuYW1lIjoiQW5vbnltb3VzIn0sInVzZXJfdHlwZSI6IiIsImNsaWVudF90eXBlIjoiY2xpZW50X3VzZXIiLCJpc19zeXN0ZW1fYWRtaW4iOmZhbHNlfQ.OzPJGICp9EQTdEzR-8Hk2U78FNnqY1Gub5DXlQxlLiLX3nh_d_LZDr-N7rz55YgWr44zNR180u0A3Ambo-BaHqRy8ClIV8NkDcLZwDxbQMF-lrf0QuCk1m-CsLPUJEINYYvNPKHFZQXw0AK6rI4FNrFv96kRrRwGDNE5a8T2wX7jKWI81y8cYk7RE7Iv3OFVCccjFbeL7zSpdZZuo7Kk1GGW-Dc1hK5vrzqlgKNiu_AHcxp3Ay5eHlaSuipO5WAkeWCbAW30LxtSDuzsAdftbUhcBsFuqqOD36rPiFDgffPVeHAU5q9Qf6Ehq0P5CsW23Ln8V9CgQGI9cGpu0h92qA'

export class CloudError extends Error {
  status: number
  code?: string
  constructor(status: number, message: string, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/**
 * 服务端网关通、但某个 nf_* 函数没部署。
 *
 * 线上只部署了基础版 SQL 时，授权 / 分享会报 PGRST202 或 "Could not find the function"。
 * 这和断网、登录过期是三回事：前者要提示「云端还没开通」，不能说成「离线」或「码无效」。
 * 用错误码优先、消息兜底，兼容不同 PostgREST 版本回话不同的情况。
 */
export function isMissingFunction(e: unknown): boolean {
  if (!(e instanceof CloudError)) return false
  // 网关把 PostgREST 的 PGRST202 包成 DATABASE_PGRST202，两种都要认
  if ((e.code ?? '').replace(/^DATABASE_/, '') === 'PGRST202') return true
  return /could not find the function|function .* does not exist/i.test(e.message)
}

/** 把数据库抛出来的错误码翻成界面认得的 HTTP 语义 */
function httpOfPg(code: string | undefined): number {
  const c = (code ?? '').replace(/^DATABASE_/, '')
  if (c === '28000' || c === '28P01') return 401
  if (c === '42501') return 403
  if (c === '23505' || c === '40001') return 409
  if (c === '22023') return 400
  return 0
}

interface CloudErrBody {
  code?: string
  message?: string
}

/**
 * 调一个 RPC 函数。PostgREST 风格：参数按函数签名里的名字传，返回就是函数返回的那坨 jsonb。
 * 不用登录的函数（注册、登录）不给 token；其余都要。
 */
/** 桌面版：请求交给 Rust 的 cloud_post 命令，不走 WebView2 的跨域判定 */
function inDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

type SimpleRes = { ok: boolean; status: number; text: () => Promise<string> }

/**
 * 桌面版发请求。
 *
 * 为什么不在页面里 fetch：Tauri 在 Windows 上的页面来源是 http://tauri.localhost，
 * 云开发网关按 Origin 校验来源 —— 这个来源不在白名单里，预检直接 403 且不带 CORS 头，
 * 页面只能拿到 TypeError: Failed to fetch。实测连 Tauri 的 http 插件都会把 Origin
 * 一起带过去，同样 403。所以这里走 Rust 的 reqwest（见 src-tauri/src/lib.rs 的
 * cloud_post），请求里没有 Origin，网关按普通请求处理。
 */
async function desktopPost(
  url: string,
  headers: Record<string, string>,
  body: string,
): Promise<SimpleRes> {
  const { invoke } = await import('@tauri-apps/api/core')
  const [status, text] = await invoke<[number, string]>('cloud_post', { url, headers, body })
  return { ok: status >= 200 && status < 300, status, text: async () => text }
}
export async function rpc<T>(fn: string, params: Record<string, unknown>, token?: string): Promise<T> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    authorization: `Bearer ${CLOUD_KEY}`,
  }
  // 令牌走 x-client-info：既能过 CloudBase 网关的跨域预检（x-nf-token 不在白名单里），
  // 又能原样落到 PG 的 request.headers 里，函数里靠它认人
  if (token) headers['x-client-info'] = token
  const url = `${getBaseUrl()}/v1/rdb/rest/rpc/${fn}`
  const body = JSON.stringify(params)
  let res: SimpleRes
  try {
    res = inDesktop()
      ? await desktopPost(url, headers, body)
      : await fetch(url, { method: 'POST', headers, body })
  } catch {
    // 浏览器跨域预检被拦 / 断网 / 桌面命令异常：请求在到达函数前就失败，fetch 直接 reject
    throw new CloudError(0, '连不上云端：请先检查网络；在线版若一直这样，是本站域名尚未被云端后台放行')
  }
  const text = await res.text()
  if (!res.ok) {
    let body: CloudErrBody = {}
    try {
      body = JSON.parse(text) as CloudErrBody
    } catch {
      body = {}
    }
    throw new CloudError(httpOfPg(body.code) || res.status, body.message ?? `云端返回 ${res.status}`, body.code)
  }
  return (text ? JSON.parse(text) : {}) as T
}

/** 浏览器里能不能算密码哈希（WebCrypto 只在 https / localhost 下可用） */
export function canHash(): boolean {
  return typeof crypto !== 'undefined' && !!crypto.subtle
}

/**
 * 密码派生。因为哈希要在本机算（服务端只有数据库函数，拿明文没意义也不安全），
 * 同一账号在任何电脑上都必须算出同一个值，所以盐取用户名本身（已小写）。
 * 迭代 15 万次 PBKDF2-SHA256，取 256 位，拼成 pbkdf2$轮数$值 存库。
 *
 * 先走 WebCrypto（快）；拿不到 crypto.subtle 的场合（比如桌面版从自定义协议打开）
 * 退到纯 JS 实现，两边输出逐字节相同，所以同一账号在网页版、桌面版算出来的是同一串。
 */
export async function hashPassword(username: string, password: string): Promise<string> {
  const enc = new TextEncoder()
  const salt = `nf:v1:${username.trim().toLowerCase()}`
  const pwd = enc.encode(password.normalize('NFKC'))
  if (canHash()) {
    const key = await crypto.subtle.importKey('raw', pwd, 'PBKDF2', false, ['deriveBits'])
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: enc.encode(salt), iterations: 150000, hash: 'SHA-256' },
      key,
      256,
    )
    return `pbkdf2$150000$${bytesToBase64(new Uint8Array(bits))}`
  }
  return `pbkdf2$150000$${bytesToBase64(pbkdf2Sha256(pwd, enc.encode(salt), 150000))}`
}