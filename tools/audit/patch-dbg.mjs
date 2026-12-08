import fs from 'node:fs'
const P = 'src/pages/ManuscriptPage.tsx'
let raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')
const a = `  useEffect(() => {
    if (!rescue || rescue.reason !== 'unload') return`
if (!src.includes(a)) throw new Error('MISS')
src = src.replace(a, `  useEffect(() => {
    console.warn('[p105] mount rescue=', JSON.stringify(rescue && { reason: rescue.reason, len: rescue.content.length }), 'id=', chapter.id)
    if (!rescue || rescue.reason !== 'unload') return`)
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('instrumented')
