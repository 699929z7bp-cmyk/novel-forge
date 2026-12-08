import fs from 'node:fs'
const P = 'src/pages/ManuscriptPage.tsx'
let raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')
const a = `    console.warn('[p105] mount rescue=', JSON.stringify(rescue && { reason: rescue.reason, len: rescue.content.length }), 'id=', chapter.id)`
if (!src.includes(a)) throw new Error('MISS')
src = src.replace(a, `    console.warn('[p105] mount rescue=', JSON.stringify(rescue && { reason: rescue.reason, len: rescue.content.length }), 'id=', chapter.id, 'raw=', JSON.stringify((localStorage.getItem('nf:rescue:' + chapter.id) || '').slice(-30)), 'rr=', JSON.stringify(!!readRescue(chapter.id!)))`)
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('instrumented2')
