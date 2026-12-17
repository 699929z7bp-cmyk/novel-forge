import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { GID_TABLES } from '../src/db/gid'
import { TABLE_CN, tableCn } from '../src/lib/tableNames'

/**
 * 同步冲突卡会把表名直接念给作者听。漏一张表，界面上就会蹦出 `retention` 这种词，
 * 所以这条约束必须由测试盯着，而不是靠人记得加。
 */
test('同步表的中文名：每张 gid 表都有中文名', () => {
  const missing = GID_TABLES.filter((t) => !TABLE_CN[t])
  assert.deepEqual(missing, [], `这些表还没中文名：${missing.join(', ')}`)
})

test('同步表的中文名：不能等于表名本身', () => {
  for (const t of GID_TABLES) assert.notEqual(tableCn(t), t, `${t} 的中文名没填`)
})

test('同步表的中文名：没登记的原样返回，不硬造词', () => {
  assert.equal(tableCn('mystery'), 'mystery')
})
