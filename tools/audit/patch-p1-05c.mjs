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

patch('src/lib/rescue.ts', [
  [`export interface Rescue {
  content: string
  at: number
}`,
`export interface Rescue {
  content: string
  at: number
  /** unload＝关页/崩溃时同步兜底写的（可自动写回）；conflict＝另一标签页也改过（要问人） */
  reason?: 'unload' | 'conflict'
}`],
  [`export function writeRescue(chapterId: number, content: string): void {
  try {
    localStorage.setItem(key(chapterId), JSON.stringify({ content, at: Date.now() }))`,
`export function writeRescue(
  chapterId: number,
  content: string,
  reason: 'unload' | 'conflict' = 'conflict',
): void {
  try {
    localStorage.setItem(key(chapterId), JSON.stringify({ content, at: Date.now(), reason }))`],
])

patch('src/pages/ManuscriptPage.tsx', [
  [`  const flush = async (opts?: { reason?: string }): Promise<SaveOutcome> => {
    if (latest.current === savedValue.current) return { status: 'clean' }`,
`  const flush = async (opts?: { reason?: string }): Promise<SaveOutcome> => {
    if (latest.current === savedValue.current) return { status: 'clean' }
    // 关页/崩溃兜底：IndexedDB 的写是异步的，unload 时可能来不及；先同步塞进 localStorage
    writeRescue(chapter.id!, latest.current, 'unload')`],
  [`    if (row.updatedAt !== baseStamp.current && row.content !== latest.current) {
      setConflict({ theirs: row.content, at: row.updatedAt })`,
`    if (row.updatedAt !== baseStamp.current && row.content !== latest.current) {
      writeRescue(chapter.id!, latest.current, 'conflict')
      setConflict({ theirs: row.content, at: row.updatedAt })`],
  [`  const flush = async (opts?: { reason?: string }): Promise<SaveOutcome> => {`,
`  // 上一轮是关页/崩溃丢的（reason=unload）：库里没有这版，自动写回去，不用人点
  useEffect(() => {
    if (!rescue || rescue.reason !== 'unload') return
    if (rescue.content === latest.current) {
      clearRescue(chapter.id!)
      setRescue(null)
      return
    }
    void forceSave(rescue.content)
    // 进场只试一次；之后的落盘仍走正常 flush
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const flush = async (opts?: { reason?: string }): Promise<SaveOutcome> => {`],
  [`          writeRescue(chapter.id!, mine)`,
`          writeRescue(chapter.id!, mine, 'conflict')`],
])
