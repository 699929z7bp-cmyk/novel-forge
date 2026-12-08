import fs from 'node:fs'
const P = 'src/pages/OverviewPage.tsx'
let raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let lines = raw.replace(/\r\n/g, '\n').split('\n')
const at = (n, must) => {
  const l = lines[n - 1]
  if (!l.includes(must)) throw new Error('line ' + n + ' mismatch: ' + JSON.stringify(l))
  return l
}
// 从下往上改，行号不动
at(930, 'view.cap.risk'); at(931, 'view.cap.risk')
lines.splice(929, 2,
`                {view.cap ? (`,
`                  <Badge tone={view.cap.risk === 'ok' ? 'brand' : view.cap.risk === 'warn' ? 'warn' : 'danger'}>`,
`                    {view.cap.risk === 'ok' ? '有缓冲' : view.cap.risk === 'warn' ? '缓冲不足' : '写一章更一章'}`,
`                  </Badge>`,
`                ) : (`,
`                  <span className="text-ink-soft">未设置日更</span>`,
`                )}`)
at(925, 'view.cap.workDays')
lines[924] = `              <dd className="font-medium">{view.cap ? \`\${view.cap.workDays.toLocaleString()} 天\` : '—'}</dd>`
at(921, 'view.cap.finishDate')
lines[920] = `              <dd className="font-medium">{view.cap?.finishDate ?? '未设置'}</dd>`
at(582, 'view.cap.stockDays')
lines[581] = `              <div className="font-serif text-base">{view.cap ? view.cap.stockDays : '—'}</div>`
at(535, 'view.cap.gap')
lines[534] = `                 <span>缺口 {view.cap?.gap.toLocaleString() ?? '—'} 字</span>`
at(534, 'view.cap.progress')
lines[533] = `                 <span>整本 {((view.cap?.progress ?? 0) * 100).toFixed(2)}%</span>`
at(530, 'view.cap.progress')
lines[529] = `                   style={{ width: \`\${Math.min(100, ((view.cap?.progress ?? 0) * 100))}%\` }}`
at(525, 'view.cap.finishDate')
lines[524] = `                 {project.dailyWords > 0
                   ? \`\${project.dailyWords.toLocaleString()} 字，预计 \${view.cap?.finishDate} 完本\`
                   : '还没设日更，算不出完本日期'}`
at(477, 'view.cap.progress')
lines[476] = `            hint={\`目标 \${project.targetWords.toLocaleString()} 字 · 已完成 \${((view.cap?.progress ?? 0) * 100).toFixed(2)}%\`}`
fs.writeFileSync(P, lines.join('\n').replace(/\n/g, eol))
console.log('patched Overview')
