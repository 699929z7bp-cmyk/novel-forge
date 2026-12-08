import fs from 'node:fs'
const P = 'src/pages/ManuscriptPage.tsx'
let raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')
const start = src.indexOf(`  // 上一轮是关页/崩溃丢的（reason=unload）`)
const endMark = `  }, [])\n\n  const flush = async`
const end = src.indexOf(endMark, start)
if (start < 0 || end < 0) throw new Error('MISS')
const block = `  // 上一轮是关页/崩溃丢的（reason=unload）：库里没有更新的一版就自动写回去，不用人点
  useEffect(() => {
    if (!rescue || rescue.reason !== 'unload') return
    if (rescue.content === latest.current) {
      clearRescue(chapter.id!)
      setRescue(null)
      return
    }
    // 期间别的标签页写得更晚：交回原来的冲突条，不擅自覆盖
    if (chapter.updatedAt > rescue.at) {
      setRescue({ ...rescue, reason: 'conflict' })
      return
    }
    void forceSave(rescue.content)
    // 进场只试一次；之后的落盘仍走正常 flush
    // eslint-disable-next-line react-hooks/exhaustive-deps
`
src = src.slice(0, start) + block + src.slice(end)
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('cleaned effect')
