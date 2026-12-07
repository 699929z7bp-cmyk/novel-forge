import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { projectsByRecent } from '../db/queries'
import type { ChapterRow } from '../db/types'
import { countWords } from '../lib/rules'
import { GROUP_EXTRAS, SHORTCUTS, STAGES } from '../lib/stages'
import { useApp } from '../store/app'

type Kind = 'page' | 'chapter' | 'project'

type Item = {
  key: string
  kind: Kind
  label: string
  hint?: string
  pick: () => void
}

const GROUP: Record<Kind, string> = { page: '页面', chapter: '章节', project: '项目' }

/** 章节多的书写到两千章时，面板不能一次渲染两千行 */
const CHAPTER_CAP = 30

/**
 * Ctrl/⌘ + K 全局跳转。
 * 只有一个输入框和一张列表：输什么就按「页面 / 本章章节 / 项目」三组筛，
 * 上下键选、回车走。不做模糊评分也不做拼音首字母 —— 书里的章名是中文，
 * 拼音首字母匹配听着聪明，实际记不住谁打过什么，反而更难找。
 */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const currentProjectId = useApp((s) => s.currentProjectId)
  const setCurrentProject = useApp((s) => s.setCurrentProject)
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const projects = useLiveQuery(() => projectsByRecent(), [])
  const chapters = useLiveQuery(
    () =>
      currentProjectId
        ? db.chapters.where('projectId').equals(currentProjectId).toArray()
        : Promise.resolve([] as ChapterRow[]),
    [currentProjectId],
  )

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  /** 焦点万一不在输入框里（点过列表、切过窗口），Esc 也得能关 */
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const go = (to: string) => {
    navigate(to)
    onClose()
  }

  const items = useMemo<Item[]>(() => {
    const kw = q.trim().toLowerCase()
    const hit = (...s: (string | undefined)[]) =>
      !kw || s.some((x) => (x ?? '').toLowerCase().includes(kw))

    const out: Item[] = []

    // 章节排在最前面：写的时候十次里有九次是要跳到某一章，不是去某个功能页
    const sorted = [...(chapters ?? [])].sort((a, b) => a.index - b.index)
    let shown = 0
    for (const c of sorted) {
      if (!hit(c.title, `第${c.index}章`, `第 ${c.index} 章`)) continue
      if (shown >= CHAPTER_CAP) break
      shown++
      out.push({
        key: `c:${c.id}`,
        kind: 'chapter',
        label: `第 ${c.index} 章 · ${c.title || '未命名'}`,
        hint: `${countWords(c.content).toLocaleString()} 字`,
        pick: () => go(`/manuscript?index=${c.index}`),
      })
    }

    const extras = Object.entries(GROUP_EXTRAS).map(([to, v]) => ({ to, ...v }))
    for (const s of [...SHORTCUTS, ...STAGES, ...extras]) {
      if (!hit(s.label, s.n)) continue
      out.push({
        key: `p:${s.to}`,
        kind: 'page',
        label: `${s.n} ${s.label}`,
        hint: s.to,
        pick: () => go(s.to),
      })
    }

    for (const p of projects ?? []) {
      if (!hit(p.title)) continue
      out.push({
        key: `j:${p.id}`,
        kind: 'project',
        label: p.title,
        hint: p.id === currentProjectId ? '当前' : `${p.targetWords.toLocaleString()} 字`,
        pick: () => {
          setCurrentProject(p.id!)
          go('/overview')
        },
      })
    }

    return out
  }, [q, chapters, projects, currentProjectId, setCurrentProject]) // eslint-disable-line react-hooks/exhaustive-deps

  // 列表变短（或换关键词）时别停在越界的下标上
  useEffect(() => {
    setSel((s) => Math.min(s, Math.max(0, items.length - 1)))
  }, [items.length])

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${sel}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [sel])

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSel((s) => Math.min(items.length - 1, s + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSel((s) => Math.max(0, s - 1))
    } else if (e.key === 'Enter') {
      // 中文输入法还在拼字时回车是「上屏」，不是「打开」
      if (e.nativeEvent.isComposing) return
      const it = items[sel]
      if (it) it.pick()
    } else if (e.key === 'Escape') {
      onClose()
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center bg-ink/25 px-3 pt-[10vh] backdrop-blur-sm sm:px-4 sm:pt-[12vh]"
      onMouseDown={onClose}
    >
      <div
        className="w-full max-w-[520px] overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-line px-4">
          <span aria-hidden className="shrink-0 text-[13px] text-ink-soft/85">
            ⌕
          </span>
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setSel(0)
            }}
            onKeyDown={onKeyDown}
            placeholder="去哪儿？页面、章节、项目"
            className="min-w-0 flex-1 bg-transparent py-3 text-sm text-ink outline-none placeholder:text-ink-soft/85"
            spellCheck={false}
          />
          <kbd className="shrink-0 rounded-md border border-line px-1.5 py-0.5 text-[10px] leading-none text-ink-soft/85">
            Esc
          </kbd>
        </div>

        <div ref={listRef} className="thin-scroll max-h-[52vh] overflow-y-auto py-1">
          {!items.length && (
            <div className="px-4 py-8 text-center text-[11px] text-ink-soft/85">
              {q.trim() ? `没有和「${q.trim()}」对得上的` : '这里还什么都没有'}
            </div>
          )}

          {items.map((it, i) => (
            <div key={it.key}>
              {(i === 0 || items[i - 1].kind !== it.kind) && (
                <div className="px-4 pb-1 pt-2 text-[10px] font-medium tracking-[0.1em] text-ink-soft/85">
                  {GROUP[it.kind]}
                </div>
              )}
              <button
                type="button"
                data-idx={i}
                onMouseEnter={() => setSel(i)}
                onClick={() => it.pick()}
                className={`flex w-full items-center gap-3 px-4 py-2 text-left text-[13px] transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
                  i === sel ? 'bg-brand/10 text-ink' : 'text-ink-soft hover-solid'
                }`}
              >
                <span className="min-w-0 flex-1 truncate">{it.label}</span>
                {it.hint && <span className="shrink-0 text-[10px] text-ink-soft/85">{it.hint}</span>}
              </button>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-3 border-t border-line px-4 py-2 text-[10px] text-ink-soft/85">
          <span>↑ ↓ 选</span>
          <span>↵ 打开</span>
          <span className="ml-auto">Ctrl K 随时唤起</span>
        </div>
      </div>
    </div>
  )
}
