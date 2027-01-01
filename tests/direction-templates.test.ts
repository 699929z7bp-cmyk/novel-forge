import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { DirectionProfile } from '../src/db/types'
import {
  DIRECTION_TEMPLATES,
  GENERAL_DIRECTION_TEMPLATE,
  applyDirectionTemplate,
  directionTemplatesFor,
} from '../src/lib/directionTemplates'
import { openProfile, profileOf } from '../src/lib/genreProfile'

const empty = (over: Partial<DirectionProfile> = {}): DirectionProfile => ({
  projectId: 1,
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
  note: '',
  updatedAt: 1,
  ...over,
})

const tpl = DIRECTION_TEMPLATES[0]

test('模板：空方向一次补齐八项 + 三条纪律', () => {
  const { patch, filled } = applyDirectionTemplate(empty(), tpl)
  assert.equal(filled, 9)
  assert.equal(patch.pov, '第一人称')
  assert.equal(patch.style, '白描快节奏')
  assert.deepEqual(patch.discipline, tpl.discipline)
})

test('模板默认只补空白：已填的视角不被改，纪律只填空槽', () => {
  const dir = empty({
    pov: '第三人称全知',
    tone: '轻松沙雕',
    discipline: ['我自己的一条', '', ''],
  })
  const { patch, filled } = applyDirectionTemplate(dir, tpl)
  assert.equal(patch.pov, undefined, '已有视角不覆盖')
  assert.equal(patch.tone, undefined, '已有基调不覆盖')
  assert.equal(patch.structure, '单线推进')
  assert.equal(patch.discipline?.[0], '我自己的一条', '旧纪律保留')
  assert.equal(patch.discipline?.[1], tpl.discipline[0], '空槽按顺序填模板纪律')
  assert.equal(filled, 7, '六维余下 4 项 + 定位 2 项 + 纪律 1 项')
})

test('模板覆盖模式：八项与纪律整组替换', () => {
  const dir = empty({ pov: '双视角交替', discipline: ['旧的 1', '旧的 2', '旧的 3', '旧的 4'] })
  const { patch, filled } = applyDirectionTemplate(dir, tpl, true)
  assert.equal(patch.pov, '第一人称')
  assert.deepEqual(patch.discipline, tpl.discipline, '覆盖时纪律也只留模板三条')
  assert.equal(filled, 9)
})

test('每套模板的选项都在真实选项表里，不写自造值', async () => {
  const { POVS, STRUCTURES, TONES, STYLES, PLEASURE_TYPES, HOOK_TYPES } = await import('../src/lib/options')
  for (const t of [...DIRECTION_TEMPLATES, GENERAL_DIRECTION_TEMPLATE]) {
    assert.ok(POVS.some((x) => x.value === t.values.pov), `${t.name} 视角`)
    assert.ok(STRUCTURES.some((x) => x.value === t.values.structure), `${t.name} 结构`)
    assert.ok(TONES.some((x) => x.value === t.values.tone), `${t.name} 基调`)
    assert.ok(STYLES.some((x) => x.value === t.values.style), `${t.name} 文风`)
    assert.ok(PLEASURE_TYPES.some((x) => x === t.values.mainPleasure), `${t.name} 爽点`)
    assert.ok(HOOK_TYPES.some((x) => x === t.values.mainHook), `${t.name} 钩子`)
  }
})

test('七个题材池各自有一套兜底模板，没有一池是空的', () => {
  const pools = ['幻想类', '现实与时代类', '历史、古风类', '悬疑、推理、冒险类', '竞技、成长、游戏类', '轻松治愈、特殊风格类', '战争、军事、势力类']
  for (const g of pools) {
    const hit = directionTemplatesFor(profileOf({ genreGroup: g, subGenres: [] }))
    assert.equal(hit.length, 1, `${g} 应恰好给一套兜底模板`)
    assert.notEqual(hit[0].id, 'general', `${g} 不该掉进通用`)
  }
})

test('写古言的人只看见古言模板，看不见「规则怪谈」', () => {
  const list = directionTemplatesFor(profileOf({ genreGroup: '历史、古风类', subGenres: ['古言/古代世俗'] }))
  assert.deepEqual(list.map((t) => t.id), ['female-romance'])
  const sx = directionTemplatesFor(profileOf({ genreGroup: '悬疑、推理、冒险类', subGenres: [] }))
  assert.deepEqual(sx.map((t) => t.id), ['rules-horror'])
})

test('玄幻在任何一个频道里都拿得到玄幻模板（频道不决定题材）', () => {
  for (const channel of ['男频', '女频', '纯爱（耽美）', '百合（GL）', '无 CP', '轻小说', '严肃文学', '古典传统小说']) {
    const list = directionTemplatesFor(profileOf({ genreGroup: '幻想类', subGenres: ['玄幻'], channel }))
    assert.ok(list.some((t) => t.id === 'xuanhuan-rise'), `${channel} 里的玄幻拿不到玄幻模板`)
  }
})

test('没选题时不做取舍，把全部模板摊开', () => {
  const list = directionTemplatesFor(openProfile())
  assert.equal(list.length, DIRECTION_TEMPLATES.length + 1)
})

test('认不出的大类给通用那套，不借别人的题材', () => {
  const list = directionTemplatesFor(profileOf({ genreGroup: '某个没登记的大类', subGenres: [] }))
  assert.deepEqual(list.map((t) => t.id), ['general'])
})

test('通用模板里没有任何题材专属名词', () => {
  const body = [
    GENERAL_DIRECTION_TEMPLATE.pitch,
    ...Object.values(GENERAL_DIRECTION_TEMPLATE.values),
    ...GENERAL_DIRECTION_TEMPLATE.discipline,
  ].join(' ')
  for (const word of ['宗门', '境界', '丹药', '修仙', '灵气', '星际', '副本', '宫斗']) {
    assert.ok(!body.includes(word), `通用模板里出现了题材专属词「${word}」`)
  }
})
