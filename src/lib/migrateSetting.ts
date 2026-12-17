/**
 * B2-2 的数据迁移：世界观里的「势力」维度并入势力库。
 *
 * 为什么必须迁：同一个宗门，以前能同时存在于「世界观 · 势力维」和「势力」栏，
 * 一边写理念、一边写盟友，写到三十万字必然对不上，而体检还算两次。
 * 迁完维度表里不再有 dimension='势力'，势力只剩一处入口。
 *
 * 这里做成纯函数，是因为迁移只能跑一次、跑坏了很难回滚：
 * 先在单测里把「同名并入 / 不同名新建 / 空内容 / 重复跑」四种情况钉死，
 * 再由 Dexie 的 upgrade 调用，避免把判断写在事务回调里没法测。
 */

export interface WorldDimForMerge {
  id?: number
  projectId: number
  dimension: string
  content: string
  revealVolume?: number | null
  order?: number
  createdAt?: number
}

export interface FactionForMerge {
  id?: number
  projectId: number
  name: string
  stance?: string
  ideology?: string
}

export interface FactionDraft {
  projectId: number
  name: string
  type: string
  ideology: string
  stance: string
  allies: string[]
  enemies: string[]
  note: string
  revealVolume: number | null
  order: number
  createdAt: number
  updatedAt: number
}

export interface WorldDimMergePlan {
  /** 要删掉的世界观行（迁完就不该再留着） */
  deletes: number[]
  /** 同名势力：把这段内容并到 stance，不覆盖原有文字 */
  updates: { id: number; stance: string }[]
  /** 没有同名势力：建一条草稿，内容先放 ideology */
  creates: FactionDraft[]
}

const NAME_CAP = 24

/** 世界观内容没有「名字」字段：取第一行当势力名，取不到就叫未命名势力 */
export function factionNameOf(content: string): string {
  const first = (content ?? '').split(/\r?\n/)[0]?.trim() ?? ''
  const cut = first.slice(0, NAME_CAP).trim()
  return cut || '未命名势力'
}

export function planWorldDimMerge(
  dims: readonly WorldDimForMerge[],
  factions: readonly FactionForMerge[],
  at = Date.now(),
): WorldDimMergePlan {
  const plan: WorldDimMergePlan = { deletes: [], updates: [], creates: [] }
  const byName = new Map<string, FactionForMerge>()
  for (const f of factions) {
    const k = `${f.projectId}::${(f.name ?? '').trim()}`
    if (!byName.has(k)) byName.set(k, f)
  }
  let order = factions.reduce((m, f) => Math.max(m, (f as { order?: number }).order ?? 0), 0)

  for (const d of dims) {
    if (d.dimension !== '势力' || d.id == null) continue
    const content = (d.content ?? '').trim()
    const name = factionNameOf(content)
    const key = `${d.projectId}::${name}`
    const hit = byName.get(key)

    if (hit && hit.id != null) {
      const prev = (hit.stance ?? '').trim()
      // 重复跑不叠加：同一段已经并进去了就不再写第二遍
      if (content && !prev.includes(content)) {
        const stance = [prev, content].filter(Boolean).join('\n')
        plan.updates.push({ id: hit.id, stance })
        byName.set(key, { ...hit, stance })
      }
    } else if (content) {
      order += 1
      plan.creates.push({
        projectId: d.projectId,
        name,
        type: '其他',
        ideology: content,
        stance: '',
        allies: [],
        enemies: [],
        note: '由世界观「势力」维度迁移（B2-2）',
        revealVolume: d.revealVolume ?? null,
        order,
        createdAt: d.createdAt ?? at,
        updatedAt: at,
      })
      // 同一份数据里若有两条同名维度，第二条会并到刚建的那条上
      byName.set(key, { projectId: d.projectId, name, stance: '', ideology: content })
    }
    plan.deletes.push(d.id)
  }
  return plan
}
