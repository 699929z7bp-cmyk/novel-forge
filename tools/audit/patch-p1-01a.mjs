import fs from 'node:fs'
import path from 'node:path'

const ROOT = 'F:/新 小说工作台/src'
const edits = []
function must(file, oldText, newText) {
  const p = path.join(ROOT, file)
  const src = fs.readFileSync(p, 'utf8')
  const n = src.split(oldText).length - 1
  if (n !== 1) throw new Error(`[${file}] expected 1 match, got ${n}:\n${oldText.slice(0, 80)}`)
  edits.push({ p, src, oldText, newText })
}

// ---------- 1. ScrollFade 透出滚动回调 ----------
must(
  'components/ScrollFade.tsx',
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
  onScrollRef.current = onScroll`,
)

must(
  'components/ScrollFade.tsx',
  `      setScrolled(el.scrollLeft > 2)
    }`,
  `      setScrolled(el.scrollLeft > 2)
      onScrollRef.current?.(el)
    }`,
)

// ---------- 2. 人物格收成单行，行高才稳得住 ----------
must(
  'components/CharacterPicker.tsx',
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
            </span>`,
)

// ---------- 3. 页面：常量 + 视口 hook ----------
must(
  'pages/ChapterPlanPage.tsx',
  `import { Fragment, useMemo, useRef, useState } from 'react'`,
  `import { Fragment, useEffect, useMemo, useRef, useState } from 'react'`,
)

must(
  'pages/ChapterPlanPage.tsx',
  `const ths = \`\${th} sticky top-0 z-20 bg-paper\``,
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
}`,
)

console.log('stage1 ok', edits.length)
for (const e of edits) fs.writeFileSync(e.p, e.src.replace(e.oldText, e.newText), 'utf8')
