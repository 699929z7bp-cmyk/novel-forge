import fs from 'node:fs'
const P = 'src/lib/verify.ts'
const raw = fs.readFileSync(P, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
let src = raw.replace(/\r\n/g, '\n')
const pairs = [
  [`export type SignalKind = 'window' | 'red' | 'blue' | 'normal'`, `export type SignalKind = 'window' | 'red' | 'blue' | 'normal' | 'na'`],
  [`  if (newInRank90d >= 3) {`, `  // 三个信号全是 0：这是「还没采到数」，不是「没人写」。判成蓝海会让人以为捡到机会
  const sampled = sameGenreInTop50 > 0 || topAvgWords > 0 || newInRank90d > 0
  if (!sampled) {
    return {
      kind: 'na',
      label: '数据不足',
      tone: 'neutral',
      reasons,
      advice: '三个信号一个都没填，判断不了。先抄一份分类榜前 50 的题材和字数进来，再看。',
    }
  }
  if (newInRank90d >= 3) {`],
]
for (const [a, b] of pairs) {
  if (!src.includes(a)) throw new Error('MISS :: ' + JSON.stringify(a.slice(0, 40)))
  src = src.replace(a, b)
}
fs.writeFileSync(P, src.replace(/\n/g, eol))
console.log('P3-01 全 0 不再判蓝海')
