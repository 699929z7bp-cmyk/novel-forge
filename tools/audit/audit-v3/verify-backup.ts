// P0-03 验收：真实备份「导入 → 升级(gid) → 导出 → 再导入」四步计数一致
import '../../../tests/support.ts'
import { readFileSync, writeFileSync } from 'node:fs'
import { applyBackup, buildBackup, readBackupFile, statsOf } from '../../../src/lib/backup'
import { db } from '../../../src/db/db'

const SRC = 'C:\\Users\\Administrator\\Documents\\novel-forge-backups\\novel-forge-backup-202612050742.json'
const OUT = 'tools/audit/audit-v3/backup-roundtrip.json'

const asFile = (text: string, name: string): File =>
  ({ name, size: Buffer.byteLength(text, 'utf8'), text: async () => text }) as unknown as File

const resetDb = async (): Promise<void> => {
  await db.delete()
  await db.open()
}

const countTables = async (): Promise<Record<string, number>> => {
  const out: Record<string, number> = {}
  for (const t of db.tables) out[t.name] = await t.count()
  return out
}

const text = readFileSync(SRC, 'utf8')
const payload = await readBackupFile(asFile(text, 'novel-forge-backup-202612050742.json'))
const S1 = statsOf(payload)

// 第 1 步：导入（v1 备份 → v10 库，升级时补齐 gid）
await resetDb()
const r1 = await applyBackup(payload)
const C1 = await countTables()
const gidChecked = await db.chapters.toArray().then((rows) => rows.every((c) => typeof c.gid === 'string' && c.gid.length === 36))

// 第 2 步：导出
const back = await buildBackup()
const S2 = statsOf(back)
writeFileSync(OUT, JSON.stringify(back, null, 2), 'utf8')
const bytes = Buffer.byteLength(JSON.stringify(back), 'utf8')

// 第 3 步：清库后再导入刚导出的这份
await resetDb()
const payload2 = await readBackupFile(asFile(readFileSync(OUT, 'utf8'), 'roundtrip.json'))
await applyBackup(payload2)
const C2 = await countTables()
const S3 = statsOf(payload2)

const tableRows = (c: Record<string, number>): number => Object.values(c).reduce((s, n) => s + n, 0)

console.log('@@JSON@@')
console.log(
  JSON.stringify(
    {
      imported: { ...S1, projectsInDb: r1.projects },
      tablesAfterFirstImport: tableRows(C1),
      tablesAfterReimport: tableRows(C2),
      allRowsHaveGid: gidChecked,
      exported: { ...S2, bytes },
      reimportedStats: S3,
      equal: {
        projects: S1.projects === S2.projects && S2.projects === S3.projects && S3.projects === C2.projects,
        chapters: S1.chapters === S2.chapters && S2.chapters === S3.chapters && S3.chapters === C2.chapters,
        words: S1.words === S2.words && S2.words === S3.words,
        tableRows: tableRows(C1) === tableRows(C2),
      },
      perTable: { first: C1, second: C2 },
    },
    null,
    2,
  ),
)
