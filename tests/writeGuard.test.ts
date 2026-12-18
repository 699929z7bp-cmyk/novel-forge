import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { changedByOther } from '../src/lib/writeGuard'

const T0 = 1_700_000_000_000
const T1 = T0 + 1234

test('三处写库共用同一判定：时间戳变了且内容不同 = 别人改过', () => {
  assert.deepEqual(changedByOther({ updatedAt: T1, content: '对方版' }, T0, '我的版'), {
    theirs: '对方版',
    at: T1,
  })
})

test('时间戳没变 = 自己的回声，不报冲突（即使内容被外部塞了别的东西）', () => {
  assert.equal(changedByOther({ updatedAt: T0, content: '对方版' }, T0, '我的版'), null)
})

test('时间戳变了但内容恰好相同 = 没有信息会被覆盖，不报冲突', () => {
  assert.equal(changedByOther({ updatedAt: T1, content: '同一版' }, T0, '同一版'), null)
})

test('库里没有这一行 = 章被删了，不是冲突，交给调用方处理', () => {
  assert.equal(changedByOther(null, T0, '我的版'), null)
  assert.equal(changedByOther(undefined, T0, '我的版'), null)
})

test('空内容也照常判定（空章也可能被别人写过）', () => {
  assert.deepEqual(changedByOther({ updatedAt: T1, content: '' }, T0, '我的版'), {
    theirs: '',
    at: T1,
  })
})
