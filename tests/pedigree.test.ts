import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { arcOrder } from '../src/lib/pedigree'
import type { CharacterRow } from '../src/db/types'

const mk = (id: number, firstChapter: number | null): CharacterRow => ({
  id,
  projectId: 1,
  name: `c${id}`,
  aliases: [],
  role: '',
  want: '',
  obstacle: '',
  relationCurve: '',
  firstChapter,
  createdAt: 0,
  updatedAt: 0,
})

test('弧线排序：有出场章按章号在前，未出场统一置后', () => {
  const out = arcOrder([mk(3, null), mk(1, 5), mk(2, 2), mk(4, null)])
  assert.deepEqual(out.map((e) => e.char.id), [2, 1, 3, 4])
})

test('同章按本地 id 稳序；随附出场标记与三件套完成度', () => {
  const out = arcOrder([mk(5, 3), mk(6, 3)])
  assert.deepEqual(out.map((e) => e.char.id), [5, 6])
  assert.equal(out[0].onStage, true)
  assert.equal(out[0].three.filled, 0)
  assert.equal(arcOrder([mk(7, null)])[0].onStage, false)
})