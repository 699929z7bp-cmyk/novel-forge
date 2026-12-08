import fs from 'node:fs'
function edit(p, pairs) {
  const raw = fs.readFileSync(p, 'utf8')
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  let src = raw.replace(/\r\n/g, '\n')
  for (const [a, b] of pairs) {
    if (!src.includes(a)) throw new Error('MISS ' + p + ' :: ' + JSON.stringify(a.slice(0, 40)))
    src = src.replace(a, b)
  }
  fs.writeFileSync(p, src.replace(/\n/g, eol))
}
edit('src/pages/ProjectsPage.tsx', [
  [`import { countWords } from '../lib/rules'`, `import { wordsByProject } from '../lib/stats'`],
  [`    for (const c of chapters ?? []) {
      const s = touch(c.projectId)
      s.words += countWords(c.content)
      s.total += 1`, `    // 字数统一走 lib/stats，和总览同一个口径
    const words = wordsByProject(chapters ?? [])
    for (const [pid, n] of words) touch(pid).words = n

    for (const c of chapters ?? []) {
      const s = touch(c.projectId)
      s.total += 1`],
])
edit('src/pages/OverviewPage.tsx', [
  [`import { capacity, opsStats } from '../lib/ops'`, `import { capacity, opsStats } from '../lib/ops'\nimport { wordsOf } from '../lib/stats'`],
  [`    const written = sorted.reduce((s, c) => s + countWords(c.content), 0)`, `    const written = wordsOf(sorted)`],
])
console.log('P2-08 字数收敛到 lib/stats')
