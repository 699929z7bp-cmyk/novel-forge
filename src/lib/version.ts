/**
 * 版本号比较：自更新判断「清单里的版本是否比本机新」。
 * 只认主.次.补丁三段数字，忽略 v 前缀、预发布后缀等非数字尾巴。
 */

/** 解析为三段整数；缺段补 0，非数字段按 0 兜底 */
export function parseVersion(v: string): [number, number, number] {
  const parts = String(v ?? '').trim().replace(/^v/i, '').split('.')
  const nums = parts.slice(0, 3).map((p) => {
    const n = Number.parseInt(p, 10)
    return Number.isFinite(n) ? n : 0
  })
  while (nums.length < 3) nums.push(0)
  return [nums[0], nums[1], nums[2]]
}

/** a 与 b 比较：a<b 返回 -1，相等返回 0，a>b 返回 1 */
export function compareVersion(a: string, b: string): -1 | 0 | 1 {
  const pa = parseVersion(a)
  const pb = parseVersion(b)
  for (let i = 0; i < 3; i++) {
    if (pa[i] < pb[i]) return -1
    if (pa[i] > pb[i]) return 1
  }
  return 0
}

/** latest 比 current 新（存在可更新版本） */
export function isNewerVersion(current: string, latest: string): boolean {
  return compareVersion(current, latest) < 0
}