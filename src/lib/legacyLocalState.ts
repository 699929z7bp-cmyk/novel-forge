import { db } from '../db/db'
import type { Project } from '../db/types'

/**
 * 修订页的两笔状态以前放在 localStorage：
 *   六条修订清单的勾选（nf:checklist-<id>，更早是 novel-forge-checklist-<id>）
 *   文风「已采纳」（nf:style-adopted-<id>）
 * 放本机的代价是清缓存 / 换电脑就没了，所以搬进项目行，跟书一起走（导出、备份、同步都带走）。
 * 这里只负责「一次性搬家」：搬到就删旧键，字段已有值就绝不再碰。
 */

/** 老键：新键没有时按顺序回退，一本一本书各读各的 */
export const legacyChecklistKeys = (projectId: number) => [
  `nf:checklist-${projectId}`,
  `novel-forge-checklist-${projectId}`,
]
export const legacyStyleAdoptedKey = (projectId: number) => `nf:style-adopted-${projectId}`

/** 读一串字符串：坏 JSON、非数组、非字符串元素一律当没写过 */
export function readStringList(key: string): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? 'null') as unknown
    if (!Array.isArray(raw)) return []
    return [...new Set(raw.filter((x): x is string => typeof x === 'string' && x.trim() !== ''))]
  } catch {
    return []
  }
}

/** 按顺序找第一个有内容的键；老数据存的是清单文案，用 labelToKey 映射回稳定 key */
export function readLegacyList(keys: string[], labelToKey?: Map<string, string>): string[] {
  for (const key of keys) {
    const list = readStringList(key)
    if (!list.length) continue
    if (!labelToKey) return list
    return [...new Set(list.map((x) => labelToKey.get(x)).filter((x): x is string => Boolean(x)))]
  }
  return []
}

/**
 * 把这本书的 localStorage 状态搬进项目行。
 * 字段已是数组（哪怕是空数组）就说明搬过了，直接返回 —— 重复挂载、切换页面都不会再写第二次。
 */
export async function migrateLegacyLocalState(
  project: Project,
  labelToKey?: Map<string, string>,
): Promise<boolean> {
  if (project.id == null) return false
  const patch: Partial<Project> = {}
  const drop: string[] = []
  if (!Array.isArray(project.revisionChecks)) {
    patch.revisionChecks = readLegacyList(legacyChecklistKeys(project.id), labelToKey)
    drop.push(...legacyChecklistKeys(project.id))
  }
  if (!Array.isArray(project.styleAdopted)) {
    patch.styleAdopted = readLegacyList([legacyStyleAdoptedKey(project.id)])
    drop.push(legacyStyleAdoptedKey(project.id))
  }
  if (!drop.length) return false
  await db.projects.update(project.id, { ...patch, updatedAt: Date.now() })
  for (const key of drop) {
    try {
      localStorage.removeItem(key)
    } catch {
      /* 隐私模式下写不了，留着下次再说，不影响正确性 */
    }
  }
  return true
}
