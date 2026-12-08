import fs from 'node:fs'
const P = 'src/pages/ChapterPlanPage.tsx'
const norm = (s) => s.replace(/\r\n/g, '\n')
let src = fs.readFileSync(P, 'utf8')
const eol = src.includes('\r\n') ? '\r\n' : '\n'
const must = (t) => {
  const n = norm(t)
  if (!norm(src).includes(n)) throw new Error('not found:\n' + t.slice(0, 200))
  return n
}
const oldAdd = `    // 新行排在最下面。等 liveQuery 把它渲染出来（两帧），滚过去、光标落到标题上，
    // 不然每次加章都要自己往下找一行空白。
    // 新行在最后，先把窗口推过去，否则它根本不在 DOM 里
    setWin({ s: Math.max(0, layout.total - 10), e: layout.total + 1 })
    const t0 = performance.now()
    const focusNew = () => {
      const tr = document.querySelector<HTMLElement>(\`table tbody tr[data-ch="\${next}"]\`)
      if (tr) {
        tr.scrollIntoView({ block: 'nearest' })
        tr.querySelector<HTMLInputElement>('input')?.focus()
        return
      }
      if (performance.now() - t0 < 1500) requestAnimationFrame(focusNew)
    }
    requestAnimationFrame(focusNew)`
const newAdd = `    // 新行要等 liveQuery 推上来才算数：记下它，total 一变就把窗口落到末尾并聚焦（见下）
    tailRef.current = next`
must(oldAdd)

const oldWin = `  const [win, setWin] = useState({ s: 0, e: WIN })
  useEffect(() => setWin({ s: 0, e: WIN }), [kw, projectId])`
const newWin = `  const [win, setWin] = useState({ s: 0, e: WIN })
  useEffect(() => setWin({ s: 0, e: WIN }), [kw, projectId])

  /** 新增章节后要跟着末尾走：只认落库后的 total，别用点击那一刻的旧值 */
  const tailRef = useRef<number | null>(null)
  useEffect(() => {
    const want = tailRef.current
    if (want == null) return
    setWin({ s: Math.max(0, layout.total - 12), e: layout.total + 1 })
    const t0 = performance.now()
    const focusNew = () => {
      const tr = document.querySelector<HTMLElement>(\`table tbody tr[data-ch="\${want}"]\`)
      if (tr) {
        tailRef.current = null
        tr.scrollIntoView({ block: 'nearest' })
        tr.querySelector<HTMLInputElement>('input')?.focus()
        return
      }
      if (performance.now() - t0 < 1500) requestAnimationFrame(focusNew)
    }
    requestAnimationFrame(focusNew)
  }, [layout.total])`
must(oldWin)

const out = norm(src).replace(norm(oldWin), newWin).replace(norm(oldAdd), newAdd).replace(/\n/g, eol)
fs.writeFileSync(P, out)
console.log('ok tail-follow')
