import fs from 'node:fs'
function edit(p, pairs) {
  const raw = fs.readFileSync(p, 'utf8')
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  let src = raw.replace(/\r\n/g, '\n')
  for (const [a, b] of pairs) {
    if (!src.includes(a)) throw new Error('MISS ' + p + ' :: ' + JSON.stringify(a.slice(0, 40)))
    src = src.replace(a, b)
  }
  fs.writeFileSync(p, src.replace(/\n/g, eol))
}
edit('src/lib/backup.ts', [
  [`/** 覆盖式写入：清空全部表再灌。调用方必须先做好「当前库已备份」这一步。 */
export async function applyBackup(payload: BackupPayload): Promise<{ projects: number }> {
  await db.transaction('rw', db.tables, async () => {
    for (const name of TABLES) {
      const table = db.table(name)
      await table.clear()
      const rows = payload.data[name]
      if (Array.isArray(rows) && rows.length) await table.bulkAdd(rows)
    }
  })
  return { projects: await db.projects.count() }
}`,
`/**
 * 覆盖式写入：清空全部表再灌。调用方必须先做好「当前库已备份」这一步。
 * 每写完一张表回报一次进度——整库事务不能中途让出（Dexie 会把事务提前提交），
 * 所以进度只能按表走；2000 章的 22 张表足够让用户看见「在动」。
 */
export async function applyBackup(
  payload: BackupPayload,
  onProgress?: (done: number, total: number, table: string) => void,
): Promise<{ projects: number }> {
  const total = TABLES.length
  let done = 0
  await db.transaction('rw', db.tables, async () => {
    for (const name of TABLES) {
      const table = db.table(name)
      await table.clear()
      const rows = payload.data[name]
      if (Array.isArray(rows) && rows.length) await table.bulkAdd(rows)
      done += 1
      onProgress?.(done, total, name)
    }
  })
  return { projects: await db.projects.count() }
}`],
])
edit('src/components/Layout.tsx', [
  [`  const [importing, setImporting] = useState(false)`, `  const [importing, setImporting] = useState(false)
  /** 恢复期间一句人话进度：大库要写十几秒，光「导入中…」看着像死了 */
  const [importStep, setImportStep] = useState('')`],
  [`    setImporting(true)
    try {`, `    setImporting(true)
    setImportStep('正在把当前库备份一份…')
    try {`],
  [`      const res = await applyBackup(pendingImport.payload)`, `      setImportStep('正在写入…')
      const res = await applyBackup(pendingImport.payload, (d, t, table) =>
        setImportStep(\`正在写入第 \${d}/\${t} 张表（\${table}）\`),
      )`],
  [`      setPendingImport(null)
      navigate('/overview')`, `      setPendingImport(null)
      setImportStep('')
      navigate('/overview')`],
  [`                {importing ? '导入中…' : '先备份再导入'}`, `                {importing ? importStep || '导入中…' : '先备份再导入'}`],
])
console.log('P2-05 进度回报接上')
