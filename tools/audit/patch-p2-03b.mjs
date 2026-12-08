import fs from 'node:fs'
const P = 'src/store/app.ts'
const raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')
const tail = `    {
      name: 'novel-forge-app',`
if (!src.includes(tail)) throw new Error('MISS tail')
const add = `
/** 老版本把 Key 明文塞在 localStorage 里：升级后搬进会话存储，并把明文抹掉 */
try {
  const raw = localStorage.getItem('novel-forge-app')
  const legacy = raw ? (JSON.parse(raw)?.state?.ai?.apiKey as string | undefined) : undefined
  if (legacy) {
    writeKey(legacy)
    useApp.setState({ ai: { ...useApp.getState().ai, apiKey: legacy } })
  }
} catch {
  /* 旧数据坏了就算了，不影响启动 */
}
`
src = src.replace(/\n$/, '\n') + add
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('legacy key migration added')
