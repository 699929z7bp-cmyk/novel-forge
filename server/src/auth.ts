import { createHash, createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto'

const SECRET = process.env.JWT_SECRET ?? 'dev-secret-change-me'
const PEPPER = process.env.CODE_PEPPER ?? 'dev-pepper'

const b64 = (x: string | Buffer) => Buffer.from(x).toString('base64url')

export function newCode(): string {
  return String(randomInt(0, 1000000)).padStart(6, '0')
}

export function hashCode(email: string, code: string): string {
  return createHash('sha256').update(`${PEPPER}:${email}:${code}`).digest('hex')
}

/**
 * 密码哈希：scrypt + 每账号独立盐。
 * 存成 `scrypt$<salt>$<key>`，换算法时按前缀认，不用改表。
 */
export function hashPassword(pw: string): string {
  const salt = randomBytes(16).toString('hex')
  const key = scryptSync(pw, `${PEPPER}:${salt}`, 64).toString('hex')
  return `scrypt$${salt}$${key}`
}

export function verifyPassword(pw: string, stored: string): boolean {
  const [alg, salt, key] = String(stored ?? '').split('$')
  if (alg !== 'scrypt' || !salt || !key) return false
  const got = scryptSync(pw, `${PEPPER}:${salt}`, 64)
  const want = Buffer.from(key, 'hex')
  if (want.length !== got.length) return false
  return timingSafeEqual(got, want)
}

export function signToken(uid: string, ttlSec = 30 * 86400): string {
  const h = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const p = b64(JSON.stringify({ uid, exp: Math.floor(Date.now() / 1000) + ttlSec }))
  const s = createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')
  return `${h}.${p}.${s}`
}

export function verifyToken(token: string): string | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [h, p, s] = parts
  const want = createHmac('sha256', SECRET).update(`${h}.${p}`).digest()
  let got: Buffer
  try {
    got = Buffer.from(s, 'base64url')
  } catch {
    return null
  }
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null
  try {
    const body = JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) as { uid?: string; exp?: number }
    if (!body.uid || !body.exp || body.exp * 1000 < Date.now()) return null
    return body.uid
  } catch {
    return null
  }
}

