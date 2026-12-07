import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { countWords } from '../src/lib/rules'
import { wordsOf, wordsByProject } from '../src/lib/stats'

const rows = [
  { projectId: 1, index: 1, content: '风 起 于\r\n青萍之末' },
  { projectId: 1, index: 2, content: '' },
  { projectId: 2, index: 1, content: '先记账，再说话。' },
]

test('全书字数和逐章 countWords 累加一致（口径只有一处）', () => {
  const manual = rows.reduce((n, c) => n + countWords(c.content), 0)
  assert.equal(wordsOf(rows), manual)
  assert.equal(wordsOf([]), 0)
})

test('按项目分组的字数合计等于全书字数', () => {
  const byProject = wordsByProject(rows)
  assert.equal(byProject.get(1), countWords(rows[0].content) + countWords(rows[1].content))
  assert.equal(byProject.get(2), countWords(rows[2].content))
  assert.equal([...byProject.values()].reduce((a, b) => a + b, 0), wordsOf(rows))
})
