import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { BACKUP_APP, decryptEnvelope, encryptPayload, readBackupFile, validatePayload } from '../src/lib/backup'

/** 一份最小可用备份：够 validatePayload 过，不含需要真库的行 */
const base = () => ({
  app: BACKUP_APP,
  version: 1 as const,
  exportedAt: new Date('2026-12-15T05:00:00.000Z').toISOString(),
  data: { projects: [{ gid: 'g1', title: '甲' }], chapters: [] } as unknown as Record<string, unknown>,
})

test('加密备份：同一个密码能原样解回来', async () => {
  const p = base()
  const env = await encryptPayload(p, 'correct horse battery')
  assert.equal(env.version, 2)
  assert.equal(env.enc, 'AES-GCM')
  assert.ok(env.salt && env.iv && env.data, '盐 / IV / 密文都得在')
  assert.equal(JSON.stringify(env).includes('甲'), false, '密文里不该有明文')
  const back = await decryptEnvelope(env, 'correct horse battery')
  assert.deepEqual(back, p)
})

test('加密备份：密码错了就给一句人话，不是堆栈', async () => {
  const env = await encryptPayload(base(), 'right-password')
  await assert.rejects(() => decryptEnvelope(env, 'wrong-password'), /密码不对/)
})

test('加密备份：每次导出的盐和 IV 都不一样', async () => {
  const a = await encryptPayload(base(), 'same-password')
  const b = await encryptPayload(base(), 'same-password')
  assert.notEqual(a.salt, b.salt)
  assert.notEqual(a.iv, b.iv)
  assert.notEqual(a.data, b.data)
})

test('导入时能认出这是加密包，并带上概览', async () => {
  const env = await encryptPayload(base(), 'pw-123456')
  const file = new File([JSON.stringify(env)], 'enc.json', { type: 'application/json' })
  const r = await readBackupFile(file)
  assert.ok(r.encrypted, '加密包要把信封交回来')
  assert.equal(r.payload, null, '加密包不该自动解密')
  assert.ok(r.stats, '没解密也要能显示「里面大概有什么」')
  assert.equal(r.stats?.projects, 1)
})

test('明文包仍然直读，不强制升级', async () => {
  const file = new File([JSON.stringify(base())], 'plain.json', { type: 'application/json' })
  const r = await readBackupFile(file)
  assert.equal(r.encrypted, null, '明文包没有信封')
  assert.equal(r.payload?.app, BACKUP_APP)
})

test('改一个字节就解不开（AEAD 不是摆设）', async () => {
  const env = await encryptPayload(base(), 'pw-123456')
  const raw = Buffer.from(env.data, 'base64')
  raw[Math.floor(raw.length / 2)] ^= 0xff
  await assert.rejects(() => decryptEnvelope({ ...env, data: raw.toString('base64') }, 'pw-123456'), /密码不对/)
})

test('validatePayload 仍然挡住坏结构', () => {
  assert.throws(() => validatePayload({ app: BACKUP_APP, data: { chapters: {} } }), /chapters 不是列表/)
  assert.throws(() => validatePayload({ app: 'other', data: {} }), /不是本软件导出的备份文件/)
})
