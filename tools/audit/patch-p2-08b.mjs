import fs from 'node:fs'
const P = 'src/pages/OverviewPage.tsx'
const raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')
const pairs = [
  [`import { exportBackup } from '../lib/backup'`, `import { exportBackup } from '../lib/backup'\nimport { wordsOf } from '../lib/stats'`],
  [`    const written = sorted.reduce((s, c) => s + countWords(c.content), 0)`, `    const written = wordsOf(sorted)`],
]
for (const [a, b] of pairs) {
  if (!src.includes(a)) throw new Error('MISS :: ' + JSON.stringify(a.slice(0, 40)))
  src = src.replace(a, b)
}
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('overview words unified')
