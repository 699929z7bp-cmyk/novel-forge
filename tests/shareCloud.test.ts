import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { publishShare, revokeShareCloud } from '../src/lib/shareCloud'
import { loadShare } from '../src/lib/share'

const root = process.cwd()
const read = (p: string) => readFileSync(path.join(root, p), 'utf8')

test('分享上云：未登录不发起上传 / 作废，返回 false（本机链接照常可用）', async () => {
  localStorage.removeItem('nf:sync-token')
  const doc = { project: '青蚨记', meta: [], counts: [], sections: [], generatedAt: 1 }
  assert.equal(await publishShare('23456789abcdefgh', '青蚨记', '作者', doc as any, 1), false)
  assert.equal(await revokeShareCloud('23456789abcdefgh'), false)
})

test('分享：格式不对的 token 直接报 missing，不发云端请求（离线也不误报）', async () => {
  localStorage.removeItem('nf:sync-token')
  const r = await loadShare('nope-nope-nope')
  assert.equal(r.ok, false)
  if (!r.ok) assert.equal(r.reason, 'missing')
})

test('分享：云端函数没部署时说 unavailable，不误报成离线或链接作废', async () => {
  const saved = globalThis.fetch
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({
      code: 'PGRST202',
      message: 'Could not find the function public.nf_share_get',
    }), { status: 404, headers: { 'content-type': 'application/json' } })) as typeof fetch
  try {
    const r = await loadShare('23456789abcdefgh')
    assert.equal(r.ok, false)
    if (!r.ok) assert.equal(r.reason, 'unavailable')
  } finally {
    globalThis.fetch = saved
  }
})

test('分享上云：服务端表 / 函数 / grant 与 RPC 白名单齐全', () => {
  const sql = read('server/sql/cloud.sql')
  assert.ok(/create table if not exists nf_shares/.test(sql), '要有分享表')
  assert.ok(sql.includes('nf_share_put'), '上传函数')
  assert.ok(sql.includes('nf_share_get'), '读取函数')
  assert.ok(sql.includes('nf_share_view'), '浏览计数函数')
  assert.ok(sql.includes('nf_share_revoke'), '作废函数')
  assert.ok(/grant execute on function nf_share_get\(text\) to anon/.test(sql), '读要匿名 grant')
  assert.ok(/grant execute on function nf_share_put\(text, text, text, jsonb, int\) to anon/.test(sql), '写函数也要 grant（鉴权在函数里用 nf_need_uid 判）')

  const rpc = read('server/src/rpc.ts')
  for (const fn of ['nf_share_put', 'nf_share_get', 'nf_share_view', 'nf_share_revoke']) {
    assert.ok(rpc.includes(`${fn}:`), `${fn} 要在 RPC 白名单`)
  }
})

test('分享上云：读接口匿名、写/作废要登录，且只有 owner 能作废', () => {
  const sql = read('server/sql/cloud.sql')
  const put = sql.slice(sql.indexOf('create or replace function nf_share_put'), sql.indexOf('create or replace function nf_share_get'))
  const get = sql.slice(sql.indexOf('create or replace function nf_share_get'), sql.indexOf('create or replace function nf_share_view'))
  const revoke = sql.slice(sql.indexOf('create or replace function nf_share_revoke'), sql.indexOf('grant execute on function nf_license_redeem'))
  assert.ok(put.includes('nf_need_uid'), '上传要登录')
  assert.ok(!get.includes('nf_need_uid'), '读不能查登录——编辑没账号也能打开')
  assert.ok(revoke.includes('nf_need_uid'), '作废要登录')
  assert.ok(revoke.includes('owner <> u'), '只有 owner 能作废')
})

test('分享上云：前端接线——建链接上云、本机没有回退云端、UI 文案不再说"仅本机"', () => {
  const ui = read('src/components/SettingBibleMenu.tsx')
  assert.ok(ui.includes('createShare(projectId, \'作者\', true)'), '建链接要带 publish')
  assert.ok(ui.includes('readSettings'), '按登录态提示能否上云')

  const share = read('src/lib/share.ts')
  assert.ok(share.includes("import('./shareCloud')"), 'loadShare / revoke 要能回退云端')
  assert.ok(share.includes('fromCloud'), '云端读回要打标记')

  const page = read('src/pages/SharePage.tsx')
  assert.ok(!page.includes('换设备打不开'), '不能再写换设备打不开')
  assert.ok(page.includes('offline'), '断网要说 offline，不能误报成作废')
  assert.ok(page.includes('unavailable'), '云端函数没部署要说 unavailable，不能误报成断网')
})
