import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { redeemLicense, fetchLicenseStatus } from '../src/lib/licenseCloud'
import { CloudError, isMissingFunction } from '../src/lib/cloud'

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
  // 0.8.6：授权码面板从独立页并进设置「账号与安全」，内容不变，路径跟着搬
  const page = read('src/components/settings/LicensePanel.tsx')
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

test('云端没部署授权函数：说清「还没开通」，不误报成码无效或断网', async () => {
  localStorage.setItem('nf:sync-token', 'tok-missing-fn')
  const saved = globalThis.fetch
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({
      code: 'PGRST202',
      message: 'Could not find the function public.nf_license_status',
    }), { status: 404, headers: { 'content-type': 'application/json' } })) as typeof fetch
  try {
    const status = await fetchLicenseStatus()
    assert.equal(status.valid, false)
    assert.equal(status.reason, 'unavailable')

    const r = await redeemLicense('MOGAO-ABCD-EFGH-JKLM')
    assert.equal(r.ok, false)
    assert.match(r.message ?? '', /云端还没开通授权校验/)
    assert.doesNotMatch(r.message ?? '', /Could not find|PGRST202/)

    assert.equal(isMissingFunction(new CloudError(404, 'x', 'PGRST202')), true)
    // 线上网关实际回的是 DATABASE_PGRST202（2026-12-19 匿名实测），不能只认裸码
    assert.equal(isMissingFunction(new CloudError(404, 'x', 'DATABASE_PGRST202')), true)
    assert.equal(isMissingFunction(new CloudError(0, '连不上云端')), false)
  } finally {
    globalThis.fetch = saved
    localStorage.removeItem('nf:sync-token')
  }
})
