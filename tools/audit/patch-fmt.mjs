import fs from 'node:fs'
const P = 'src/pages/ChapterPlanPage.tsx'
let src = fs.readFileSync(P, 'utf8')
const eol = src.includes('\r\n') ? '\r\n' : '\n'
const n = src.replace(/\r\n/g, '\n')
const old = `  }, [layout.total])
  const ws = Math.min(win.s, layout.total)`
const neu = `  }, [layout.total])

  const ws = Math.min(win.s, layout.total)`
if (!n.includes(old)) throw new Error('miss')
fs.writeFileSync(P, n.replace(old, neu).replace(/\n/g, eol))
console.log('ok fmt')
