import fs from 'node:fs'
const norm = (s) => s.replace(/\r\n/g, '\n')
const P = 'src/pages/ProjectsPage.tsx'
let raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = norm(raw)
const pairs = [
  [`  const create = async () => {
    const name = title.trim() || '未命名作品'`,
`  /** 已经占用的书名（trim 后比），用来挡重名——同名两本在看板和顶部切换器里分不出来 */
  const taken = new Set((projects ?? []).map((p) => p.title.trim()))
  const [dupAsk, setDupAsk] = useState('')

  const create = async (force = false) => {
    const name = title.trim().slice(0, 40)
    if (!name) return
    if (!force && taken.has(name)) {
      setDupAsk(name)
      return
    }
    setDupAsk('')`],
  [`                value={title}
                placeholder="例如：我在规则怪谈里当物业"
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && create()}`,
`                value={title}
                maxLength={40}
                placeholder="例如：我在规则怪谈里当物业"
                onChange={(e) => {
                  setTitle(e.target.value)
                  setDupAsk('')
                }}
                onKeyDown={(e) => e.key === 'Enter' && void create()}`],
  [`            <Btn variant="primary" onClick={create}>
              创建并进入选题
            </Btn>`,
`            <Btn variant="primary" disabled={!title.trim()} onClick={() => void create()}>
              创建并进入选题
            </Btn>`],
  [`          <div className="mt-4 flex justify-end gap-2">
            <Btn variant="ghost" onClick={() => setCreating(false)}>`,
`          {dupAsk && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
              已经有一本叫《{dupAsk}》了，两本同名在看板和顶部切换器里分不出来。
              <button className="ml-2 underline" onClick={() => void create(true)}>
                还是新建
              </button>
              <button className="ml-2 underline" onClick={() => setDupAsk('')}>
                改个名
              </button>
            </div>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <Btn variant="ghost" onClick={() => setCreating(false)}>`],
]
for (const [a, b] of pairs) {
  if (!src.includes(a)) throw new Error('MISS :: ' + a.slice(0, 60))
  src = src.replace(a, b)
}
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('patched ProjectsPage')
