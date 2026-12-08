import fs from 'node:fs'
const P = 'src/pages/ManuscriptPage.tsx'
let raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')
const must = (t) => { if (!src.includes(t)) throw new Error('MISS: ' + t.slice(0, 120)) }

// 1) 引入 VolumeGroup 类型
must(`import { groupByVolume, volumeLabel } from '../lib/volumes'`)
src = src.replace(
  `import { groupByVolume, volumeLabel } from '../lib/volumes'`,
  `import { groupByVolume, volumeLabel, type VolumeGroup } from '../lib/volumes'`,
)

// 2) 目录窗口化组件
const COMP = `
/** 目录一行的固定高度：占位行要按它算，2000 章才不会靠全量 DOM 撑出来 */
const LIST_ROW = 32
const LIST_HEAD = 28
/** 一屏先铺这么多行，滚动时按窗口换 */
const LIST_WIN = 60
const LIST_PAD = 8

/**
 * 章节目录：只渲染视口附近的一截。
 * 2000 章全量铺要挂两千个 button，每次进正文都要重排一遍；这里按固定行高建前缀和，
 * 上下各留一条撑高占位，滚动时二分找首行。
 */
function ChapterList({
  groups,
  hasVols,
  activeId,
  wordsById,
  onPick,
  onKeyDown,
}: {
  groups: VolumeGroup[]
  hasVols: boolean
  activeId: number
  wordsById: Map<number, number>
  onPick: (id: number) => void
  onKeyDown: (e: GridKey) => void
}) {
  type Slot = { kind: 'head'; label: string; n: number } | { kind: 'row'; c: ChapterRow }
  const ref = useRef<HTMLDivElement>(null)
  const slots = useMemo(() => {
    const out: Slot[] = []
    for (const g of groups) {
      if (hasVols) out.push({ kind: 'head', label: g.volume ? volumeLabel(g.volume) : '未分卷', n: g.chapters.length })
      for (const c of g.chapters) out.push({ kind: 'row', c })
    }
    return out
  }, [groups, hasVols])
  const tops = useMemo(() => {
    const t = [0]
    let h = 0
    for (const s of slots) {
      h += s.kind === 'head' ? LIST_HEAD : LIST_ROW
      t.push(h)
    }
    return t
  }, [slots])
  const [win, setWin] = useState({ s: 0, e: LIST_WIN })
  const ws = Math.min(win.s, slots.length)
  const we = Math.min(Math.max(win.e, ws), slots.length)

  // 换章（键盘、翻页、跳章）先把它挪进窗口，再滚到眼前
  useEffect(() => {
    const idx = slots.findIndex((s) => s.kind === 'row' && s.c.id === activeId)
    if (idx < 0) return
    setWin((w) => (idx >= w.s && idx < w.e ? w : { s: Math.max(0, idx - 8), e: idx + LIST_WIN }))
    requestAnimationFrame(() =>
      ref.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }),
    )
  }, [activeId, slots])

  const onScroll = () => {
    const el = ref.current
    if (!el) return
    const top = el.scrollTop - LIST_PAD
    const bottom = top + el.clientHeight
    let lo = 0
    let hi = slots.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (tops[mid + 1] <= top) lo = mid + 1
      else hi = mid
    }
    let end = lo
    while (end < slots.length && tops[end] < bottom + LIST_ROW * 6) end++
    const s = Math.max(0, lo - 6)
    setWin((w) => (w.s === s && w.e === end ? w : { s, e: end }))
  }

  const topH = tops[ws]
  const botH = Math.max(0, tops[slots.length] - tops[we])

  return (
    <div
      ref={ref}
      tabIndex={0}
      role="listbox"
      aria-label="章节列表（↑↓ 选择，回车进正文）"
      onKeyDown={onKeyDown}
      onScroll={onScroll}
      onFocus={(e) => {
        // 从别处 Tab 进来时，先把当前章滚到眼前
        if (e.target === e.currentTarget)
          ref.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
      }}
      className="min-h-0 flex-1 overflow-y-auto p-2 thin-scroll outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/40"
    >
      {topH > 0 && <div aria-hidden style={{ height: topH }} />}
      {slots.slice(ws, we).map((s) =>
        s.kind === 'head' ? (
          <div
            key={'h-' + s.label}
            style={{ height: LIST_HEAD }}
            className="flex items-center justify-between gap-2 px-2 text-[10.5px] text-ink-soft/85"
          >
            <span className="min-w-0 truncate font-medium">{s.label}</span>
            <span className="shrink-0 tabular-nums">{s.n} 章</span>
          </div>
        ) : (
          <button
            key={s.c.id}
            tabIndex={-1}
            role="option"
            aria-selected={s.c.id === activeId}
            data-active={s.c.id === activeId}
            onClick={() => onPick(s.c.id!)}
            style={{ height: LIST_ROW }}
            className={\`flex w-full items-center gap-2 rounded-lg px-2 text-left transition-[color,background-color,border-color,box-shadow,transform,opacity] \${
              s.c.id === activeId ? 'bg-surface shadow-sm' : 'hover:bg-surface/60'
            }\`}
          >
            <span className="w-6 shrink-0 text-[10px] text-ink-soft/85">{s.c.index}</span>
            <span className="min-w-0 flex-1 truncate text-[11px]">{s.c.title || '未命名'}</span>
            {s.c.status === 'done' && <span className="h-1 w-1 shrink-0 rounded-full bg-brand" title="定稿" />}
            <span className="w-11 shrink-0 text-right text-[10px] tabular-nums text-ink-soft/85">
              {wordsById.get(s.c.id!) ? wordsById.get(s.c.id!)!.toLocaleString() : '—'}
            </span>
          </button>
        ),
      )}
      {botH > 0 && <div aria-hidden style={{ height: botH }} />}
    </div>
  )
}

function ManuscriptInner() {`
must(`function ManuscriptInner() {`)
src = src.replace(`function ManuscriptInner() {`, COMP)

