import fs from 'node:fs'
const P = 'src/lib/flush.ts'
let raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')
const a = ` * 我们的自动保存是 700ms 防抖，正常使用不会丢字；但用户「打完最后一个字直接关标签」时，
 * 那 700ms 的窗口是真的会丢。Dexie 的写是异步的，beforeunload 里只能尽力而为，
 * 所以用 pagehide + visibilitychange 两个更早的时机去 flush。`
if (!src.includes(a)) throw new Error('MISS')
src = src.replace(
  a,
  ` * 我们的自动保存是 250ms 防抖，正常使用不会丢字；但用户「打完最后一个字直接关标签」时，
 * 那 250ms 的窗口仍可能丢。Dexie 的写是异步的，beforeunload 里只能尽力而为，
 * 所以用 pagehide + visibilitychange 两个更早的时机去 flush。`,
)
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('ok comment')
