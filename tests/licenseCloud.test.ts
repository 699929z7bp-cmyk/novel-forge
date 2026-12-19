import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { redeemLicense, fetchLicenseStatus } from '../src/lib/licenseCloud'

// 测试打包后跑在临时目录，按 cwd 找项目根（同 settingsRegistry.test.ts）
const root = process.cwd()
const read = (p: string) => readFileSync(path.join(root, p), 'utf8')

test('授权码：未登录时验签不发起请求，给出登录提示', async () => {
  // support 里没有写 nf:sync-token，readSettings() 返回 null
  localStorage.removeItem('nf:sync-token')
  const r = await redeemLicense('MOGAO-ABCD-EFGH-JKLM')
  assert.equal(r.ok, false)
  assert.match(r.message ?? '', /登录/)
  const s = await fetchLicenseStatus()
  assert.equal(s.valid, false)
  assert.equal(s.reason, 'signed_out')
})

test('授权码：页面不再调用本地 verifyKey，改走服务端 RPC', () => {
  const page = read('src/pages/LicensePage.tsx')
  assert.ok(!page.includes('verifyKey'), '页面不该再用本地校验和自证')
  assert.ok(page.includes('redeemLicense'), '页面应走服务端验签')

  const cloud = read('src/lib/licenseCloud.ts')
  assert.ok(cloud.includes("'nf_license_redeem'"), '必须调服务端验签函数')
  assert.ok(cloud.includes("'nf_license_status'"), '必须能查服务端授权状态')
  assert.ok(cloud.includes('savePlan'), '验签通过后才更新本机展示档位')

  // 服务端确实把这两个函数放进了 RPC 白名单
  const rpc = read('server/src/rpc.ts')
  assert.ok(rpc.includes('nf_license_redeem:'), 'redeem 要在白名单')
  assert.ok(rpc.includes('nf_license_status:'), 'status 要在白名单')
})
