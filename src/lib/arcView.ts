import type { ArcEntry } from './pedigree'

/**
 * 弧线速览的分区与排序（B8，C-P1-5）。
 *
 * 上一版只有一条平铺的列表，顺序写死为「正文首现」；「正文未出现」的人靠一枚黄徽章
 * 混在已登场的人中间 —— 30 人时作者看不出「这条弧线还只是打算」。
 *
 * 现在先分区（已登场 / 规划中 / 还没进正文也没规划），再允许换排序。
 * 分区和排序都是纯函数：页面只负责渲染，单测直接量。
 */

export type ArcSort = 'first' | 'role' | 'gap'

export const ARC_SORTS: { key: ArcSort; label: string; hint: string }[] = [
  { key: 'first', label: '按首现', hint: '正文实测首现章优先，手填的计划章退后 —— 读者看到的顺序' },
  { key: 'role', label: '按功能位', hint: '主角 → 对手 → 助力，先看骨架再看配角' },
  { key: 'gap', label: '按三件套缺口', hint: '缺得最多的排前面：先补最要紧的几个人' },
]

export type ArcGroupKey = 'text' | 'plan' | 'none'

export interface ArcGroup {
  key: ArcGroupKey
  label: string
  desc: string
  items: ArcEntry[]
}

const GROUP_META: Record<ArcGroupKey, { label: string; desc: string }> = {
  text: { label: '已登场', desc: '正文里已经露面 —— 按正文实测首现排' },
  plan: { label: '规划中', desc: '填了计划出场章，正文还没写到这一章' },
  none: { label: '还没进正文也没规划', desc: '两样都没有：这些人现在只是名单上的名字' },
}

/** 功能位的业务顺序：和体检条、配额卡同一套 */
const ROLE_ORDER = ['主角', '主要对手', '终极对手', '助力者', '情感线', '对照组']

const roleRank = (role: string) => {
  const i = ROLE_ORDER.indexOf((role ?? '').trim())
  return i === -1 ? ROLE_ORDER.length : i
}

const chapterRank = (e: ArcEntry) => e.firstChapter ?? Number.MAX_SAFE_INTEGER

export function sortArcs(arcs: ArcEntry[], sort: ArcSort): ArcEntry[] {
  const list = [...arcs]
  if (sort === 'role') {
    return list.sort((a, b) => roleRank(a.char.role) - roleRank(b.char.role) || chapterRank(a) - chapterRank(b))
  }
  if (sort === 'gap') {
    return list.sort((a, b) => a.three.filled - b.three.filled || chapterRank(a) - chapterRank(b))
  }
  return list.sort((a, b) => chapterRank(a) - chapterRank(b))
}

/** 分区：三档顺序固定，空的分区不返回（不摆一排「0 人」） */
export function groupArcs(arcs: ArcEntry[], sort: ArcSort = 'first'): ArcGroup[] {
  const order: ArcGroupKey[] = ['text', 'plan', 'none']
  return order
    .map((key) => ({
      key,
      ...GROUP_META[key],
      items: sortArcs(
        arcs.filter((e) => e.source === key),
        sort,
      ),
    }))
    .filter((g) => g.items.length > 0)
}

/** 一句话说清当前排序在看什么（放在分区标题右边） */
export function sortHint(sort: ArcSort): string {
  return ARC_SORTS.find((s) => s.key === sort)?.hint ?? ''
}
