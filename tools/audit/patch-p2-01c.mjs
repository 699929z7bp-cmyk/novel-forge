import fs from 'node:fs'
const P = 'src/pages/OverviewPage.tsx'
let raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')
const start = src.indexOf('  /**\n   * 一致性校验要扫全书正文')
const endMark = '  }, [checksKey, checksCfg])\n'
const end = src.indexOf(endMark)
if (start < 0 || end < 0) throw new Error('MISS block')
const block = src.slice(start, end + endMark.length)
let rest = src.slice(0, start) + src.slice(end + endMark.length)
// 清掉块后面多余的空行
rest = rest.replace(/\n\n\n+/, '\n\n')
const anchor = '  const view = useMemo(() => {'
if (!rest.includes(anchor)) throw new Error('MISS anchor')
rest = rest.replace(anchor, block + '\n' + anchor)
fs.writeFileSync(P, rest.replace(/\n/g, eol))
console.log('moved state block above view memo')
