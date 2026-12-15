import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { ChapterMeta, DirectionProfile, Project } from '../src/db/types'
import { chapterSignals, styleOf, voiceOf } from '../src/lib/textSignals'
import { getDirectionStatus } from '../src/lib/direction'

const project = { channel: '男频', chapterWords: 2500 } as Project

const dir = (over: Partial<DirectionProfile>): DirectionProfile => ({
  projectId: 1,
  pov: '第一人称',
  structure: '单线推进',
  tone: '悬疑压迫',
  style: '白描快节奏',
  mainPleasure: '解谜',
  mainHook: '悬念',
  likeWhat: '',
  different: '',
  oneLine: '一个物业经理在怪谈小区靠业主手册活到天亮',
  discipline: ['不写长说明段', '主角每章至少主动一次', '反派不降智'],
  note: '',
  updatedAt: 1,
  ...over,
})

const meta = (index: number, content: string): ChapterMeta => ({
  index,
  pleasureType: '',
  hookType: '',
  signals: chapterSignals(content),
})

test('正文取样：引号里的「我」不算叙述者', () => {
  const s = chapterSignals('“我这就去。”他关上门，他走下台阶，他走进雨里，走廊里只剩他一个人的脚步声。')
  assert.equal(s.first, 0, '台词里的我不能被当成第一人称叙述')
  assert.ok(s.third >= 3)
  assert.equal(voiceOf(s), 'third')
})

test('正文取样：句长按字数加权，短句多会拉低平均', () => {
  const s = chapterSignals('他走。他停。他回头看。')
  assert.equal(s.words, 8)
  assert.equal(s.avgSentence, 2.7)
})

test('视角漂移：第一人称方向，正文连续三章像第三人称 → 黄线', () => {
  const narr = '他推开门。他看见地上有一封信。他没有捡。他往楼梯口走。'.repeat(10)
  const chapters = [meta(1, narr), meta(2, narr), meta(3, narr)]
  const m = styleOf(chapters)
  assert.equal(m.chapters, 3)
  assert.equal(m.thirdChapters.length, 3)

  const status = getDirectionStatus(dir({}), project, chapters, [], m)
  const issue = status.issues.find((i) => i.key === 'pov-first-third-mix')
  assert.ok(issue, '应报视角漂移')
  assert.equal(issue?.level, 'yellow')
  assert.match(issue!.title, /第三人称/)
  assert.match(issue!.evidence ?? '', /第 1、2、3 章/)
  assert.equal(status.done, true, '黄线只提醒，不阻断完成')
})

test('视角不漂移：第一人称正文不报，第三人称方向遇到第一人称正文才报', () => {
  const narr = '我推开门。我看见地上有一封信。我没有捡。我往楼梯口走。'.repeat(10)
  const firstChapters = [meta(1, narr), meta(2, narr), meta(3, narr)]
  const firstStyle = styleOf(firstChapters)
  const firstStatus = getDirectionStatus(dir({ pov: '第一人称' }), project, firstChapters, [], firstStyle)
  assert.equal(firstStatus.issues.some((i) => i.key === 'pov-first-third-mix'), false)

  const thirdStatus = getDirectionStatus(dir({ pov: '第三人称限知' }), project, firstChapters, [], firstStyle)
  const issue = thirdStatus.issues.find((i) => i.key === 'pov-third-first-mix')
  assert.ok(issue)
  assert.match(issue!.title, /第三人称限知/)
})

test('文风漂移：白描快节奏却平均句长超过 38 字 → 黄线', () => {
  const long = `${'他推开门走进走廊看见墙上的规则牌'.repeat(13)}。`
  const chapters = [1, 2, 3, 4].map((i) => meta(i, long))
  const m = styleOf(chapters)
  assert.ok(m.avgSentence >= 38, `平均句长 ${m.avgSentence}`)
  const status = getDirectionStatus(dir({ style: '白描快节奏' }), project, chapters, [], m)
  const issue = status.issues.find((i) => i.key === 'style-fast-slow')
  assert.ok(issue)
  assert.match(issue!.title, /平均句长/)
  assert.match(issue!.evidence ?? '', /阈值 38/)
})

test('文风漂移：细节铺陈却句短、的密度低 → 黄线', () => {
  const short = '他走。他停。他看。他坐。他等。他走。他停。他看。'
  const chapters = [1, 2, 3, 4].map((i) => meta(i, short.repeat(20)))
  const m = styleOf(chapters)
  assert.ok(m.avgSentence <= 20)
  assert.ok(m.dePer100 < 1.8)
  const status = getDirectionStatus(dir({ style: '细节铺陈' }), project, chapters, [], m)
  const issue = status.issues.find((i) => i.key === 'style-detail-thin')
  assert.ok(issue)
  assert.match(issue!.title, /细节铺陈/)
})
