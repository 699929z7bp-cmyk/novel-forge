import test from 'node:test'
import assert from 'node:assert/strict'
import { REVISE_LABEL, reviseMessages, splitRevisions } from '../src/lib/ai'

const SAMPLE = '他缓缓抬起头，嘴角勾起一抹冷笑，仿佛早就料到了这一切。'

test('三种改写都给的是「只改字」的指令，不是「接着写」', () => {
  for (const mode of ['polish', 'dedupe', 'deai'] as const) {
    const msgs = reviseMessages(mode, SAMPLE)
    const all = msgs.map((m) => m.content).join('\n')
    assert.equal(msgs.length, 2)
    assert.ok(all.includes(SAMPLE), `${mode} 要把原文带上`)
    assert.ok(/不新增任何情节/.test(all), `${mode} 必须禁止加情节`)
    assert.ok(/不改剧情/.test(all), `${mode} 必须禁止改剧情`)
    assert.ok(/不要续写/.test(msgs[1].content), `${mode} 要明说不要续写`)
    assert.ok(REVISE_LABEL[mode].length >= 2)
  }
})

test('三种模式的指令互不相同', () => {
  const tasks = (['polish', 'dedupe', 'deai'] as const).map((m) => reviseMessages(m, SAMPLE)[1].content.split('\n\n')[0])
  assert.equal(new Set(tasks).size, 3)
})

test('带方向改写：提示词里出现方向行，但仍禁止改情节', () => {
  const withDir = reviseMessages('polish', SAMPLE, ['视角：第三人称限知', '文风：白描快节奏'])
  const all = withDir.map((m) => m.content).join('\n')
  assert.ok(all.includes('视角：第三人称限知'))
  assert.ok(all.includes('文风：白描快节奏'))
  assert.ok(/不改剧情/.test(all))
  assert.ok(/不要续写/.test(all))
  // 不传方向的老调用方，提示词一个字都不多
  const plain = reviseMessages('polish', SAMPLE).map((m) => m.content).join('\n')
  assert.ok(!plain.includes('写作方向'))
})

test('未知模式直接报错，不发请求', () => {
  assert.throws(() => reviseMessages('rewrite' as never, SAMPLE), /未知的改写类型/)
})

test('模型多给几段时只取前两条，且去掉包裹和前缀', () => {
  const raw = '改写后：\n“他抬眼看过来，笑意没到眼底。仿佛早就等着这一刻。”\n\n他抬眼看过来，笑意没到眼底。\n\n第三条不该出现，它超出了一次能对比的数量。'
  const list = splitRevisions(raw)
  assert.equal(list.length, 2)
  assert.ok(!list[0].startsWith('改写后'))
  assert.ok(!/^[“"]/.test(list[0]))
})

test('太短的输出当失败处理（防止模型只回一句“好的”）', () => {
  assert.deepEqual(splitRevisions('好的'), [])
  assert.deepEqual(splitRevisions('已按要求改写。'), [])
})
