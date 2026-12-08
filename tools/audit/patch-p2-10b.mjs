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
    while (src.includes(from)) { src = src.replace(from, to); used.add(name); hits++ }
  }
  if (!hits) { report.push({ rel, hits: 0 }); continue }
  const imp = `import { ${[...used].sort().join(', ')} } from '../db/queries'`
  const stillUsesDb = /db\./.test(src)
  const m = src.match(/^import \{([^}]*)\} from '(\.\.?\/db\/db)'$/m)
  if (!m) throw new Error('db import MISS ' + rel)
  if (stillUsesDb) {
    src = src.replace(m[0], `${m[0]}\n${imp}`)
  } else {
    const names = m[1].split(',').map((x) => x.trim()).filter((x) => x && x !== 'db')
    const next = names.length ? `import { ${names.join(', ')} } from '${m[2]}'` : ''
    src = src.replace(m[0], next ? `${next}\n${imp}` : imp)
  }
  fs.writeFileSync(abs, src.replace(/\n/g, eol))
  report.push({ rel, hits, helpers: [...used].sort().join('+'), keepsDb: stillUsesDb })
}
console.log(JSON.stringify(report, null, 1))
