import fs from 'node:fs'
const P = 'src/pages/ManuscriptPage.tsx'
let raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')
const a = `    setSavedAt(at)
    return { status: 'saved', at }`
if (!src.includes(a)) throw new Error('MISS')
src = src.replace(a, `    setSavedAt(at)
    // 库里有这一版了，兜底副本就没用了
    clearRescue(chapter.id!)
    setRescue(null)
    return { status: 'saved', at }`)
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('clear rescue on success')
