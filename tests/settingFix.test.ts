import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db, now } from '../src/db/db'
import { applyFixes, summarizeFixes } from '../src/lib/settingFix'
import { historyOf } from '../src/lib/settingHistory'
import { makeProject } from './support'

/**
 * U-4：自检一键修复。
 *
 * 批次 B 把四类收成两类（夹卷号、补释放卷），因为另外两类会造出假数据：
 *   - 「没名字 → 自动起名」把「缺一个事实」改成「有一个事实」，假名会进索引 / AI / 导出
 *   - 「全书套一个单位」把逐条语义不同的数值一起写错，而且错得很整齐
 * 所以这里除了钉住留下的两类，还要钉住「那两类不再提供」。
 *
 * 钉死五件事：
 *   1. 只报两类，自动起名 / 统一单位不出现在面板里
 *   2. 标了不存在的卷：夹到 1..卷数
 *   3. 没标释放卷：套作者选的卷
 *   4. 能整体撤销
 *   5. 同一批再跑一遍是 0 改动（幂等）
 */

const term = (pid: number, name: string, over: Record<string, unknown> = {}) => ({
  projectId: pid, name, aliases: [], kind: '组织', definition: 'x', note: '', revealVolume: 1,
  createdAt: now(), updatedAt: now(), ...over,
})

const numeric = (pid: number, name: string, value: number, unit: string, over: Record<string, unknown> = {}) => ({
  projectId: pid, name, value, unit, note: '', createdAt: now(), updatedAt: now(), ...over,
})

const clean = async (pid: number) => {
  for (const t of ['terms', 'factions', 'goldenFingers', 'numericFacts', 'worldDims', 'powerSystems', 'settingHistory'] as const) {
    await (db as unknown as Record<string, { where: (k: string) => { equals: (v: number) => { delete: () => Promise<unknown> } } }>)[t]
      .where('projectId')
      .equals(pid)
      .delete()
  }
  await db.projects.delete(pid)
}

test('U-4 只收两类：自动起名 / 统一单位 不再出现在面板里', () => {
  const out = summarizeFixes([
    { kind: 'unnamed', table: 'terms', id: 1 },
    { kind: 'empty', table: 'terms', id: 2 },
    { kind: 'unit', table: 'numerics', id: 3 },
    { kind: 'faction', table: 'factions', id: 4 },
    { kind: 'range', table: 'terms', id: 5 },
    { kind: 'volume', table: 'terms', id: 6 },
    { kind: 'ghost', table: 'factions', id: 7 },
  ])
  assert.deepEqual(out.map((o) => o.kind), ['range', 'volume'])
  assert.equal(out.find((o) => o.kind === 'volume')?.needs, 'volume')
  // 没有单位输入了，也就不会再有 needs === 'unit'
  assert.equal(out.some((o) => (o as { needs?: string }).needs === 'unit'), false)
})

test('U-4 没名字不再自动补：面板不提供，硬跑也不写库', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  const a = (await db.terms.add(term(pid, '') as never)) as number
  const res = await applyFixes([{ kind: 'unnamed', table: 'terms', id: a }], { kinds: [] as never })
  assert.equal(res.changed, 0)
  assert.equal((await db.terms.get(a))?.name, '', '缺名字就得作者自己起，机器不编')
  await clean(pid)
})

test('U-4 标了不存在的卷：夹到 1..卷数；没标释放卷：套作者选的卷', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  const over = (await db.terms.add(term(pid, '太早', { revealVolume: 9 }) as never)) as number
  const none = (await db.terms.add(term(pid, '没标', { revealVolume: null }) as never)) as number

  const res = await applyFixes(
    [
      { kind: 'range', table: 'terms', id: over },
      { kind: 'volume', table: 'terms', id: none },
    ],
    { kinds: ['range', 'volume'], volume: 2, volumeCount: 3 },
  )
  assert.equal(res.changed, 2)
  assert.equal((await db.terms.get(over))?.revealVolume, 3, '第 9 卷夹到第 3 卷')
  assert.equal((await db.terms.get(none))?.revealVolume, 2)
  assert.equal((await historyOf('terms', over)).length, 1, '每处都留历史')
  await clean(pid)
})

test('U-4 单位不被批量套：已经有单位的行保持原样，没单位的也不会被填', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  const a = (await db.numericFacts.add(numeric(pid, '城墙高', 3, '') as never)) as number
  const c = (await db.numericFacts.add(numeric(pid, '人数', 60, '人') as never)) as number

  // 传 unit 也不该被套：这一类的入口已经删了
  const res = await applyFixes([{ kind: 'unit', table: 'numerics', id: a }], {
    kinds: ['unit'] as never,
    volume: 1,
  })
  assert.equal(res.changed, 0)
  assert.equal((await db.numericFacts.get(a))?.unit, '', '缺单位就得逐条补，不被统一套用')
  assert.equal((await db.numericFacts.get(c))?.unit, '人')
  await clean(pid)
})

test('U-4 撤销：把这次动过的行原样写回去', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  const a = (await db.terms.add(term(pid, '太早', { revealVolume: 9 }) as never)) as number
  const res = await applyFixes([{ kind: 'range', table: 'terms', id: a }], { kinds: ['range'], volumeCount: 3 })
  assert.equal(res.changed, 1)
  assert.equal((await db.terms.get(a))?.revealVolume, 3)

  const n = await res.undo()
  assert.equal(n, 1)
  assert.equal((await db.terms.get(a))?.revealVolume, 9, '退回原来的第 9 卷')
  assert.equal((await historyOf('terms', a)).length, 2, '撤销也留一版历史')
  await clean(pid)
})

test('U-4 撤销：同一行被修两次（夹卷号 + 补释放卷），退回到最早那一版', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  const a = (await db.terms.add(term(pid, '两处都错', { revealVolume: 9 }) as never)) as number
  const res = await applyFixes(
    [
      { kind: 'range', table: 'terms', id: a },
      { kind: 'volume', table: 'terms', id: a },
    ],
    { kinds: ['range', 'volume'], volume: 2, volumeCount: 3 },
  )
  assert.equal(res.changed, 1, '同一条只被夹一次卷号（补释放卷那步会跳过它）')
  assert.equal((await db.terms.get(a))?.revealVolume, 3)

  const n = await res.undo()
  assert.equal(n, 1, '同一行只退一次')
  assert.equal((await db.terms.get(a))?.revealVolume, 9, '要退回第 9 卷，不能停在夹过的 3')
  await clean(pid)
})

test('U-4 幂等：同一批再跑一遍是 0 改动', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  const a = (await db.terms.add(term(pid, '太早', { revealVolume: 9 }) as never)) as number
  const items = [{ kind: 'range', table: 'terms', id: a }]
  assert.equal((await applyFixes(items, { kinds: ['range'], volumeCount: 3 })).changed, 1)
  const again = await applyFixes(items, { kinds: ['range'], volumeCount: 3 })
  assert.equal(again.changed, 0)
  assert.equal(again.skipped, 1)
  await clean(pid)
})
