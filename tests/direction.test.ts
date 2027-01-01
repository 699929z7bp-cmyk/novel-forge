import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { ChapterRow, CharacterRow, DirectionProfile, Project } from '../src/db/types'
import {
  composeOneLineState,
  directionGaps,
  directionIssues,
  directionProgress,
  disciplineSlots,
  getDirectionStatus,
} from '../src/lib/direction'

const base: DirectionProfile = {
  projectId: 1,
  pov: '第三人称限知',
  structure: '单线推进',
  tone: '爽感优先',
  style: '白描快节奏',
  mainPleasure: '打脸',
  mainHook: '悬念',
  likeWhat: '规则怪谈',
  different: '靠业主满意度 KPI 存活',
  oneLine: '',
  discipline: ['不写设定说明文', '不让主角连续挨打', '不为爽让反派降智'],
  note: '',
  updatedAt: 0,
}

const project = {
  verdict: 'not',
  channel: '男频免费',
  chapterWords: 2000,
} as Project

test('旧结论「不做」不再参与方向一致性检查', () => {
  const issues = directionIssues(base, project, [] as ChapterRow[], [] as CharacterRow[])
  assert.equal(issues.some((i) => i.key === 'verdict-not'), false)
})

test('空方向不产生任何检查项', () => {
  const empty = {
    ...base,
    pov: '',
    structure: '',
    tone: '',
    style: '',
    mainPleasure: '',
    mainHook: '',
    likeWhat: '',
    different: '',
    oneLine: '',
    discipline: ['', '', ''],
  }
  assert.deepEqual(directionIssues(empty, project, [], []), [])
})

test('一句话定位：手写一个字不算完成，够 12 个字才算', () => {
  assert.equal(composeOneLineState({ ...base, oneLine: '好' }).complete, false)
  assert.equal(composeOneLineState({ ...base, oneLine: '这是一本靠业主满意度 KPI 活下来的规则怪谈' }).complete, true)
})

test('一句话定位：只填「像什么」不算完成，两格都填才算', () => {
  const half = composeOneLineState({ ...base, different: '', oneLine: '' })
  assert.equal(half.complete, false)
  assert.equal(half.reason, 'like-only')
  assert.equal(composeOneLineState({ ...base, oneLine: '' }).complete, true)
})

test('纪律分母按实际槽位：5 条真纪律是 12 格，不是 10 格', () => {
  const five = { ...base, discipline: ['a', 'b', 'c', 'd', 'e'] }
  assert.equal(disciplineSlots(five), 5)
  assert.equal(directionGaps(five).length, 12)
  assert.deepEqual(directionProgress(five), { done: 12, total: 12 })
})

test('多余的空纪律行不算槽位：清空就收回 3 格', () => {
  const trailing = { ...base, discipline: ['a', 'b', 'c', '', ''] }
  assert.equal(disciplineSlots(trailing), 3)
  assert.deepEqual(directionProgress(trailing), { done: 10, total: 10 })
})

test('完成度固定 10 格：只写 1 条纪律是 8/10，不是 7/8', () => {
  const one = { ...base, discipline: ['只写一条'] }
  assert.deepEqual(directionProgress(one), { done: 8, total: 10 })
})

test('统一状态：填满且无红线才算完成', () => {
  const st = getDirectionStatus(base, project, [], [])
  assert.deepEqual(st.completion, { done: 10, total: 10 })
  assert.equal(st.blocking.length, 0)
  assert.equal(st.done, true)
})

test('统一状态：填满但有红线不算完成，分子分母仍是 10/10', () => {
  const clash = { ...base, pov: '第一人称', structure: '群像多线' }
  const st = getDirectionStatus(clash, project, [], [])
  assert.deepEqual(st.completion, { done: 10, total: 10 })
  assert.equal(st.blocking.length, 1)
  assert.equal(st.done, false)
})

test('统一状态：黄线只提醒，不阻断', () => {
  const drag = { ...base, style: '细节铺陈' }
  const st = getDirectionStatus(drag, project, [], [])
  assert.equal(st.completion.done, 10)
  assert.equal(st.warnings.length, 1)
  assert.equal(st.blocking.length, 0)
  assert.equal(st.done, true)
})

