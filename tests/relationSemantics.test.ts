import test from 'node:test'
import assert from 'node:assert/strict'
import {
  arrowFor,
  dirLabel,
  directionHint,
  isDirected,
  semanticsOf,
} from '../src/lib/relationSemantics.ts'
import { RELATION_TYPES } from '../src/lib/relations.ts'

test('八种预设每种都有语义，一条不落', () => {
  for (const t of RELATION_TYPES) {
    const s = semanticsOf(t)
    assert.equal(s.type, t)
    if (s.symmetry === 'sym') assert.ok(s.both, `${t} 缺 both`)
    else assert.ok(s.fromLabel && s.toLabel, `${t} 缺方向读法`)
  }
})

test('只有师徒 / 上下级 / 暗恋是有向的，其余五种对等', () => {
  assert.deepEqual(
    RELATION_TYPES.filter((t) => isDirected(t)),
    ['师徒', '上下级', '暗恋'],
  )
  for (const t of ['血缘', '婚姻', '盟友', '对立', '竞争']) assert.equal(isDirected(t), false, t)
})

test('图上只给有向的划箭头，对称的不画', () => {
  assert.equal(arrowFor('师徒'), true)
  assert.equal(arrowFor('暗恋'), true)
  assert.equal(arrowFor('上下级'), true)
  assert.equal(arrowFor('盟友'), false)
  assert.equal(arrowFor('对立'), false)
})

test('师徒：正着读是师父，反着读是徒弟', () => {
  assert.equal(dirLabel('师徒', 'out', '周岚'), '他是周岚的师父')
  assert.equal(dirLabel('师徒', 'in', '沈砚'), '沈砚是他的师父')
})

test('上下级：out 是上司，in 是下属视角', () => {
  assert.equal(dirLabel('上下级', 'out', '老周'), '他是老周的上司')
  assert.equal(dirLabel('上下级', 'in', '苏窈'), '苏窈是他的上司')
})

test('暗恋：方向就是「谁暗恋谁」，两条不能读反', () => {
  assert.equal(dirLabel('暗恋', 'out', '苏窈'), '他暗恋苏窈')
  assert.equal(dirLabel('暗恋', 'in', '苏窈'), '苏窈暗恋他')
})

test('对称类型 out / in 读同一句 —— 方向在这里没有意义', () => {
  assert.equal(dirLabel('盟友', 'out', '周岚'), '互为盟友')
  assert.equal(dirLabel('盟友', 'in', '周岚'), '互为盟友')
  assert.equal(dirLabel('对立', 'in', '裴照'), '彼此对立')
})

test('作者自建的类型按对等处理：不知道就别假装有方向', () => {
  assert.equal(isDirected('夺舍'), false)
  assert.equal(dirLabel('夺舍', 'out', '周岚'), '互为夺舍')
  assert.equal(arrowFor('夺舍'), false)
})

test('类型空着归「关系」，不是崩也不是空白', () => {
  assert.equal(semanticsOf('').type, '关系')
  assert.equal(dirLabel('', 'out', '周岚'), '关系')
  assert.equal(semanticsOf('  ').type, '关系')
})

test('关系行小字：把「他」换成起点那个人的名字，只换开头一个', () => {
  assert.equal(directionHint('师徒', '沈砚', '周岚'), '方向：沈砚是周岚的师父')
  assert.equal(directionHint('暗恋', '苏窈', '沈砚'), '方向：苏窈暗恋沈砚')
  // 名字里带「他」不会被连坐
  assert.equal(directionHint('师徒', '李他', '周岚'), '方向：李他是周岚的师父')
})

test('对称类型不给方向小字（每行都写「无向」是噪音）', () => {
  assert.equal(directionHint('盟友', '沈砚', '周岚'), '')
  assert.equal(directionHint('', '沈砚', '周岚'), '')
})

test('名字缺了也不出空话，用「他 / 对方」兜住', () => {
  assert.equal(dirLabel('暗恋', 'in', ''), '对方暗恋他')
  assert.equal(directionHint('师徒', '', ''), '方向：他是对方的师父')
})
