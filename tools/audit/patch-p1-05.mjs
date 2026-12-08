import fs from 'node:fs'
const P = 'src/pages/ManuscriptPage.tsx'
let raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')
const a = `    timer.current = window.setTimeout(flush, 700)`
if (!src.includes(a)) throw new Error('MISS')
src = src.replace(
  a,
  `    // 250ms：打字时基本感觉不到落库，断电最多丢一句话；切章/切标签/关页另有一路立刻 flush
    timer.current = window.setTimeout(flush, 250)`,
)
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('ok debounce 250')
