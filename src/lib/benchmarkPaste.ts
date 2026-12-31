/**
 * 手动录入对标书：把一段粘贴文本解析成待导入行。
 *
 * 为什么要有这个：联网榜单在网页版被对方 CORS 拒绝、旧桌面版没有 cloud_get、
 * 当日额度用尽（429）时都拉不到数据，此前页面提示「改用批量粘贴」却根本没有入口。
 * 这里给那条退路一个真正可用的落地——纯函数，可单测，不碰库。
 *
 * 每行一本，字段用竖线 / 制表符 / 中文逗号分隔：
 *   书名 | 作者 | 字数(万字) | 状态
 * 只有书名是必填；作者缺省「佚名」，字数非法记 0，
 * 状态认「完结 / completed → 完结」「断更 / paused / 太监 → 断更」，其余按连载。
 * 书名去重（去空格转小写），空行、纯分隔符行跳过。
 */

export interface ManualBenchmark {
  title: string
  author: string
  words: number
  /** 三态：完结 / 连载 / 断更（断更的书不该被算成还在更） */
  status: '完结' | '连载' | '断更'
}

const SPLIT = /\s*[|｜\t，,]\s*/

/** 字数夹到 [0,2000] 万字，非法值记 0，与 DsImportPanel 的 clampW 同口径 */
function clampW(raw: string | undefined): number {
  if (!raw) return 0
  const n = Number(raw.replace(/[万字\s]/g, ''))
  return Number.isFinite(n) ? Math.min(2000, Math.max(0, Math.round(n))) : 0
}

export function parseBenchmarkPaste(raw: string): ManualBenchmark[] {
  const out: ManualBenchmark[] = []
  const seen = new Set<string>()
  for (const line of raw.split(/\r?\n/)) {
    // 不能过滤空单元格：作者 / 字数留空时列会前移，状态就串到字数位上。
    // 按位置取，空位用缺省值补。
    const cells = line.split(SPLIT).map((c) => c.trim())
    const title = cells[0] ?? ''
    const key = title.replace(/\s+/g, '').toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    const statusRaw = (cells[3] ?? '').toLowerCase()
    const status: ManualBenchmark['status'] =
      statusRaw === '完结' || statusRaw === 'completed'
        ? '完结'
        : statusRaw === '断更' || statusRaw === 'paused' || statusRaw === '太监'
          ? '断更'
          : '连载'
    out.push({
      title,
      author: cells[1] || '佚名',
      words: clampW(cells[2]),
      status,
    })
  }
  return out
}
