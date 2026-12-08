import fs from 'node:fs'
const norm = (s) => s.replace(/\r\n/g, '\n')
function patch(p, pairs) {
  let raw = fs.readFileSync(p, 'utf8')
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  let src = norm(raw)
  for (const [a, b] of pairs) {
    if (!src.includes(a)) throw new Error('MISS in ' + p + ' :: ' + a.slice(0, 60))
    src = src.replace(a, b)
  }
  fs.writeFileSync(p, src.replace(/\n/g, eol))
  console.log('patched', p)
}

patch('src/lib/backup.ts', [
  [`/** 只读文件、不动库：UI 先拿它算「要覆盖多少」，再决定导不导 */
export async function readBackupFile(file: File): Promise<BackupPayload> {
  const text = await file.text()`,
`/** 导入体积上限：再大的 JSON 在主线程 parse 会把页面冻住几十秒，宁可先在门口拒掉 */
export const MAX_IMPORT_BYTES = 100 * 1024 * 1024

/** 只读文件、不动库：UI 先拿它算「要覆盖多少」，再决定导不导 */
export async function readBackupFile(file: File): Promise<BackupPayload> {
  if (file.size > MAX_IMPORT_BYTES) {
    const mb = Math.round(file.size / 1024 / 1024)
    throw new Error(
      \`这份备份 \${mb}MB，超过 \${MAX_IMPORT_BYTES / 1024 / 1024}MB 上限，没敢读（读起来会卡死页面）。先确认选对了文件。\`,
    )
  }
  const text = await file.text()`],
])
