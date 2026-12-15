import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { DirectionProfile } from '../src/db/types'
import { DIRECTION_TEMPLATES, applyDirectionTemplate } from '../src/lib/directionTemplates'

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

test('四套模板的选项都在真实选项表里，不写自造值', async () => {
  const { POVS, STRUCTURES, TONES, STYLES, PLEASURE_TYPES, HOOK_TYPES } = await import('../src/lib/options')
  for (const t of DIRECTION_TEMPLATES) {
    assert.ok(POVS.some((x) => x.value === t.values.pov), `${t.name} 视角`)
    assert.ok(STRUCTURES.some((x) => x.value === t.values.structure), `${t.name} 结构`)
    assert.ok(TONES.some((x) => x.value === t.values.tone), `${t.name} 基调`)
    assert.ok(STYLES.some((x) => x.value === t.values.style), `${t.name} 文风`)
    assert.ok(PLEASURE_TYPES.some((x) => x === t.values.mainPleasure), `${t.name} 爽点`)
    assert.ok(HOOK_TYPES.some((x) => x === t.values.mainHook), `${t.name} 钩子`)
  }
})
