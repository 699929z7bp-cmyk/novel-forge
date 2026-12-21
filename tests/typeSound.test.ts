import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_TYPE_VOLUME, clicksFor, normalizeTypeVolume, normalizeTypeVoice } from '../src/lib/typeSound'

test('typeSound: 没存过时用默认音量，不是静音', () => {
  assert.equal(normalizeTypeVolume(null), DEFAULT_TYPE_VOLUME)
  assert.equal(normalizeTypeVolume(''), DEFAULT_TYPE_VOLUME)
  assert.ok(DEFAULT_TYPE_VOLUME > 0)
})

test('typeSound: 老版本存的连续音量吸附到三档（0.35 读成「轻」而不是 0.35）', () => {
  assert.equal(normalizeTypeVolume('0.35'), 0.5)
  assert.equal(normalizeTypeVolume('0.2'), 0)
  assert.equal(normalizeTypeVolume('0.7'), 1)
  assert.equal(normalizeTypeVolume('0.9'), 1)
  assert.equal(normalizeTypeVolume('0.5'), 0.5)
})

test('typeSound: 0 是真静音，要能关掉', () => {
  assert.equal(normalizeTypeVolume('0'), 0)
})

test('typeSound: 越界与脏数据都收回 0..1', () => {
  assert.equal(normalizeTypeVolume('5'), 1)
  assert.equal(normalizeTypeVolume('-2'), DEFAULT_TYPE_VOLUME)
  assert.equal(normalizeTypeVolume('abc'), DEFAULT_TYPE_VOLUME)
  assert.equal(normalizeTypeVolume('0.7'), 1) // 0.7 已经进「响」档，吸附出来就是 1，不再原样返回
})

test('typeSound: 音色只认三种，脏数据退回机械', () => {
  assert.equal(normalizeTypeVoice('mech'), 'mech')
  assert.equal(normalizeTypeVoice('type'), 'type')
  assert.equal(normalizeTypeVoice('soft'), 'soft')
  assert.equal(normalizeTypeVoice('rock'), 'mech')
  assert.equal(normalizeTypeVoice(null), 'mech')
  assert.equal(normalizeTypeVoice(''), 'mech')
})

test('typeSound: 一次上屏多个字最多响三声（不然粘贴会放鞭炮）', () => {
  assert.equal(clicksFor(0), 0)
  assert.equal(clicksFor(1), 1)
  assert.equal(clicksFor(3), 3)
  assert.equal(clicksFor(4), 3)
  assert.equal(clicksFor(500), 3)
  assert.equal(clicksFor(-1), 0)
})
