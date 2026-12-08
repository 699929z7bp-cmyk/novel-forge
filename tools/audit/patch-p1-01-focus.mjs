import fs from 'node:fs'
const P = 'src/pages/ChapterPlanPage.tsx'
const norm = (s) => s.replace(/\r\n/g, '\n')
let src = fs.readFileSync(P, 'utf8')
const eol = src.includes('\r\n') ? '\r\n' : '\n'
const must = (t) => {
  const n = norm(t)
  if (!norm(src).includes(n)) throw new Error('not found:\n' + t.slice(0, 160))
  return n
}
const oldBlock = `    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const rows = document.querySelectorAll('table tbody tr[data-ch]')
        const last = rows[rows.length - 1] as HTMLElement | undefined
        if (!last) return
        last.scrollIntoView({ block: 'nearest' })
        last.querySelector<HTMLInputElement>('input')?.focus()
      }),
    )`
const newBlock = `    const t0 = performance.now()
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
must(oldBlock)
const out = norm(src).replace(norm(oldBlock), newBlock).replace(/\n/g, eol)
fs.writeFileSync(P, out)
console.log('ok add-focus')
