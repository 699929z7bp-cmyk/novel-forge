import fs from 'node:fs'
import path from 'node:path'
const ROOT = 'F:/新 小说工作台/src'
const files = new Map()
const load = (f) => {
  if (!files.has(f)) files.set(f, fs.readFileSync(path.join(ROOT, f), 'utf8'))
  return files.get(f)
}
let n = 0
// 工作区是 CRLF（Windows git 恢复的），脚本里的模板串是 LF：按文件自己的行尾归一后再比
const norm = (src, t) => (src.includes('\r\n') ? t.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n') : t)
function must(f, oldText, newText) {
  const src = load(f)
  const o = norm(src, oldText)
  const c = src.split(o).length - 1
  if (c !== 1) throw new Error(`[${f}] expected 1 match, got ${c}:\n${oldText.slice(0, 100)}`)
  files.set(f, src.replace(o, norm(src, newText)))
  n++
}
const P = 'pages/ChapterPlanPage.tsx'

// ============ ScrollFade：把滚动回调透出来 ============
must('components/ScrollFade.tsx',
`export function ScrollFade({
  children,
  className,
  hint,
}: {
  children: ReactNode
  className?: string
  hint?: string
}) {
  const ref = useRef<HTMLDivElement>(null)`,
`export function ScrollFade({
  children,
  className,
  hint,
  onScroll,
}: {
  children: ReactNode
  className?: string
  hint?: string
  /** 容器自己在滚的时候回调，细纲表要靠它拿 scrollTop 做窗口化 */
  onScroll?: (el: HTMLDivElement) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const onScrollRef = useRef(onScroll)
  onScrollRef.current = onScroll`)

must('components/ScrollFade.tsx',
`      setScrolled(el.scrollLeft > 2)
    }`,
`      setScrolled(el.scrollLeft > 2)
      onScrollRef.current?.(el)
    }`)

// ============ 人物格收成单行，行高才稳得住 ============
must('components/CharacterPicker.tsx',
`            <span className="flex flex-wrap gap-1">
              {selected.map((c) => (
                <span key={c.id} className="rounded-md bg-paper-deep px-1 text-[10px] text-ink-soft">
                  {c.name}
                </span>
              ))}
            </span>`,
`            <span className="flex flex-nowrap items-center gap-1 overflow-hidden">
              {selected.slice(0, 2).map((c) => (
                <span key={c.id} className="whitespace-nowrap rounded-md bg-paper-deep px-1 text-[10px] text-ink-soft">
                  {c.name}
                </span>
              ))}
              {selected.length > 2 && (
                <span className="shrink-0 rounded-md bg-paper-deep px-1 text-[10px] text-ink-soft">
                  +{selected.length - 2}
                </span>
              )}
            </span>`)

// ============ 页面 1：import + 常量 + 视口 hook ============
must(P, `import { Fragment, useMemo, useRef, useState } from 'react'`,
`import { Fragment, useEffect, useMemo, useRef, useState } from 'react'`)

must(P, `const ths = \`\${th} sticky top-0 z-20 bg-paper\``,
`const ths = \`\${th} sticky top-0 z-20 bg-paper\`

/** 窗口化的行高：必须和真正渲染出来的高度一致，占位行才算得准 */
const ROW_H = 48
const HEAD_H = 36
/** 一屏至少先铺这么多行，滚动时再按窗口换 */
const WIN = 80

/** 窄屏只渲染卡片、宽屏只渲染表格：两边都挂等于把 DOM 翻倍 */
function useIsWide() {
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 768px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)')
    const on = () => setWide(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return wide
}`)

// ============ 页面 2：窗口状态与偏移表 ============
must(P,
`  const shownGroups = kw ? grouped.filter((g) => g.chapters.length > 0) : grouped

  if (!chapters || !characters || !volumes) return <PageSkeleton stats={4} main="h-64" rows={3} />`,
`  const shownGroups = kw ? grouped.filter((g) => g.chapters.length > 0) : grouped

  // —— 细纲表窗口化 ——
  // 两千章全量渲染要建 18 万个 DOM 节点、首屏几秒；这里只渲染视口附近的行，
  // 上下各用一条撑高行占位。行高固定（人物列已收成单行），占位才准。
  const wide = useIsWide()
  const layout = useMemo(() => {
    const starts: number[] = []
    const tops: number[] = [0]
    let total = 0
    let height = 0
    for (const g of shownGroups) {
      starts.push(total)
      if (hasRanges) {
        total++
        height += HEAD_H
        tops.push(height)
      }
      for (let i = 0; i < g.chapters.length; i++) {
        total++
        height += ROW_H
        tops.push(height)
      }
    }
    return { starts, tops, total, height }
  }, [shownGroups, hasRanges])

  const [win, setWin] = useState({ s: 0, e: WIN })
  useEffect(() => setWin({ s: 0, e: WIN }), [kw, projectId])
  const ws = Math.min(win.s, layout.total)
  const we = Math.min(Math.max(win.e, ws), layout.total)
  const topH = layout.tops[ws] ?? 0
  const botH = Math.max(0, layout.height - (layout.tops[we] ?? 0))

  /** 章号 → 扁平行号（含卷首分段行）。跳章、回车下移都要先知道它排第几 */
  const slotOf = (index: number) => {
    let acc = 0
    for (const g of shownGroups) {
      if (hasRanges) acc++
      const ci = g.chapters.findIndex((c) => c.index === index)
      if (ci >= 0) return acc + ci
      acc += g.chapters.length
    }
    return -1
  }

  const onTableScroll = (el: HTMLDivElement) => {
    const top = el.scrollTop
    const bottom = top + el.clientHeight
    let lo = 0
    let hi = layout.total
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (layout.tops[mid + 1] <= top) lo = mid + 1
      else hi = mid
    }
    let end = lo
    while (end < layout.total && layout.tops[end] < bottom + ROW_H * 6) end++
    const s = Math.max(0, lo - 6)
    setWin((w) => (w.s === s && w.e === end ? w : { s, e: end }))
  }

  if (!chapters || !characters || !volumes) return <PageSkeleton stats={4} main="h-64" rows={3} />`)

// ============ 页面 3：跳章先把目标挪进窗口 ============
must(P,
`  const jumpTo = (index: number) => {
    const el = document.getElementById(\`ch-\${index}\`)
    if (!el) return
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    setFlash(index)
    window.setTimeout(() => setFlash((f) => (f === index ? null : f)), 1500)
  }`,
`  const jumpTo = (index: number) => {
    const slot = slotOf(index)
    if (slot < 0) return
    // 目标行可能还没挂到 DOM 上：先把窗口挪过去，等它渲染出来再滚
    setWin({ s: Math.max(0, slot - 10), e: slot + 10 })
    setFlash(index)
    window.setTimeout(() => setFlash((f) => (f === index ? null : f)), 1500)
    requestAnimationFrame(() =>
      document.getElementById(\`ch-\${index}\`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
    )
  }`)

// ============ 页面 4：新增章节后窗口推到末尾 ============
must(P,
`    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const rows = document.querySelectorAll('table tbody tr')`,
`    // 新行在最后，先把窗口推过去，否则它根本不在 DOM 里
    setWin({ s: Math.max(0, layout.total - 10), e: layout.total + 1 })
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const rows = document.querySelectorAll('table tbody tr[data-ch]')`)

// ============ 页面 5：回车在窗口边界继续往下 ============
must(P,
`    el.blur() // 触发 onBlur 里的 save
    if (nextInput) {
      nextInput.focus()
      nextInput.select()
    }`,
`    el.blur() // 触发 onBlur 里的 save
    if (nextInput) {
      nextInput.focus()
      nextInput.select()
      return
    }
    // 走到窗口边界了：把窗口往前推一屏，再把焦点交给下一章同一列
    const cur = Number(tr.dataset.ch ?? 0)
    const slot = slotOf(cur)
    if (slot < 0) return
    setWin({ s: Math.max(0, slot - 20), e: slot + WIN })
    requestAnimationFrame(() => {
      const next = document.querySelector<HTMLInputElement>(
        \`table tbody tr[data-ch="\${cur + 1}"] td:nth-child(\${col + 1}) input\`,
      )
      next?.focus()
      next?.select()
    })`)

// ============ 页面 6：表格接滚动回调 ============
must(P,
`          <ScrollFade
            className="max-h-[clamp(16rem,calc(100dvh-18rem),48rem)] overflow-auto overscroll-contain thin-scroll"
          >`,
`          <ScrollFade
            onScroll={onTableScroll}
            className="max-h-[clamp(16rem,calc(100dvh-18rem),48rem)] overflow-auto overscroll-contain thin-scroll"
          >`)

// ============ 页面 7：tbody 加占位行、按窗口切组 ============
must(P,
`              <tbody>
                {shownGroups.map((g, gi) => (
                  <Fragment key={g.volume?.id ?? \`rest-\${gi}\`}>
                    {hasRanges && (`,
`              <tbody>
                {topH > 0 && (
                  <tr aria-hidden style={{ height: topH }}>
                    <td colSpan={12} className="border-0 p-0" />
                  </tr>
                )}
                {shownGroups.map((g, gi) => {
                  // 只渲染窗口内的行；整卷都在窗口外就整块跳过
                  const base = layout.starts[gi] + (hasRanges ? 1 : 0)
                  const headIdx = layout.starts[gi]
                  const headIn = hasRanges && headIdx >= ws && headIdx < we
                  const from = Math.max(0, ws - base)
                  const to = Math.min(g.chapters.length, we - base)
                  if (to <= from && !headIn) return null
                  return (
                  <Fragment key={g.volume?.id ?? \`rest-\${gi}\`}>
                    {hasRanges && headIn && (`)

must(P, `                      <tr className="bg-paper-deep/45">`,
`                      <tr className="bg-paper-deep/45" style={{ height: HEAD_H }}>`)

must(P,
`                    {g.chapters.map((row) => {
                      const words = countWords(row.content)
                      return (`,
`                    {g.chapters.slice(from, to).map((row) => {
                      const words = countWords(row.content)
                      return (`)

must(P,
`                        <tr
                          key={row.id}
                          id={\`ch-\${row.index}\`}`,
`                        <tr
                          key={row.id}
                          id={\`ch-\${row.index}\`}
                          data-ch={row.index}
                          style={{ height: ROW_H }}`)

must(P,
`                  </Fragment>
                ))}
              </tbody>`,
`                  </Fragment>
                  )
                })}
                {botH > 0 && (
                  <tr aria-hidden style={{ height: botH }}>
                    <td colSpan={12} className="border-0 p-0" />
                  </tr>
                )}
              </tbody>`)

// ============ 页面 8：窄屏/宽屏各只渲染一份 ============
must(P,
`          {visible.length > 0 && (
          <>
          <div className="space-y-2 md:hidden">`,
`          {visible.length > 0 && (
          <>
          {!wide && (
          <div className="space-y-2 md:hidden">`)

must(P,
`                })}
              </Fragment>
            ))}
          </div>

          <div className="hidden overflow-hidden rounded-xl border border-line bg-surface md:block">`,
`                })}
              </Fragment>
            ))}
          </div>
          )}

          {wide && (
          <div className="overflow-hidden rounded-xl border border-line bg-surface md:block">`)

must(P,
`            </table>
          </ScrollFade>
          </div>`,
`            </table>
          </ScrollFade>
          </div>
          )}`)

for (const [f, src] of files) fs.writeFileSync(path.join(ROOT, f), src, 'utf8')
console.log('applied edits:', n)
