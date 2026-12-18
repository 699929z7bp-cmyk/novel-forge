import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { characterBrief } from '../src/lib/characterBrief'

const base = {
  appearance: '', personality: '', catchphrase: '', keepsake: '',
  faction: '', arc: '', background: '',
}

test('人物卡补字段：只返回填了的，顺序固定，空的不占位', () => {
  assert.deepEqual(characterBrief(base), [])
  const result = characterBrief({ ...base, appearance: '青衣', catchphrase: '罢了', faction: '听雨楼' })
  assert.deepEqual(result, [
    { label: '形象', value: '青衣' },
    { label: '口头禅', value: '罢了' },
    { label: '阵营', value: '听雨楼' },
  ])
})

test('人物卡补字段：纯空白视为没填，值去首尾空格', () => {
  const result = characterBrief({ ...base, personality: '   ', arc: '  从A到B  ' })
  assert.deepEqual(result, [{ label: '弧光', value: '从A到B' }])
})
