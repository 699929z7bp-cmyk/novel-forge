import test from 'node:test'
import assert from 'node:assert/strict'
import { allow, allowGateway, pickClientIp, reset } from '../src/ratelimit.ts'

test('限流：额度内放行，超过就挡', () => {
  reset()
  const t0 = 1_000_000
  for (let i = 0; i < 3; i++) assert.equal(allow('u1', 3, t0 + i), true, `第 ${i + 1} 次应放行`)
  assert.equal(allow('u1', 3, t0 + 10), false, '第 4 次必须挡')
})

test('限流：不同用户互不影响', () => {
  reset()
  const t0 = 2_000_000
  assert.equal(allow('a', 1, t0), true)
  assert.equal(allow('a', 1, t0 + 1), false)
  assert.equal(allow('b', 1, t0 + 2), true, 'b 的额度不能被 a 用掉')
})

test('限流：过了一分钟就恢复', () => {
  reset()
  const t0 = 3_000_000
  assert.equal(allow('c', 1, t0), true)
  assert.equal(allow('c', 1, t0 + 59_000), false)
  assert.equal(allow('c', 1, t0 + 61_000), true, '窗口滑过去就该放过')
})

test('来源 IP：伪造的 XFF 刷不掉限流桶（P1-4）', () => {
  // 反代网段的 XFF 可信：Caddy 已用 header_up 覆盖，这里是它写下的真实客户端 IP
  assert.equal(pickClientIp('172.18.0.5', '1.2.3.4'), '1.2.3.4', '可信反代来的 XFF 采信')
  assert.equal(pickClientIp('127.0.0.1', '9.9.9.9'), '9.9.9.9', '本机反代的 XFF 采信')
  // 公网直连 api（绕过 Caddy）：XFF 不可信，一律用 socket 对端地址
  assert.equal(pickClientIp('203.0.113.7', '1.2.3.4'), '203.0.113.7', '公网来源的伪造 XFF 被忽略')
  assert.equal(pickClientIp('203.0.113.7', '8.8.8.8'), '203.0.113.7', '换个假的还是同一个 IP')
  assert.equal(pickClientIp('', ''), 'unknown')

  // 关键断言：同一个公网 socket 换一百个假 XFF，仍落在同一个限流桶，10/分 照挡
  reset()
  const t0 = 4_000_000
  const socket = '203.0.113.7'
  for (let i = 0; i < 10; i++) {
    const spoofed = `${i}.${i}.${i}.${i}`
    assert.equal(allowGateway(pickClientIp(socket, spoofed), 'nf_signin', 10, t0 + i), true, `第 ${i + 1} 次放行`)
  }
  assert.equal(allowGateway(pickClientIp(socket, '250.250.250.250'), 'nf_signin', 10, t0 + 10), false, '第 11 次必挡')
  // 另一个真 IP 不受影响：桶是按真实来源分的，不是被某个人全局堵死
  assert.equal(allowGateway(pickClientIp('203.0.113.8', undefined), 'nf_signin', 10, t0 + 10), true)
})
