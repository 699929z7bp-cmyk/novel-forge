import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readDensity, saveDensity, nextDensity, rowHeight, DENSITY_ORDER } from '../src/lib/chapterDensity'

test('未存密度回退紧凑（默认 40px 一行）', () => {
  localStorage.clear()
  assert.equal(readDensity(), 'compact')
})

test('保存宽松 / 密集后读回，坏值回紧凑', () => {
  localStorage.clear()
  saveDensity('comfortable')
  assert.equal(readDensity(), 'comfortable')
  saveDensity('tight')
  assert.equal(readDensity(), 'tight')
  localStorage.setItem('nf:chapter-density', 'bogus')
  assert.equal(readDensity(), 'compact')
})

test('rowHeight：三档行高映射，未知值回宽松基线', () => {
  assert.equal(rowHeight('comfortable'), 48)
  assert.equal(rowHeight('compact'), 40)
  assert.equal(rowHeight('tight'), 34)
  assert.equal(rowHeight('bogus' as never), 48)
})

test('nextDensity：宽松 → 紧凑 → 密集 → 宽松 循环', () => {
  assert.equal(nextDensity('comfortable'), 'compact')
  assert.equal(nextDensity('compact'), 'tight')
  assert.equal(nextDensity('tight'), 'comfortable')
})

test('档位顺序不重不漏', () => {
  assert.deepEqual(DENSITY_ORDER, ['comfortable', 'compact', 'tight'])
  assert.equal(new Set(DENSITY_ORDER).size, DENSITY_ORDER.length)
})
