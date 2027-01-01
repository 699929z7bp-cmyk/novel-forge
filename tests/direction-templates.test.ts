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

test('九大类各有自己的一套方向模板，没有一类是空的', () => {
  const groups = ['玄幻', '都市', '仙侠', '悬疑', '历史', '科幻', '游戏', '言情', '衍生']
  for (const g of groups) {
    const hit = directionTemplatesFor(profileOf({ genreGroup: g, subGenres: [] }))
    assert.equal(hit.length, 1, `${g} 应恰好命中一套模板`)
    assert.ok(hit[0].groups.includes(g), `${g} 命中的模板没写服务这一类`)
  }
})

test('写言情的人只看见言情模板，看不见「规则怪谈」', () => {
  const list = directionTemplatesFor(profileOf({ genreGroup: '言情', subGenres: ['现代言情'] }))
  assert.deepEqual(list.map((t) => t.id), ['female-romance'])
  const sx = directionTemplatesFor(profileOf({ genreGroup: '悬疑', subGenres: [] }))
  assert.deepEqual(sx.map((t) => t.id), ['rules-horror'])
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
