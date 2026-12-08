import fs from 'node:fs'
import path from 'node:path'
const ROOT = 'F:/新 小说工作台/src'
const edits = []
function must(file, oldText, newText) {
  const p = path.join(ROOT, file)
  const src = fs.readFileSync(p, 'utf8')
  const n = src.split(oldText).length - 1
  if (n !== 1) throw new Error(`[${file}] expected 1 match, got ${n}:\n${oldText.slice(0, 90)}`)
  edits.push({ p, src, oldText, newText })
}
const F = 'pages/ChapterPlanPage.tsx'

// ---- 窗口状态与偏移表 ----
must(
  F,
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

  if (!chapters || !characters || !volumes) return <PageSkeleton stats={4} main="h-64" rows={3} />`,
)

// ---- 跳章：先把目标挪进窗口 ----
must(
  F,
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
  }`,
)

// ---- 新增章节：窗口推到末尾 ----
must(
  F,
  `    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const rows = document.querySelectorAll('table tbody tr')`,
  `    // 新行在最后，先把窗口推过去，否则它根本不在 DOM 里
    setWin({ s: Math.max(0, layout.total - 10), e: layout.total + 1 })
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const rows = document.querySelectorAll('table tbody tr[data-ch]')`,
)

// ---- 回车在窗口边界继续往下走 ----
must(
  F,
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
    })`,
)

console.log('stage2 ok', edits.length)
for (const e of edits) fs.writeFileSync(e.p, e.src.replace(e.oldText, e.newText), 'utf8')