// 3) 字数只算一遍
must(`  const sorted = useMemo(
    () => [...(chapters ?? [])].sort((a, b) => a.index - b.index),
    [chapters],
  )`)
src = src.replace(
  `  const sorted = useMemo(
    () => [...(chapters ?? [])].sort((a, b) => a.index - b.index),
    [chapters],
  )`,
  `  const sorted = useMemo(
    () => [...(chapters ?? [])].sort((a, b) => a.index - b.index),
    [chapters],
  )

  /** 字数只扫一遍：目录、计数、筛选、翻页都要用，别各算各的 */
  const wordsById = useMemo(() => {
    const m = new Map<number, number>()
    for (const c of sorted) m.set(c.id!, countWords(c.content))
    return m
  }, [sorted])`,
)

// 4) total / counts / navList / 移动端下拉改用缓存
must(`  const total = sorted.reduce((s, c) => s + countWords(c.content), 0)`)
src = src.replace(
  `  const total = sorted.reduce((s, c) => s + countWords(c.content), 0)`,
  `  const total = sorted.reduce((s, c) => s + (wordsById.get(c.id!) ?? 0), 0)`,
)
must(`    empty: sorted.filter((c) => countWords(c.content) === 0).length,
    draft: sorted.filter((c) => c.status !== 'done' && countWords(c.content) > 0).length,`)
src = src.replace(
  `    empty: sorted.filter((c) => countWords(c.content) === 0).length,
    draft: sorted.filter((c) => c.status !== 'done' && countWords(c.content) > 0).length,`,
  `    empty: sorted.filter((c) => (wordsById.get(c.id!) ?? 0) === 0).length,
    draft: sorted.filter((c) => c.status !== 'done' && (wordsById.get(c.id!) ?? 0) > 0).length,`,
)
must(`    const words = countWords(c.content)`)
src = src.replace(`    const words = countWords(c.content)`, `    const words = wordsById.get(c.id!) ?? 0`)
must(`第 {c.index} 章 · {c.title || '未命名'}（{countWords(c.content)} 字）`)
src = src.replace(
  `第 {c.index} 章 · {c.title || '未命名'}（{countWords(c.content)} 字）`,
  `第 {c.index} 章 · {c.title || '未命名'}（{wordsById.get(c.id!) ?? 0} 字）`,
)

// 5) 键盘走位不再自己滚（窗口进由子组件管）
must(`    setActiveId(navList[next].id!)
    // 等 React 把 aria-selected 换成新的一项，再滚
    requestAnimationFrame(() =>
      listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }),
    )
  }`)
src = src.replace(
  `    setActiveId(navList[next].id!)
    // 等 React 把 aria-selected 换成新的一项，再滚
    requestAnimationFrame(() =>
      listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }),
    )
  }`,
  `    setActiveId(navList[next].id!)
  }`,
)
must(`  const listRef = useRef<HTMLDivElement>(null)\n`)
src = src.replace(`  const listRef = useRef<HTMLDivElement>(null)\n`, '')

fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('stage1 ok')
