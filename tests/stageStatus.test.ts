import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { getStageStatuses } from '../src/lib/stageStatus'
import type { ChapterRow, Project } from '../src/db/types'

const base = {
  project: undefined as Project | undefined,
  chapters: [] as ChapterRow[],
  characterCount: 0,
  volumeCount: 0,
  dirDone: 0,
  dirTotal: 0,
  opsDays: 0,
  retentionCount: 0,
  foreshadowCount: 0,
  settingFilled: 0,
}

const byTo = (statuses: ReturnType<typeof getStageStatuses>) =>
  Object.fromEntries(statuses.map((s) => [s.to, s]))

test('选题：只有一句话梗概算已起步，卖点和梗概都有才完成', () => {
  const onlyTopic = { ...base, project: { pitch: '', topicLine: '少年逆袭' } as Project }
  const a = byTo(getStageStatuses(onlyTopic))
  assert.equal(a['/setup'].started, true)
  assert.equal(a['/setup'].done, false)

  const both = { ...base, project: { pitch: '卖点', topicLine: '少年逆袭' } as Project }
  const b = byTo(getStageStatuses(both))
  assert.equal(b['/setup'].started, true)
  assert.equal(b['/setup'].done, true)
})

test('设定：填了栏就算起步，满 5 类才算完成', () => {
  const empty = byTo(getStageStatuses({ ...base, settingFilled: 0 }))
  assert.equal(empty['/setting'].started, false)
  assert.equal(empty['/setting'].done, false)

  const some = byTo(getStageStatuses({ ...base, settingFilled: 3 }))
  assert.equal(some['/setting'].started, true)
  assert.equal(some['/setting'].done, false)

  const full = byTo(getStageStatuses({ ...base, settingFilled: 6 }))
  assert.equal(full['/setting'].started, true)
  assert.equal(full['/setting'].done, true)
})

test('正文：有正文章算起步；细纲章数和有正文章数相等才算完成', () => {
  const chapters = [
    { projectId: 1, index: 1, content: '第一章正文' },
    { projectId: 1, index: 2, content: '' },
  ] as ChapterRow[]

  const partial = byTo(getStageStatuses({ ...base, chapters }))
  assert.equal(partial['/manuscript'].started, true)
  assert.equal(partial['/manuscript'].done, false)

  const all = byTo(getStageStatuses({ ...base, chapters: chapters.map((c) => ({ ...c, content: '有字' })) }))
  assert.equal(all['/manuscript'].started, true)
  assert.equal(all['/manuscript'].done, true)
})

test('运营：台账天数或追读记录任一存在，即视为起步并完成；都为空才未起步', () => {
  const none = byTo(getStageStatuses(base))
  assert.equal(none['/ops'].started, false)
  assert.equal(none['/ops'].done, false)

  const ops = byTo(getStageStatuses({ ...base, opsDays: 3 }))
  assert.equal(ops['/ops'].started, true)
  assert.equal(ops['/ops'].done, true)

  const retention = byTo(getStageStatuses({ ...base, retentionCount: 2 }))
  assert.equal(retention['/ops'].started, true)
  assert.equal(retention['/ops'].done, true)
})

test('修订：占位阶段不产生圆点，也不标完成', () => {
  const r = byTo(getStageStatuses(base))['/revision']
  assert.equal(r.started, false)
  assert.equal(r.done, false)
})

test('固定输出九阶段，顺序与 STAGES 一致', () => {
  const statuses = getStageStatuses(base)
  assert.equal(statuses.length, 9)
  assert.deepEqual(
    statuses.map((s) => s.to),
    ['/setup', '/verify', '/direction', '/setting', '/outline', '/chapters', '/manuscript', '/ops', '/revision'],
  )
})
