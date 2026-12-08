import fs from 'node:fs'
const P = 'src/pages/OverviewPage.tsx'
let src = fs.readFileSync(P, 'utf8').replace(/\r\n/g, '\n')
const eol = fs.readFileSync(P, 'utf8').includes('\r\n') ? '\r\n' : '\n'
const pairs = [
  // 1) memo 不再依赖 issues
  [`  }, [data, opsCfg, issues])`, `  }, [data, opsCfg])`],
  // 2) 修订格在 memo 里只留占位
  [`        done: withText.length > 0 && issues?.length === 0,
        val:
          issues == null
            ? '校验中…'
            : issues.length
              ? \`\${issues.length} 条\`
              : withText.length
                ? '干净'
                : '待写正文',
`, `        done: false,
        val: '校验中…',
`],
  // 3) 待办里那条一致性挪到 memo 外
  [`    if (issues?.length) {
      todos.push({ text: \`\${issues.length} 条一致性待确认\`, to: '/revision', tone: 'warn' })
    }
`, ``],
  // 4) memo 之后补一层只算这两块的派生
  [`  if (!view) return <PageSkeleton stats={4} main="h-56" rows={2} />`,
`  /** 校验结果晚于首屏落地：只补「修订」格和那条待办，不重算整页 */
  const stageList = useMemo(() => {
    if (!view) return []
    const has = view.withText.length > 0
    const val = issues == null ? '校验中…' : issues.length ? \`\${issues.length} 条\` : has ? '干净' : '待写正文'
    return view.stageList.map((s) => (s.label === '修订' ? { ...s, done: has && issues?.length === 0, val } : s))
  }, [view, issues])
  const stageDone = stageList.filter((s) => s.done).length
  const currentStage = stageList.find((s) => !s.done)
  const todos = useMemo(() => {
    if (!view) return []
    if (!issues?.length) return view.todos
    const item = { text: \`\${issues.length} 条一致性待确认\`, to: '/revision', tone: 'warn' as const }
    const kept = view.todos.filter((t) => t.text !== '这一轮没什么红灯，继续写就行')
    const at = kept.length && kept[0].to === '/foreshadows' ? 1 : 0
    return [...kept.slice(0, at), item, ...kept.slice(at)]
  }, [view, issues])

  if (!view) return <PageSkeleton stats={4} main="h-56" rows={2} />`],
  // 5) JSX 改用派生值
  [`            已完成 {view.stageDone}/9
            {view.currentStage && \` · 下一步 \${view.currentStage.n}\`}`, `            已完成 {stageDone}/9
            {currentStage && \` · 下一步 \${currentStage.n}\`}`],
  [`          {view.stageList.map((s) => {
            const active = view.currentStage?.to === s.to`, `          {stageList.map((s) => {
            const active = currentStage?.to === s.to`],
  [`            {(todoOpen ? view.todos : view.todos.slice(0, 4)).map((t, i) => (`, `            {(todoOpen ? todos : todos.slice(0, 4)).map((t, i) => (`],
  [`          {view.todoMore > 0 && (`, `          {todos.length > 4 && (`],
  [`              <span>{todoOpen ? '收起' : \`还有 \${view.todoMore} 条没排进来\`}</span>`, `              <span>{todoOpen ? '收起' : \`还有 \${todos.length - 4} 条没排进来\`}</span>`],
]
for (const [a, b] of pairs) {
  if (!src.includes(a)) throw new Error('MISS :: ' + JSON.stringify(a.slice(0, 50)))
  src = src.replace(a, b)
}
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('slim revision patch applied')
