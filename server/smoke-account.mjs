/**
 * 账号安全冒烟：真起一个服务端（PGlite 临时库），真打 HTTP，验证
 *   注册 → 改密（旧密失败 / 新密成功 / 另一台设备被踢）→ 找回密码
 *   → 注销（冷静期内可撤销）→ 冷静期过后清理函数真删。
 *
 * 跑法：node server/smoke-account.mjs
 * 不需要网络，也不需要真邮件服务（NF_RESET_SHOW_CODE=1 才把码回给前端）。
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const root = path.resolve(import.meta.dirname)
const dataDir = mkdtempSync(path.join(tmpdir(), 'nf-smoke-'))
const PGURL = `file://${dataDir.replace(/\\/g, '/')}`
const PORT = Number(process.env.SMOKE_PORT ?? 8799)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const srv = spawn(process.execPath, ['src/index.ts'], {
  cwd: root,
  stdio: 'pipe',
  env: { ...process.env, PORT: String(PORT), PGDATA: PGURL, NF_RESET_SHOW_CODE: '1', NF_MAIL_KEY: '' },
})
srv.stderr.on('data', (b) => process.stderr.write(`[srv] ${b}`))
srv.stdout.on('data', (b) => process.stdout.write(`[srv] ${b}`))
let stopped = false
const stop = async () => {
  if (stopped) return
  stopped = true
  srv.kill()
  await sleep(800)
}
process.on('exit', () => { try { srv.kill() } catch { /* 已退出 */ } rmSync(dataDir, { recursive: true, force: true }) })

for (let i = 0; i < 200; i++) {
  try { if ((await fetch(`${BASE}/health`)).ok) break } catch { await sleep(250) }
}
await sleep(600)

let bad = 0
const ok = (name, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`)
  if (!cond) bad++
}

const rpc = async (fn, body = {}, token = '') => {
  const res = await fetch(`${BASE}/v1/rdb/rest/rpc/${fn}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { 'x-client-info': token } : {}) },
    body: JSON.stringify(body),
  })
  let json = null
  try { json = await res.json() } catch { json = null }
  return { status: res.status, json }
}

/** 前端同款哈希：PBKDF2-SHA256 15 万轮，盐是 nf:v1:<小写用户名> */
const hash = async (user, pw) => {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode(`nf:v1:${user.toLowerCase()}`), iterations: 150000, hash: 'SHA-256' },
    key,
    256,
  )
  return `pbkdf2$150000$${Buffer.from(bits).toString('base64')}`
}

const U = '冒烟用户'
const P1 = 'old-pass-111111'
const P2 = 'new-pass-222222'
const P3 = 'reset-pass-3333'
const h1 = await hash(U, P1)

const reg = await rpc('nf_register', { p_username: U, p_hash: h1 })
ok('注册成功并拿到令牌', reg.status === 200 && !!reg.json?.token, JSON.stringify(reg.json).slice(0, 120))
const tokA = reg.json?.token ?? ''

const si = await rpc('nf_signin', { p_username: U, p_hash: h1 })
ok('第二台设备能登录', si.status === 200 && !!si.json?.token)
const tokB = si.json?.token ?? ''
ok('正常登录不算 restored', si.json?.restored === false)

const se = await rpc('nf_set_email', { p_email: 'Smoke@Example.com' }, tokA)
ok('绑邮箱成功且转小写', se.status === 200 && se.json?.email === 'smoke@example.com', JSON.stringify(se.json))
const badMail = await rpc('nf_set_email', { p_email: 'not-an-email' }, tokA)
ok('坏邮箱被拒（22023 → 400）', badMail.status === 400, String(badMail.status))

const cpBad = await rpc('nf_change_password', { p_old: 'wrong', p_new: await hash(U, P2) }, tokA)
ok('原密码错时改密被拒', cpBad.status === 401, String(cpBad.status))
const cp = await rpc('nf_change_password', { p_old: h1, p_new: await hash(U, P2) }, tokA)
ok('改密成功', cp.status === 200 && cp.json?.ok === true, JSON.stringify(cp.json))
ok('另一台设备令牌被作废', (cp.json?.revoked ?? 0) >= 1, `revoked=${cp.json?.revoked}`)
const meB = await rpc('nf_me', {}, tokB)
ok('被踢的设备请求变 401', meB.status === 401, String(meB.status))
const meA = await rpc('nf_me', {}, tokA)
ok('当前设备仍然登录', meA.status === 200 && meA.json?.username === U)

