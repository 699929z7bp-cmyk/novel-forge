import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db, now } from '../src/db/db'
import { applyFixes, summarizeFixes, suggestUnit } from '../src/lib/settingFix'
import { historyOf } from '../src/lib/settingHistory'
import { makeProject } from './support'

/**
 * U-4：自检一键修复四类。
 *
 * 钉死五件事：
 *   1. 只报四类（别的类不给「一键」按钮）
 *   2. 没名字补占位名，且接着已有的序号往下排（不撞名）
 *   3. 数值没单位：一个单位套全部，已经有单位的不动
 *   4. 标了不存在的卷：夹到 1..卷数；没标释放卷：套作者选的卷
 *   5. 能整体撤销；同一批再跑一遍是 0 改动（幂等）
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

test('U-4 只收四类：别的自检项不进「一键修复」', () => {
  const out = summarizeFixes([
    { kind: 'unnamed', table: 'terms', id: 1 },
    { kind: 'empty', table: 'terms', id: 2 },
    { kind: 'unit', table: 'numerics', id: 3 },
    { kind: 'faction', table: 'factions', id: 4 },
    { kind: 'range', table: 'terms', id: 5 },
    { kind: 'volume', table: 'terms', id: 6 },
    { kind: 'ghost', table: 'factions', id: 7 },
  ])
  assert.deepEqual(out.map((o) => o.kind), ['unnamed', 'range', 'volume', 'unit'])
  assert.equal(out.find((o) => o.kind === 'unit')?.needs, 'unit')
  assert.equal(out.find((o) => o.kind === 'volume')?.needs, 'volume')
})

test('U-4 没名字：补占位名，序号接着已有的往下排，不撞名', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  await db.terms.add(term(pid, '名词·未命名 3') as never)
  const a = (await db.terms.add(term(pid, '') as never)) as number
  const b = (await db.terms.add(term(pid, '   ') as never)) as number

  const items = [
    { kind: 'unnamed', table: 'terms', id: a },
    { kind: 'unnamed', table: 'terms', id: b },
  ]
  const res = await applyFixes(items, { kinds: ['unnamed'] })
  assert.equal(res.changed, 2)
  assert.equal((await db.terms.get(a))?.name, '名词·未命名 4')
  assert.equal((await db.terms.get(b))?.name, '名词·未命名 5')
  assert.equal((await historyOf('terms', a)).length, 1, '每处都留历史')

  // 幂等：再跑一遍什么都不改
  const again = await applyFixes(items, { kinds: ['unnamed'] })
  assert.equal(again.changed, 0)
  assert.equal(again.skipped, 2)
  await clean(pid)
})

test('U-4 数值没单位：一个单位套全部，已有单位的不动', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  const a = (await db.numericFacts.add(numeric(pid, '城墙高', 3, '') as never)) as number
  const b = (await db.numericFacts.add(numeric(pid, '路程', 120, '') as never)) as number
  const c = (await db.numericFacts.add(numeric(pid, '人数', 60, '人') as never)) as number

  const res = await applyFixes(
    [
      { kind: 'unit', table: 'numerics', id: a },
      { kind: 'unit', table: 'numerics', id: b },
      { kind: 'unit', table: 'numerics', id: c },
    ],
    { kinds: ['unit'], unit: '丈' },
  )
  assert.equal(res.changed, 2)
  assert.equal((await db.numericFacts.get(a))?.unit, '丈')
  assert.equal((await db.numericFacts.get(b))?.unit, '丈')
  assert.equal((await db.numericFacts.get(c))?.unit, '人', '原来有单位的不覆盖')
  await clean(pid)
})

test('U-4 没填单位时不许乱写：全部跳过', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  const a = (await db.numericFacts.add(numeric(pid, '路程', 120, '') as never)) as number
  const res = await applyFixes([{ kind: 'unit', table: 'numerics', id: a }], { kinds: ['unit'] })
  assert.equal(res.changed, 0)
  assert.equal((await db.numericFacts.get(a))?.unit, '')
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
  await clean(pid)
})

test('U-4 撤销：把这次动过的行原样写回去', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  const a = (await db.terms.add(term(pid, '') as never)) as number
  const res = await applyFixes([{ kind: 'unnamed', table: 'terms', id: a }], { kinds: ['unnamed'] })
  assert.equal(res.changed, 1)
  assert.equal((await db.terms.get(a))?.name, '名词·未命名 1')

  const n = await res.undo()
  assert.equal(n, 1)
  assert.equal((await db.terms.get(a))?.name, '', '退回没名字的状态')
  assert.equal((await historyOf('terms', a)).length, 2, '撤销也留一版历史')
  await clean(pid)
})

test('U-4 单位建议：取项目里用得最多的那个', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  await db.numericFacts.add(numeric(pid, 'a', 1, '里') as never)
  await db.numericFacts.add(numeric(pid, 'b', 2, '里') as never)
  await db.numericFacts.add(numeric(pid, 'c', 3, '人') as never)
  assert.equal(await suggestUnit(pid), '里')
  await clean(pid)
})

test('U-4 撤销：同一行被修两次（补名字 + 补释放卷），退回到最早那一版', async () => {
  const pid = (await db.projects.add(makeProject())) as number
  const a = (await db.terms.add(term(pid, '', { revealVolume: null }) as never)) as number
  const res = await applyFixes(
    [
      { kind: 'unnamed', table: 'terms', id: a },
      { kind: 'volume', table: 'terms', id: a },
    ],
    { kinds: ['unnamed', 'volume'], volume: 2, volumeCount: 3 },
  )
  assert.equal(res.changed, 2)
  assert.equal((await db.terms.get(a))?.revealVolume, 2)

  const n = await res.undo()
  assert.equal(n, 1, '同一行只退一次')
  const back = await db.terms.get(a)
  assert.equal(back?.name, '', '名字要退掉')
  assert.equal(back?.revealVolume, null, '卷号也要退掉')
  await clean(pid)
})
