import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { backupThenClear, type WipeDeps } from '../src/lib/authWipe'

const deps = (over: Partial<WipeDeps> = {}): WipeDeps & { cleared: () => number; exported: () => number } => {
  let cleared = 0
  let exported = 0
  return {
    exportBackup: async () => {
      exported++
      return over.exportBackup ? over.exportBackup('') : '墨稿-备份.json'
    },
    clearLibrary: async () => {
      cleared++
      if (over.clearLibrary) await over.clearLibrary()
    },
    cleared: () => cleared,
    exported: () => exported,
  }
}

test('换号清库：导出抛错时绝不 clearLibrary，并给出可操作的提示', async () => {
  const d = deps({
    exportBackup: async () => {
      throw new Error('下载被浏览器拦了')
    },
  })
  const r = await backupThenClear(d, '墨稿-接手前备份')
  assert.equal(r.ok, false)
  if (!r.ok) {
    assert.equal(r.reason, 'backup_failed')
    assert.match(r.message, /下载被浏览器拦了/)
    assert.match(r.message, /没有清/)
    assert.match(r.message, /先留着本机的书/)
  }
  assert.equal(d.exported(), 1)
  assert.equal(d.cleared(), 0, '备份失败却清了库 = 不可逆丢稿')
})

test('换号清库：导出返回空文件名也算失败，不清库', async () => {
  const d = deps({ exportBackup: async () => '' })
  const r = await backupThenClear(d, '墨稿-接手前备份')
  assert.equal(r.ok, false)
  if (!r.ok) assert.equal(r.reason, 'backup_failed')
  assert.equal(d.cleared(), 0)
})

test('换号清库：备份成功才清库一次，并返回备份文件名', async () => {
  const d = deps()
  const r = await backupThenClear(d, '墨稿-接手前备份')
  assert.deepEqual(r, { ok: true, file: '墨稿-备份.json' })
  assert.equal(d.exported(), 1)
  assert.equal(d.cleared(), 1)
})

test('换号清库：清库失败不伪装成成功，备份文件名仍在提示里', async () => {
  const d = deps({
    clearLibrary: async () => {
      throw new Error('数据库被占用')
    },
  })
  const r = await backupThenClear(d, '墨稿-接手前备份')
  assert.equal(r.ok, false)
  if (!r.ok) {
    assert.equal(r.reason, 'clear_failed')
    assert.match(r.message, /备份已经生成/)
    assert.match(r.message, /数据库被占用/)
  }
  assert.equal(d.cleared(), 1)
})
