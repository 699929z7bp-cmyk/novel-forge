#!/usr/bin/env node
/**
 * 授权码签发（只在服务器本地跑，不经过公网 RPC）。
 *
 * 为什么是本地脚本而不是 HTTP 接口：签发 = 往 nf_licenses 表写一行，
 * 谁拿到这个能力谁就能发码。放在命令行、靠「能登录这台机器」来授权，
 * 比在公网开一个带管理员密钥的接口少一个暴露面。
 *
 * 用法（在 server/ 目录下）：
 *   node scripts/issue-license.mjs --plan pro --seats 3 --note "张三 2026 年度"
 *   node scripts/issue-license.mjs --plan studio --seats 10 --expires 2027-12-31 --count 5
 *   node scripts/issue-license.mjs --code MOGAO-ABCD-EFGH-JKLM --plan free --revoke
 *
 * 码的格式 MOGAO-XXXX-XXXX-XXXX，用 crypto 从 32 个无歧义字符里取 12 位拼成，
 * 不编码任何信息（不做本地校验和），有效性完全由数据库里的那一行决定。
 * 同一台机器连的是同一份库（本地 PGlite 或 DATABASE_URL 的 Postgres），
 * 签发后让用户登录同一账号，在「套餐与席位」页点校验即可绑定。
 */
import { randomBytes } from 'node:crypto'
import { initDb, q } from '../src/db.ts'

// 去掉 0/O/1/I 这类易混字符，码靠人工抄写，视觉歧义要剔掉
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function randomCode() {
  const bytes = randomBytes(12)
  const seg = (i) =>
    Array.from(bytes.slice(i * 4, i * 4 + 4))
      .map((b) => ALPHABET[b % ALPHABET.length])
      .join('')
  return `MOGAO-${seg(0)}-${seg(1)}-${seg(2)}`
}

const norm = (s) => s.trim().toUpperCase().replace(/\s+/g, '')

function parseArgs(argv) {
  const out = { count: 1 }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--plan') out.plan = argv[++i]?.toLowerCase()
    else if (a === '--seats') out.seats = Number(argv[++i])
    else if (a === '--note') out.note = argv[++i]
    else if (a === '--expires') out.expires = argv[++i]
    else if (a === '--code') out.code = argv[++i]
    else if (a === '--count') out.count = Number(argv[++i])
    else if (a === '--revoke') out.revoke = true
    else if (a === '--help' || a === '-h') out.help = true
    else {
      console.error(`不认识的参数：${a}`)
      process.exit(2)
    }
  }
  return out
}

function usage() {
  console.log(`授权码签发（服务器本地运行）

用法：
  node scripts/issue-license.mjs --plan pro --seats 3 --note "张三 2026 年度"
  node scripts/issue-license.mjs --plan studio --seats 10 --expires 2027-12-31 --count 5
  node scripts/issue-license.mjs --code MOGAO-ABCD-EFGH-JKLM --revoke

参数：
  --plan     套餐：free / pro / studio（默认 studio）
  --seats    席位上限（默认 1）
  --note     备注，只给自己看，不发给用户
  --expires  过期日期 YYYY-MM-DD（默认永不过期）
  --count    一次生成几枚（默认 1）
  --code     指定已有码（用于撤销）
  --revoke   撤销 --code 指定的码，撤销后立刻失效
`)
}

function fail(msg) {
  console.error(`错误：${msg}`)
  process.exit(1)
}

const args = parseArgs(process.argv.slice(2))
if (args.help) {
  usage()
  process.exit(0)
}

await initDb()

if (args.revoke) {
  if (!args.code) fail('--revoke 必须配 --code')
  const code = norm(args.code)
  const r = await q('update nf_licenses set revoked_at = now() where code = $1 returning code', [code])
  if (!r.length) fail(`没有这枚码：${code}`)
  console.log(`已撤销：${code}`)
  process.exit(0)
}

if (args.code) fail('签发新码不要传 --code；撤销已有码用 --revoke --code')

const plan = args.plan ?? 'studio'
if (!['free', 'pro', 'studio'].includes(plan)) fail(`--plan 只能是 free / pro / studio，收到：${plan}`)
const seats = Number.isFinite(args.seats) ? Math.max(1, Math.floor(args.seats)) : plan === 'studio' ? 10 : 1
if (!Number.isInteger(args.count) || args.count < 1 || args.count > 100) fail('--count 要在 1–100 之间')

let expires = null
if (args.expires) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(args.expires)) fail('--expires 格式要 YYYY-MM-DD')
  expires = `${args.expires}T23:59:59Z`
  if (Number.isNaN(Date.parse(expires))) fail('--expires 不是有效日期')
}

console.log(`签发 ${args.count} 枚 · ${plan} · ${seats} 席${expires ? ` · 到期 ${args.expires}` : ' · 永不过期'}`)
console.log('把这些码发给作者，让他在「套餐与席位」页填写校验：')
for (let i = 0; i < args.count; i++) {
  // 极小概率撞码（32^12 的空间），重试直到插入成功
  let code = ''
  for (let tries = 0; tries < 10; tries++) {
    const candidate = randomCode()
    try {
      await q(
        'insert into nf_licenses(code, plan, seats, note, expires_at) values ($1,$2,$3,$4,$5)',
        [candidate, plan, seats, args.note ?? null, expires],
      )
      code = candidate
      break
    } catch (e) {
      // 23505 = 主键冲突，换一枚；其它错误直接抛
      if (e?.code !== '23505') throw e
    }
  }
  if (!code) fail('连续 10 次撞码，请重跑')
  console.log(`  ${code}`)
}
console.log('提示：码只在数据库里以「是否有效」存在，本地改前端代码造不出有效码。')
