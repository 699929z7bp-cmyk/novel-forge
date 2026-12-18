import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { insertSceneBreak, SCENE_BREAK } from '../src/lib/sceneBreak'

test('场景分隔：在光标处插入分隔线并返回新光标', () => {
  const r = insertSceneBreak('甲\n乙', 1)
  assert.ok(r.text.includes(SCENE_BREAK))
  assert.equal(r.text.slice(0, 1), '甲')
  assert.ok(r.text.endsWith('乙'))
  assert.ok(r.caret > 1 && r.caret < r.text.length)
})

test('场景分隔：已有空行不重复叠加换行', () => {
  // caret=2 落在两个换行之间：前后各只剩一个换行，不叠成三四行
  const r = insertSceneBreak('甲\n\n', 2)
  assert.equal(r.text, `甲\n${SCENE_BREAK}\n`)
})

test('场景分隔：光标在末尾/越界都安全', () => {
  assert.ok(insertSceneBreak('甲', 99).text.includes(SCENE_BREAK))
  assert.ok(insertSceneBreak('甲', 0).text.includes(SCENE_BREAK))
})
