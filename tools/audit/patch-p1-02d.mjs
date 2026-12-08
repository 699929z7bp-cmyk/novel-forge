import fs from 'node:fs'
const P = 'src/pages/ManuscriptPage.tsx'
let raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')
const rep = (a, b) => { if (!src.includes(a)) throw new Error('MISS ' + a.slice(0, 80)); src = src.replace(a, b) }
rep(`    const idx = slots.findIndex((s) => s.kind === 'row' && s.c.id === activeId)
    if (idx < 0) return`,
`    const idx = slots.findIndex((s) => s.kind === 'row' && s.c.id === activeId)
    // 当前章被筛掉了：窗口回顶，不然会夹在末尾、列表看着是空的
    if (idx < 0) {
      setWin({ s: 0, e: LIST_WIN })
      return
    }`)
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('ok')
