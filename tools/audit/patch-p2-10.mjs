import fs from 'node:fs'
import path from 'node:path'
const FILES = [
  'src/pages/ChapterPlanPage.tsx','src/pages/DirectionPage.tsx','src/pages/ForeshadowPage.tsx','src/pages/ManuscriptPage.tsx',
  'src/pages/OpsPage.tsx','src/pages/OutlinePage.tsx','src/pages/OverviewPage.tsx','src/pages/ProjectsPage.tsx','src/pages/RevisionPage.tsx',
  'src/pages/VerifyPage.tsx','src/components/CommandPalette.tsx','src/components/Layout.tsx','src/components/SettingAssist.tsx',
]
const MAP = [
  ["db.projects.get(projectId)", 'projectById', 'projectById(projectId)'],
  ["db.chapters.where('projectId').equals(projectId).toArray()", 'chaptersOf', 'chaptersOf(projectId)'],
  ["db.projects.orderBy('updatedAt').reverse().toArray()", 'projectsByRecent', 'projectsByRecent()'],
]
const report = []
for (const rel of FILES) {
  const abs = path.resolve(rel)
  const raw = fs.readFileSync(abs, 'utf8')
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  let src = raw.replace(/\r\n/g, '\n')
  const used = new Set()
  let hits = 0
  for (const [from, name, to] of MAP) {
    while (src.includes(from)) {
      src = src.replace(from, to)
      used.add(name)
      hits++
    }
  }
  if (!hits) { report.push({ rel, hits: 0, skipped: true }); continue }
  // 插入 import：放在 db 那行后面；db 若已无用则连 import 一起删
  const depth = rel.startsWith('src/components') || rel.startsWith('src/pages') ? '../db' : './db'
  const imp = `import { ${[...used].sort().join(', ')} } from '${depth}/queries'`
  if (/db\./.test(src)) {
    src = src.replace(/^(import \{ db \} from '[^']+')\n/m, `$1\n${imp}\n`)
  } else {
    src = src.replace(/^import \{ db \} from '[^']+'\n/m, `${imp}\n`)
  }
  if (!src.includes(imp)) throw new Error('import MISS ' + rel)
  fs.writeFileSync(abs, src.replace(/\n/g, eol))
  report.push({ rel, hits, helpers: [...used].sort().join('+'), keepsDb: /db\./.test(src) })
}
console.log(JSON.stringify(report, null, 1))
