import fs from 'node:fs'
const P = 'src/pages/ChapterPlanPage.tsx'
const raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')
const pairs = [
  [`/** 节奏带超过这个章数就不画了：一格不到 2px，看着像条脏线 */
const STRIP_MAX = 240`, `/** 节奏带一段最多画这么多章：再密一格不到 2px，看着像条脏线。超出的分段翻页看 */
const STRIP_MAX = 240`],
  [`  const [win, setWin] = useState({ s: 0, e: WIN })`, `  const [win, setWin] = useState({ s: 0, e: WIN })
  const [stripPage, setStripPage] = useState(0)`],
  [`  const jumpTo = (index: number) => {
    const slot = slotOf(index)
    if (slot < 0) return`, `  const jumpTo = (index: number) => {
    const slot = slotOf(index)
    if (slot < 0) return
    // 跳过去的章可能不在节奏带当前这一段，先把带翻到那一段
    const ord = sorted.findIndex((c) => c.index === index)
    if (ord >= 0) setStripPage(Math.floor(ord / STRIP_MAX))`],
  [`  const strip = sorted.slice(0, STRIP_MAX).map((c) => {`, `  const stripPages = Math.max(1, Math.ceil(sorted.length / STRIP_MAX))
  const sp = Math.min(stripPage, stripPages - 1)
  const strip = sorted.slice(sp * STRIP_MAX, (sp + 1) * STRIP_MAX).map((c) => {`],
  [`            {sorted.length > STRIP_MAX && <span className="text-amber-700">只画了前 {STRIP_MAX} 章</span>}`, `            {sorted.length > STRIP_MAX && (
              <span className="flex items-center gap-2 text-amber-700">
                <button type="button" onClick={() => setStripPage(Math.max(0, sp - 1))} disabled={sp === 0} className="underline-offset-2 hover:underline disabled:opacity-40">
                  往前一段
                </button>
                <span className="tabular-nums text-ink-soft">
                  第 {sorted[sp * STRIP_MAX].index}–{sorted[Math.min(sorted.length, (sp + 1) * STRIP_MAX) - 1].index} 章 / 共 {sorted.length} 章
                </span>
                <button type="button" onClick={() => setStripPage(sp + 1)} disabled={sp >= stripPages - 1} className="underline-offset-2 hover:underline disabled:opacity-40">
                  往后一段
                </button>
              </span>
            )}`],
]
for (const [a, b] of pairs) {
  if (!src.includes(a)) throw new Error('MISS :: ' + JSON.stringify(a.slice(0, 40)))
  src = src.replace(a, b)
}
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('P2-09 节奏带分段')
