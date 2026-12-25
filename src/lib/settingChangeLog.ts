import { db } from '../db/db'
import type { ID } from '../db/types'
import { SETTING_TITLE_KEY, type SettingTabId } from './settingFields'
import { tabOfTable } from './settingTabs'
import { changedFields } from './settingHistory'

/**
 * 全书的设定改动流水（P1-5）。
 *
 * 单条设定的「改动历史」只回答「这一条被谁改过」；可作者真正要查的是
 * 「昨天下午我到底动了哪些设定」—— 尤其是两个人轮流改一本书的时候，
 * 一条条点进去看二十个版本，等于没有历史。
 *
 * 这里只读 settingHistory（本机表，按 projectId 有索引），不写任何东西：
 * 每条都带表名、条目标题、动作、谁、改了哪几格；点进去回到那条设定。
 */
export interface ChangeLogRow {
  id: ID
  at: number
  table: string
  rowId: number
  /** 落在哪一栏（名词表 / 势力 …）；人物谱系这类不在设定页的也照实写 */
  tab: string
  name: string
  action: string
  actor: string
  fields: string[]
}

const parseRow = (raw: string): Record<string, unknown> => {
  try {
    const v = JSON.parse(raw)
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function titleKeyOfTable(table: string): { tab: string; key: string } {
  const tab = tabOfTable(table as never)
  if (!tab) return { tab: '人物谱系', key: 'name' }
  return { tab, key: SETTING_TITLE_KEY[tab as SettingTabId] ?? 'name' }
}

export async function bookHistory(projectId: ID, limit = 80): Promise<ChangeLogRow[]> {
  // 历史按插入顺序写，倒着取最近 limit*2 条再折一遍：合并版本会让条数少于操作数
  const rows = await db.settingHistory.where('projectId').equals(projectId).reverse().limit(limit * 2).toArray()
  const out: ChangeLogRow[] = []
  for (const r of rows) {
    const before = parseRow(r.before)
    const after = parseRow(r.after)
    const { tab, key } = titleKeyOfTable(r.table)
    out.push({
      id: r.id!,
      at: r.at,
      table: r.table,
      rowId: r.rowId,
      tab,
      name: String(after[key] ?? before[key] ?? '').trim() || '（未命名）',
      action: r.action,
      actor: r.actor,
      fields: changedFields(before, after),
    })
    if (out.length >= limit) break
  }
  return out
}
