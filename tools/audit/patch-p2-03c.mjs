import fs from 'node:fs'
const P = 'src/store/app.ts'
const raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')
const a = `        return { ...next, ai: { ...next.ai, apiKey: readKey() } }`
if (!src.includes(a)) throw new Error('MISS merge')
src = src.replace(a, `        // 老配置可能缺字段：先用默认值兜底，免得某个页面读到 undefined 就整页崩
        return { ...next, ai: { ...DEFAULT_AI, ...next.ai, apiKey: readKey() } }`)
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('ai merge hardened')
