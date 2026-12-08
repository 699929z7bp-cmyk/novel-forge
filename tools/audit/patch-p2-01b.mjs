import fs from 'node:fs'
const norm = (s) => s.replace(/\r\n/g, '\n')
const P = 'src/pages/OverviewPage.tsx'
let raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = norm(raw)
const pairs = [
  [`import { useMemo, useState } from 'react'`, `import { useEffect, useMemo, useRef, useState } from 'react'`],
  [`    const issues = runChecks({
      chapters: sorted,
      characters,
      constraints: data.constraints,
      numericFacts: data.numericFacts,
      config: checksCfg,
    }).filter((i) => !data.dismissed.some((d) => d.key === i.key))
`, ``],
  [`        done: withText.length > 0 && issues.length === 0,
        val: issues.length ? \`\${issues.length} 条\` : withText.length ? '干净' : '待写正文',`,
`        done: withText.length > 0 && issues?.length === 0,
        val:
          issues == null
            ? '校验中…'
            : issues.length
              ? \`\${issues.length} 条\`
              : withText.length
                ? '干净'
                : '待写正文',`],
  [`    if (issues.length) {
      todos.push({ text: \`\${issues.length} 条一致性待确认\`, to: '/revision', tone: 'warn' })`,
`    if (issues?.length) {
      todos.push({ text: \`\${issues.length} 条一致性待确认\`, to: '/revision', tone: 'warn' })`],
  [`      ops,
      issues,
`, `      ops,
`],
  [`  }, [data, checksCfg, opsCfg])`,
`  }, [data, opsCfg])

  /**
   * 一致性校验要扫全书正文（2000 章 ≈ 300ms）：先让页面出画面，
   * 再在下一个任务里算，算完只补「几条待确认」这一块。
   * 依赖 key 取「章数 + 最新改章时间 + 已忽略条数」，所以打字不会引起重算。
   */
  const dataRef = useRef(data)
  dataRef.current = data
  const [issues, setIssues] = useState<ReturnType<typeof runChecks> | null>(null)
  const checksKey = useMemo(() => {
    const d = data
    if (!d?.chapters) return ''
    let max = 0
    for (const c of d.chapters) if ((c.updatedAt ?? 0) > max) max = c.updatedAt ?? 0
    return \`\${d.chapters.length}:\${max}:\${d.dismissed.length}\`
  }, [data])
  useEffect(() => {
    const d = dataRef.current
    if (!d?.project || !checksKey) return
    setIssues(null)
    const id = window.setTimeout(() => {
      setIssues(
        runChecks({
          chapters: [...d.chapters].sort((a, b) => a.index - b.index),
          characters: d.characters,
          constraints: d.constraints,
          numericFacts: d.numericFacts,
          config: checksCfg,
        }).filter((i) => !d.dismissed.some((x) => x.key === i.key)),
      )
    }, 0)
    return () => window.clearTimeout(id)
  }, [checksKey, checksCfg])`],
  [`    const n = view.issues.filter((i) => i.type === type).length`,
`    const n = (issues ?? []).filter((i) => i.type === type).length`],
]
for (const [a, b] of pairs) {
  if (!src.includes(a)) throw new Error('MISS :: ' + JSON.stringify(a.slice(0, 50)))
  src = src.replace(a, b)
}
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('patched Overview P2-01')
