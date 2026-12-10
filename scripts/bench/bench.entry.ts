import { wordsOf, wordsByProject } from '../../src/lib/stats'
import { diffText, summarizeDiff } from '../../src/lib/diff'

function chapter(i: number) {
  const base = '夜色深沉，长街尽头灯火明灭。他握紧手中长刀，缓步踏入巷口，靴底碾过散落的碎瓦，夜风卷起檐角的铜铃。'
  return { id: i, projectId: i % 12, content: Array(10).fill(base).join('') }
}

function best(fn: () => unknown, runs = 3): number {
  let min = Infinity
  for (let r = 0; r < runs; r++) {
    const t0 = process.hrtime.bigint()
    fn()
    const ms = Number(process.hrtime.bigint() - t0) / 1e6
    if (ms < min) min = ms
  }
  return Number(min.toFixed(2))
}

const sizes = [100, 1000, 3000]
const report: Array<Record<string, number>> = []
for (const n of sizes) {
  const chapters = Array.from({ length: n }, (_, i) => chapter(i))
  const before = chapters[0].content
  const after = before.slice(0, Math.floor(before.length * 0.9)) + '末尾追加的一段改写。'
  report.push({
    chapters: n,
    wordsOf_ms: best(() => wordsOf(chapters)),
    wordsByProject_ms: best(() => wordsByProject(chapters)),
    diffText_ms: best(() => summarizeDiff(diffText(before, after))),
  })
}
const out = { report, rssMB: Number((process.memoryUsage().rss / 1024 / 1024).toFixed(1)) }
console.log('BENCH_RESULT ' + JSON.stringify(out))