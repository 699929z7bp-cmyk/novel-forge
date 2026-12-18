import { create } from 'zustand'

/**
 * 两件事共用一个小仓库，别在别处再开一份：
 *
 * 1. 全局「最近一次落盘」——正文页写库后报一次，顶栏显示「已存 12:03 / 没存上」。
 *    这是全书级的最后一次动作，不区分哪一章。
 * 2. 设定页的逐条状态——几十张卡片各自报自己的，页头汇总「全部已保存」。
 *    键用「表名:id」，卡片卸载时清掉自己那一条。
 *
 * 都只反映本机写库，不代表云端同步——顶栏那枚「已上云」是另一回事，
 * 这两个概念以前被混在一起，用户看到「待重试」会以为字没存。
 */
export type SavePhase = 'idle' | 'saving' | 'saved' | 'failed'

/** 单条记录的相位：失败的词用 error，跟 toast 的 tone 对齐 */
export type RowPhase = 'saving' | 'saved' | 'error'

export interface SaveEntry {
  phase: RowPhase
  at: number
}

interface SaveStore {
  /** 全局：正文最近一次落盘 */
  phase: SavePhase
  at: number
  /** 失败时给顶栏的一句原因（可选） */
  msg?: string
  /** 设定页：逐条状态 */
  map: Record<string, SaveEntry>
  /** 正文页：每章各自的最后一次落盘。键是章 id，切章后互不覆盖 */
  chapters: Record<number, SaveEntry>
  mark: (phase: SavePhase, at?: number, msg?: string) => void
  reset: () => void
  markRow: (id: string, phase: RowPhase) => void
  clearRow: (id: string) => void
  markChapter: (id: number, phase: RowPhase, at?: number) => void
  clearChapter: (id: number) => void
}

export const useSaveStatus = create<SaveStore>((set) => ({
  phase: 'idle',
  at: 0,
  map: {},
  chapters: {},
  markChapter: (id, phase, at) =>
    set((s) => {
      const prev = s.chapters[id]
      // saving/error 保留上一次的 saved 时刻，免得「保存中」把已存时间抹成 0；
      // 只有真正 saved 才推进时间戳（用落库返回的 at，不用 Date.now）。
      const nextAt = phase === 'saved' ? (at ?? Date.now()) : (prev?.at ?? 0)
      return { chapters: { ...s.chapters, [id]: { phase, at: nextAt } } }
    }),
  clearChapter: (id) =>
    set((s) => {
      if (!(id in s.chapters)) return s
      const next = { ...s.chapters }
      delete next[id]
      return { chapters: next }
    }),
  mark: (phase, at, msg) =>
    set((s) => ({
      phase,
      at: at ?? (phase === 'saved' ? Date.now() : s.at),
      msg: phase === 'failed' ? msg : undefined,
    })),
  reset: () => set({ phase: 'idle', at: 0, msg: undefined }),
  markRow: (id, phase) => set((s) => ({ map: { ...s.map, [id]: { phase, at: Date.now() } } })),
  clearRow: (id) =>
    set((s) => {
      if (!(id in s.map)) return s
      const next = { ...s.map }
      delete next[id]
      return { map: next }
    }),
}))

export const saveKey = (table: string, id: number | undefined): string => `${table}:${id ?? 'new'}`

export function markSaving(table: string, id: number | undefined): void {
  useSaveStatus.getState().markRow(saveKey(table, id), 'saving')
}

export function markSaved(table: string, id: number | undefined): void {
  useSaveStatus.getState().markRow(saveKey(table, id), 'saved')
}

export function markSaveError(table: string, id: number | undefined): void {
  useSaveStatus.getState().markRow(saveKey(table, id), 'error')
}

export function clearSaveState(table: string, id: number | undefined): void {
  useSaveStatus.getState().clearRow(saveKey(table, id))
}

/** 正文页按章标记 / 读取：键是章 id，与设定页字符串键的 map 分开 */
export function markChapterSaved(id: number, at?: number): void {
  useSaveStatus.getState().markChapter(id, 'saved', at)
}
export function markChapterSaving(id: number): void {
  useSaveStatus.getState().markChapter(id, 'saving')
}
export function markChapterError(id: number): void {
  useSaveStatus.getState().markChapter(id, 'error')
}
export function clearChapter(id: number): void {
  useSaveStatus.getState().clearChapter(id)
}

const clock = (at: number): string => {
  const d = new Date(at)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** 卡片右上角那一行：三种状态，说人话，不显示「第几次重试」这种内部细节 */
export function saveLabel(entry: SaveEntry | undefined): { text: string; tone: 'muted' | 'ok' | 'warn' } {
  if (!entry) return { text: '', tone: 'muted' }
  if (entry.phase === 'saving') return { text: '保存中…', tone: 'muted' }
  if (entry.phase === 'error') return { text: '保存失败 · 重试', tone: 'warn' }
  return { text: `已保存 ${clock(entry.at)}`, tone: 'ok' }
}

/** 页头汇总：任何一条失败优先，其次保存中，最后才是「全部已保存」 */
export function summarizeSave(map: Record<string, SaveEntry>): {
  text: string
  tone: 'muted' | 'ok' | 'warn' | 'busy'
  at: number | null
} {
  const entries = Object.values(map)
  if (!entries.length) return { text: '', tone: 'muted', at: null }
  const errs = entries.filter((e) => e.phase === 'error')
  if (errs.length) return { text: `${errs.length} 条保存失败`, tone: 'warn', at: null }
  if (entries.some((e) => e.phase === 'saving')) return { text: '保存中…', tone: 'busy', at: null }
  const last = Math.max(...entries.map((e) => e.at))
  return { text: `全部已保存 ${clock(last)}`, tone: 'ok', at: last }
}