test('5 章细纲都没标爽点：只给 info 样本提示，不判漂移', () => {
  const chapters = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, projectId: 1, pleasureType: '' }) as ChapterRow)
  const issues = directionIssues(base, project, chapters, [])
  assert.equal(issues.some((i) => i.level === 'yellow' && i.key === 'pleasure-drift'), false)
  const sample = issues.find((i) => i.key === 'pleasure-sample')
  assert.equal(sample?.level, 'info')
})

test('5 章都标了别的爽点：才判漂移，并带依据', () => {
  const chapters = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, projectId: 1, pleasureType: '升级' }) as ChapterRow)
  const issues = directionIssues(base, project, chapters, [])
  const drift = issues.find((i) => i.key === 'pleasure-drift')
  assert.equal(drift?.level, 'yellow')
  assert.match(drift?.evidence ?? '', /0\/5/)
})

/* ---------- P1-3：规则注册表与新增六条 ---------- */

const rich = { ...project, tags: ['群像', '无CP'], targetWords: 200000, chapterWords: 2000 } as Project

test('标签「群像」+ 结构「单线推进」：报红线，并指出标签原文', () => {
  const issues = directionIssues(base, rich, [], [])
  const hit = issues.find((i) => i.key === 'tag-cast-single')
  assert.equal(hit?.level, 'red')
  assert.match(hit?.title ?? '', /群像/)
  assert.match(hit?.evidence ?? '', /标签/)
  assert.equal(hit?.to, '/setup')
})

test('20 万字 + 群像多线：报篇幅撑不住，并算出章数', () => {
  const dir = { ...base, structure: '群像多线' }
  const issues = directionIssues(dir, rich, [], [{ role: '主角' }, { role: '对手' }, { role: '助力者' }] as CharacterRow[])
  const hit = issues.find((i) => i.key === 'multiline-short-book')
  assert.equal(hit?.level, 'yellow')
  assert.match(hit?.evidence ?? '', /20 万字|200,000 字/)
})

test('第三人称限知 + 双线并行：不再只拦第一人称', () => {
  const dir = { ...base, structure: '双线并行' }
  const issues = directionIssues(dir, project, [], [])
  assert.equal(issues.some((i) => i.key === 'pov-limited-multiline'), true)
})

test('无 CP 标签配情感爽点：报红线', () => {
  const dir = { ...base, mainPleasure: '情感' }
  const issues = directionIssues(dir, rich, [], [])
  assert.equal(issues.find((i) => i.key === 'no-cp-romance')?.level, 'red')
})

test('主线 26%、打脸 50%：过线但不是众数，仍要报', () => {
  const chapters = [
    ...Array.from({ length: 5 }, (_, i) => ({ id: i + 1, projectId: 1, pleasureType: '打脸' }) as ChapterRow),
    ...Array.from({ length: 3 }, (_, i) => ({ id: i + 6, projectId: 1, pleasureType: '升级' }) as ChapterRow),
    ...Array.from({ length: 2 }, (_, i) => ({ id: i + 9, projectId: 1, pleasureType: '揭秘' }) as ChapterRow),
  ]
  const dir = { ...base, mainPleasure: '升级' }
  const issues = directionIssues(dir, project, chapters, [])
  const hit = issues.find((i) => i.key === 'pleasure-not-mode')
  assert.equal(hit?.level, 'yellow')
  assert.match(hit?.title ?? '', /打脸/)
  assert.match(hit?.evidence ?? '', /5\/10/)
})

test('钩子 8/10 都是同一类：报太单一', () => {
  const chapters = [
    ...Array.from({ length: 8 }, (_, i) => ({ id: i + 1, projectId: 1, hookType: '危机' }) as ChapterRow),
    ...Array.from({ length: 2 }, (_, i) => ({ id: i + 9, projectId: 1, hookType: '悬念' }) as ChapterRow),
  ]
  const issues = directionIssues(base, project, chapters, [])
  const hit = issues.find((i) => i.key === 'hook-monotone')
  assert.equal(hit?.level, 'yellow')
  assert.match(hit?.evidence ?? '', /8\/10|8 章/)
})

