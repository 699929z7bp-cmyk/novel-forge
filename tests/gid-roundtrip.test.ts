import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import Dexie from 'dexie'
import { db } from '../src/db/db'
import { buildBackup, readBackupFile } from '../src/lib/backup'
import type { BackupPayload } from '../src/lib/backup'
import { makeChapter, makeProject } from './support'
import { existsSync, readFileSync } from 'node:fs'

/**
 * 四步：导入 → 升级 → 导出 → 再导入，计数必须一致。
 * 用的是真实备份文件（仓库外那份），另外补一份 2000 章的合成备份跑同一套断言——
 * 真实备份只有 1 个项目 0 章，压不出规模问题。
 */

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

async function counts(): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  for (const t of db.tables) out[t.name] = await t.count()
  return out
}

async function gidAudit() {
  const bad: string[] = []
  for (const t of db.tables) {
    if (t.name === 'outbox' || t.name === 'syncMeta') continue
    const rows = (await t.toArray()) as Array<{ gid?: string }>
    const seen = new Set<string>()
    for (const r of rows) {
      if (!r.gid || !uuidRe.test(r.gid)) bad.push(`${t.name}: 缺/非法 gid`)
      else if (seen.has(r.gid)) bad.push(`${t.name}: gid 重复 ${r.gid}`)
      else seen.add(r.gid)
    }
  }
  return bad
}

// 真实备份是某台机器上的私人文件，不能写死路径：没有就明说跳过，别让整套测试跟着红灯
const realPath =
  process.env.NF_REAL_BACKUP ??
  'H:/元页创作平台_恢复合集/04_数据/备份快照/novel-forge-backup-202612061640.json'

test('四步计数一致：真实备份 202612061640', { skip: !existsSync(realPath) ? '没有真实备份文件（可用 NF_REAL_BACKUP 指定）' : false }, async () => {
  await Dexie.delete('novel-forge')
  await db.open()
  const text = readFileSync(realPath, 'utf8')
  const { payload } = await readBackupFile(new File([text], 'real.json', { type: 'application/json' }))
  assert.ok(payload, '明文备份必须能直接读出来')

  // ① 导入
  await db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) await t.clear()
  })
  const { applyBackup } = await import('../src/lib/backup')
  await applyBackup(payload)
  const c1 = await counts()

  // ② 升级：同库关掉重开（等价于下次打开软件）
  db.close()
  await db.open()
  const c2 = await counts()
  assert.deepEqual(c2, c1, '升级前后计数必须一致')

  // ③ 导出
  const exported = await buildBackup()
  const json = JSON.stringify(exported)

  // ④ 再导入
  const { payload: again } = await readBackupFile(new File([json], 'again.json', { type: 'application/json' }))
  assert.ok(again, '自己导出的备份必须能读回来')
  const before = await counts()
  await applyBackup(again)
  const after = await counts()
  assert.deepEqual(after, before, '再导入后计数必须一致')

  // 每行都拿到 gid，且不重复
  assert.deepEqual(await gidAudit(), [])
  // 只存本机的两张表不进备份
  assert.equal((exported.data as Record<string, unknown>).outbox, undefined)
  assert.equal((exported.data as Record<string, unknown>).syncMeta, undefined)
})

test('四步计数一致：合成 2000 章备份', async () => {
  await Dexie.delete('novel-forge')
  await db.open()
  const project = makeProject({ title: '两千章压测书' })
  const chapters = Array.from({ length: 2000 }, (_, i) =>
    makeChapter(1, { index: i + 1, title: `第${i + 1}章`, content: '正文'.repeat(500), status: 'done' }),
  )
  const payload = {
    app: 'novel-forge',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: { projects: [project], chapters },
  } as unknown as BackupPayload

  const { applyBackup } = await import('../src/lib/backup')
  // ① 导入
  await applyBackup(payload)
  const c1 = await counts()
  assert.equal(c1.chapters, 2000)
  assert.equal(c1.projects, 1)

  // ② 升级（关开一次）
  db.close()
  await db.open()
  assert.deepEqual(await counts(), c1)

  // ③ 导出 → ④ 再导入
  const exported = await buildBackup()
  const { payload: again2 } = await readBackupFile(new File([JSON.stringify(exported)], 'again.json', { type: 'application/json' }))
  const again = again2
  await applyBackup(again)
  const c3 = await counts()
  assert.deepEqual(c3, c1, '四步之后计数必须与首次导入一致')

  assert.deepEqual(await gidAudit(), [])
  const gidSet = new Set((await db.chapters.toArray()).map((r) => r.gid))
  assert.equal(gidSet.size, 2000, '2000 章 gid 必须全不同')
})