const siOld = await rpc('nf_signin', { p_username: U, p_hash: h1 })
ok('旧密码登录失败', siOld.status === 401, String(siOld.status))
const siNew = await rpc('nf_signin', { p_username: U, p_hash: await hash(U, P2) })
ok('新密码登录成功', siNew.status === 200 && !!siNew.json?.token)
const tokC = siNew.json?.token ?? ''

const ask = await rpc('nf_reset_ask', { p_username: U })
ok('找回接口返回统一形状', ask.status === 200 && ask.json?.ok === true, JSON.stringify(ask.json))
const code = ask.json?.code ?? ''
ok('自托管开关下能拿到 6 位码', /^\d{6}$/.test(code), code)
const askGhost = await rpc('nf_reset_ask', { p_username: '根本不存在的人' })
ok('不存在的账号回同一形状（防枚举）', askGhost.status === 200 && askGhost.json?.ok === true && !askGhost.json?.code)
const askAgain = await rpc('nf_reset_ask', { p_username: U })
ok('60 秒内重复请求被节流（无码）', !askAgain.json?.code, JSON.stringify(askAgain.json))

const rcBad = await rpc('nf_reset_confirm', { p_username: U, p_code: code === '000000' ? '111111' : '000000', p_hash: await hash(U, P3) })
ok('错码被拒', rcBad.status === 400, String(rcBad.status))
const rc = await rpc('nf_reset_confirm', { p_username: U, p_code: code, p_hash: await hash(U, P3) })
ok('正确验证码重置成功', rc.status === 200 && rc.json?.ok === true, JSON.stringify(rc.json))
const meC = await rpc('nf_me', {}, tokC)
ok('重置后旧令牌全失效', meC.status === 401, String(meC.status))
const siR = await rpc('nf_signin', { p_username: U, p_hash: await hash(U, P3) })
ok('重置后的新密码能登录', siR.status === 200 && !!siR.json?.token)
const tokD = siR.json?.token ?? ''
const rcAgain = await rpc('nf_reset_confirm', { p_username: U, p_code: code, p_hash: await hash(U, 'another-pass-4444') })
ok('验证码一次性：用过即废', rcAgain.status === 400, String(rcAgain.status))

const delBad = await rpc('nf_delete_account', { p_username: '别人', p_hash: await hash(U, P3) }, tokD)
ok('注销时用户名不对被拒', delBad.status === 401, String(delBad.status))
const del = await rpc('nf_delete_account', { p_username: U, p_hash: await hash(U, P3) }, tokD)
ok('注销成功并给出冷静期', del.status === 200 && !!del.json?.purgeAfter, JSON.stringify(del.json))
const afterDel = await rpc('nf_me', {}, tokD)
ok('注销后原令牌失效', afterDel.status === 401, String(afterDel.status))
const inGrace = await rpc('nf_signin', { p_username: U, p_hash: await hash(U, P3) })
ok('冷静期内登录可撤销注销', inGrace.status === 200 && inGrace.json?.restored === true, JSON.stringify(inGrace.json).slice(0, 120))

// 之后要独占数据库：先关服务，再直连同一个数据目录
await stop()
const { PGlite } = await import('@electric-sql/pglite')
const lite = new PGlite(PGURL)
await lite.waitReady
await lite.query("update nf_users set deleted_at = now() - interval '8 days' where lower(username) = lower($1)", [U])
let lateCode = ''
try {
  await lite.query('select nf_signin($1::text, $2::text) as r', [U, await hash(U, P3)])
} catch (e) {
  lateCode = String(e?.code ?? e?.message ?? '')
}
ok('超过 7 天不能再登录（42501）', lateCode === '42501', lateCode)
const purge = await lite.query('select nf_purge_deleted() as r')
ok('清理函数真删了账号', (purge.rows?.[0]?.r?.purged ?? 0) >= 1, JSON.stringify(purge.rows?.[0]?.r))
const left = await lite.query('select count(*)::int as n from nf_users')
ok('库里已经没有这个账号', left.rows?.[0]?.n === 0, JSON.stringify(left.rows?.[0]))
const orphan = await lite.query('select count(*)::int as n from nf_tokens')
ok('令牌也没留孤儿', orphan.rows?.[0]?.n === 0, JSON.stringify(orphan.rows?.[0]))
const audit = await lite.query('select count(*)::int as n from nf_audit')
ok('审计里也没留残留（没有假删除）', audit.rows?.[0]?.n === 0, JSON.stringify(audit.rows?.[0]))
const proj = await lite.query('select count(*)::int as n from nf_projects')
ok('云端书库行被级联删掉', proj.rows?.[0]?.n === 0, JSON.stringify(proj.rows?.[0]))
await lite.close()

console.log(bad ? `\n${bad} 项失败` : '\n全部通过')
process.exit(bad ? 1 : 0)
