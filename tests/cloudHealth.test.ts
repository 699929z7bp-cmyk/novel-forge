import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { probeCloud } from '../src/lib/cloudHealth'

/** 网关体检要分清「服务器没到」与「服务器到了但函数没部署」，否则逃生指引会指错方向。 */
test('云端体检：函数未部署算可达，提示云端版本旧，不误报断网', async () => {
  const saved = globalThis.fetch
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({
      code: 'DATABASE_PGRST202',
      message: 'Could not find the function public.nf_me without parameters in the schema cache',
    }), { status: 404, headers: { 'content-type': 'application/json' } })) as typeof fetch
  try {
    const h = await probeCloud()
    assert.equal(h.reachable, true)
    assert.match(h.reason, /还没更新到最新版/)
    assert.doesNotMatch(h.reason, /HTTP 404|连不上服务器/)
  } finally {
    globalThis.fetch = saved
  }
})

test('云端体检：请求根本没到服务器时仍明确说连不上', async () => {
  const saved = globalThis.fetch
  globalThis.fetch = (async () => {
    throw new Error('Failed to fetch')
  }) as typeof fetch
  try {
    const h = await probeCloud()
    assert.equal(h.reachable, false)
    assert.match(h.reason, /连不上服务器/)
  } finally {
    globalThis.fetch = saved
  }
})
