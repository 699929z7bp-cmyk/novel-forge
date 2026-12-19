export type DiffOp = 'same' | 'del' | 'add'

export interface DiffRow {
  op: DiffOp
  text: string
}

/** 按段落（空行/换行切段）做最长公共子序列对齐，标出哪段删了、哪段新加。
 *  纯函数、不碰 DOM。段落对齐够看「改了哪几处」，不做逐字符高亮——长章逐字符 diff 又重又乱。 */
export function diffText(before: string, after: string): DiffRow[] {
  const pa = splitParas(before)
  const pb = splitParas(after)
  const n = pa.length
  const m = pb.length
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = pa[i] === pb[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const rows: DiffRow[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (pa[i] === pb[j]) {
      rows.push({ op: 'same', text: pa[i] })
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rows.push({ op: 'del', text: pa[i] })
      i++
    } else {
      rows.push({ op: 'add', text: pb[j] })
      j++
    }
  }
  while (i < n) rows.push({ op: 'del', text: pa[i++] })
  while (j < m) rows.push({ op: 'add', text: pb[j++] })
  return rows
}

function splitParas(text: string): string[] {
  return text
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

/** 对照摘要：新增几段、删掉几段，给列表上一句人话 */
export function summarizeDiff(rows: DiffRow[]): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const r of rows) {
    if (r.op === 'add') added++
    else if (r.op === 'del') removed++
  }
  return { added, removed }
}

/** 参与「任选两版对照」的最小快照信息；只依赖这几个字段，纯函数好测 */
export interface VersionRef {
  id: number
  at: number
  content: string
}

/**
 * 任意两版逐段对照。调用方不需要管谁先谁后：这里按 at 排序，时间早的当「旧版」、
 * 晚的当「新版」，diff 方向固定成 旧 → 新，作者读起来才顺。
 * at 相同（同一毫秒存的两条）用 id 兜底，保证结果稳定可复现。
 */
export function diffTwoVersions(
  a: VersionRef,
  b: VersionRef,
): { rows: DiffRow[]; summary: { added: number; removed: number }; older: VersionRef; newer: VersionRef } {
  const older = a.at < b.at || (a.at === b.at && a.id < b.id) ? a : b
  const newer = older === a ? b : a
  const rows = diffText(older.content, newer.content)
  return { rows, summary: summarizeDiff(rows), older, newer }
}