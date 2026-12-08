import fs from 'node:fs'
const norm = (s) => s.replace(/\r\n/g, '\n')
function patch(p, pairs) {
  let raw = fs.readFileSync(p, 'utf8')
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  let src = norm(raw)
  for (const [a, b] of pairs) {
    if (!src.includes(a)) throw new Error('MISS in ' + p + ' :: ' + a.slice(0, 70))
    src = src.replace(a, b)
  }
  fs.writeFileSync(p, src.replace(/\n/g, eol))
  console.log('patched', p)
}

patch('src/lib/ops.ts', [
  [`export function capacity(i: CapacityInput): Capacity {
  const daily = Math.max(1, i.dailyWords)`,
`export function capacity(i: CapacityInput): Capacity | null {
  // 日更没设（0 或负数）：与其用 1 字/天推出几千年后的假日期，不如返回 null 让页面说「未设置」
  if (!Number.isFinite(i.dailyWords) || i.dailyWords <= 0) return null
  const daily = i.dailyWords`],
  [`export function dailyPlans(i: CapacityInput): { daily: number; finishDate: string; perWeek: number }[] {
  return DAILY_TIERS.map((daily) => {
    const c = capacity({ ...i, dailyWords: daily })
    return { daily, finishDate: c.finishDate, perWeek: c.perWeek }
  })
}`,
`export function dailyPlans(i: CapacityInput): { daily: number; finishDate: string; perWeek: number }[] {
  return DAILY_TIERS.flatMap((daily) => {
    const c = capacity({ ...i, dailyWords: daily })
    return c ? [{ daily, finishDate: c.finishDate, perWeek: c.perWeek }] : []
  })
}`],
])

patch('src/pages/OpsPage.tsx', [
  [`import { useLiveQuery } from 'dexie-react-hooks'`,
`import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'`],
  [`  if (!project || !proj || !chapters || !retentions || !dailyRows || !cap) {
    return <PageSkeleton stats={4} main="h-64" rows={2} />
  }`,
`  if (!project || !proj || !chapters || !retentions || !dailyRows) {
    return <PageSkeleton stats={4} main="h-64" rows={2} />
  }
  // 日更没设（0/负数）：不推算日期，也不拿 1 字/天凑一个假日期
  if (!cap) {
    return (
      <div className="space-y-4">
        <PageHeader step="⑧" title="连载运营" desc="这一页靠日更字数推算完本日期。日更没设，先立个日更再来看。" />
        <div className="rounded-xl border border-line/70 bg-surface px-4 py-8 text-center text-[12px] leading-relaxed text-ink-soft">
          这个项目还没设日更字数，算不出完本日期。
          <br />
          <Link to="/setup" className="mt-2 inline-block text-brand underline">
            去立项页设置日更
          </Link>
        </div>
      </div>
    )
  }`],
])

patch('src/pages/OverviewPage.tsx', [
  [`hint={\`目标 \${project.targetWords.toLocaleString()} 字 · 已完成 \${(view.cap.progress * 100).toFixed(2)}%\`}`,
`hint={\`目标 \${project.targetWords.toLocaleString()} 字 · 已完成 \${((view.cap?.progress ?? 0) * 100).toFixed(2)}%\`}`],
  [`                 {project.dailyWords.toLocaleString()} 字，预计 {view.cap.finishDate} 完本`,
`                 {project.dailyWords > 0
                   ? \`\${project.dailyWords.toLocaleString()} 字，预计 \${view.cap?.finishDate} 完本\`
                   : '还没设日更，算不出完本日期'}`],
  [`style={{ width: \`\${Math.min(100, view.cap.progress * 100)}%\` }}`,
`style={{ width: \`\${Math.min(100, (view.cap?.progress ?? 0) * 100)}%\` }}`],
  [`<span>整本 {(view.cap.progress * 100).toFixed(2)}%</span>
                 <span>缺口 {view.cap.gap.toLocaleString()} 字</span>`,
`<span>整本 {((view.cap?.progress ?? 0) * 100).toFixed(2)}%</span>
                 <span>缺口 {(view.cap?.gap ?? Math.max(0, project.targetWords - view.written)).toLocaleString()} 字</span>`],
  [`              <div className="font-serif text-base">{view.cap.stockDays}</div>`,
`              <div className="font-serif text-base">{view.cap ? view.cap.stockDays : '—'}</div>`],
  [`              <dd className="font-medium">{view.cap.finishDate}</dd>`,
`              <dd className="font-medium">{view.cap?.finishDate ?? '未设置'}</dd>`],
  [`              <dd className="font-medium">{view.cap.workDays.toLocaleString()} 天</dd>`,
`              <dd className="font-medium">{view.cap ? \`\${view.cap.workDays.toLocaleString()} 天\` : '—'}</dd>`],
  [`                <Badge tone={view.cap.risk === 'ok' ? 'brand' : view.cap.risk === 'warn' ? 'warn' : 'danger'}>
                  {view.cap.risk === 'ok' ? '有缓冲' : view.cap.risk === 'warn' ? '缓冲不足' : '写一章更一章'}
                </Badge>`,
`                {view.cap ? (
                  <Badge tone={view.cap.risk === 'ok' ? 'brand' : view.cap.risk === 'warn' ? 'warn' : 'danger'}>
                    {view.cap.risk === 'ok' ? '有缓冲' : view.cap.risk === 'warn' ? '缓冲不足' : '写一章更一章'}
                  </Badge>
                ) : (
                  <span className="text-ink-soft">未设置日更</span>
                )}`],
])