test('每条会触发的规则都带依据和去处', () => {
  const dirs = [
    { ...base, pov: '第一人称', structure: '群像多线', tone: '悬疑压迫', style: '细节铺陈', mainPleasure: '情感' },
    { ...base, structure: '双线并行', tone: '爽感优先', style: '文青叙述', mainPleasure: '打脸' },
  ]
  const chapters = [
    ...Array.from({ length: 8 }, (_, i) => ({ id: i + 1, projectId: 1, pleasureType: '升级', hookType: '危机' }) as ChapterRow),
    ...Array.from({ length: 2 }, (_, i) => ({ id: i + 9, projectId: 1, pleasureType: '打脸', hookType: '悬念' }) as ChapterRow),
  ]
  const raised = dirs.flatMap((d) => directionIssues(d, rich, chapters, []))
  assert.ok(raised.length >= 5)
  for (const i of raised) {
    assert.ok(i.evidence && i.evidence.length > 4, `${i.key} 缺依据`)
    assert.ok(i.to && (i.to.startsWith('/') || i.to.startsWith('#')), `${i.key} 缺去处`)
  }
})

/* ---------- P1-11：补齐剩余边界 ---------- */

const cast = (roles: string[]) => roles.map((role, i) => ({ id: i + 1, projectId: 1, role }) as CharacterRow)

test('群像多线：0 个 / 3 个 / 4 个有功能位的人物，只在少于 3 时报', () => {
  const dir = { ...base, structure: '群像多线' }
  assert.equal(directionIssues(dir, project, [], cast([])).some((i) => i.key === 'cast-thin'), true)
  assert.equal(directionIssues(dir, project, [], cast(['主角', '对手', '助力者'])).some((i) => i.key === 'cast-thin'), false)
  assert.equal(directionIssues(dir, project, [], cast(['主角', '对手', '助力者', '反派'])).some((i) => i.key === 'cast-thin'), false)
})

test('轻小说 + 单章 3500 字：报完读率风险；2500 字不报', () => {
  const p3000 = { ...project, channel: '轻小说', chapterWords: 3500 } as Project
  const hit = directionIssues(base, p3000, [], []).find((i) => i.key === 'channel-words')
  assert.equal(hit?.level, 'yellow')
  assert.match(hit?.title ?? '', /3500/)
  assert.equal(directionIssues(base, { ...p3000, chapterWords: 2500 } as Project, [], []).some((i) => i.key === 'channel-words'), false)
  // 没有单章上限的频道（如男频）不因为字数报这条
  assert.equal(directionIssues(base, { ...p3000, channel: '男频', chapterWords: 6000 } as Project, [], []).some((i) => i.key === 'channel-words'), false)
})

test('主线爽点占比 30%：未低于 25% 阈值，不报漂移', () => {
  const chapters = [
    ...Array.from({ length: 3 }, (_, i) => ({ id: i + 1, projectId: 1, pleasureType: '打脸' }) as ChapterRow),
    ...Array.from({ length: 7 }, (_, i) => ({ id: i + 4, projectId: 1, pleasureType: '升级' }) as ChapterRow),
  ]
  const issues = directionIssues(base, project, chapters, [])
  assert.equal(issues.some((i) => i.key === 'pleasure-drift'), false)
  assert.equal(issues.some((i) => i.key === 'pleasure-not-mode'), true)
})

test('主线爽点 0%：报漂移，文案说明「一章都没有」', () => {
  const chapters = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, projectId: 1, pleasureType: '升级' }) as ChapterRow)
  const issues = directionIssues(base, project, chapters, [])
  const hit = issues.find((i) => i.key === 'pleasure-drift')
  assert.equal(hit?.level, 'yellow')
  assert.match(hit?.detail ?? '', /一章都没有/)
})
test('定位模板：书名号前不留空格，用户手写「像」不重复', () => {
  const s = composeOneLineState({ likeWhat: '像《诡秘》那种慢热', different: '主角是物业', oneLine: '' })
  assert.equal(s.text, '像《诡秘》那种慢热，但主角是物业')
  assert.equal(s.text.includes('像 '), false)
  assert.equal(s.complete, true)
})
