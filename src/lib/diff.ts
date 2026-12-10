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