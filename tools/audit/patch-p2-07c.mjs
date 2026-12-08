import fs from 'node:fs'
const P = 'src/pages/OverviewPage.tsx'
let raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let lines = raw.replace(/\r\n/g, '\n').split('\n')
if (lines[938].trim() !== '</Badge>') throw new Error('unexpected: ' + lines[938])
lines.splice(938, 1)
fs.writeFileSync(P, lines.join('\n').replace(/\n/g, eol))
console.log('removed stray </Badge>')
