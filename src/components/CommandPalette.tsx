import { useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useFocusTrap } from '../lib/useFocusTrap'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { projectsByRecent } from '../db/queries'
import type { ChapterRow, VolumeRow } from '../db/types'
import { countWords } from '../lib/rules'
import { volumeSortKey } from '../lib/volumes'
import { GROUP_EXTRAS, HIDDEN_EXTRAS, SHORTCUTS, STAGES } from '../lib/stages'
import { useApp } from '../store/app'

type Kind = 'page' | 'chapter' | 'volume' | 'text' | 'setting' | 'project'

type Item = {
  key: string
  kind: Kind
  label: string
  hint?: string
  pick: () => void
}

const GROUP: Record<Kind, string> = {
  page: '页面',
  chapter: '章节',
  volume: '卷',
  text: '正文命中',
  setting: '设定',
  project: '项目',
}

/** 设定条目最多给这么多条：这是跳转面板，不是设定库的第二个列表 */
const SETTING_CAP = 18

/** 章节多的书写到两千章时，面板不能一次渲染两千行 */
const CHAPTER_CAP = 30
/** 正文命中只给最靠前的几条：这里要的是「带我回现场」，不是搜索报告 */
const TEXT_CAP = 8
/** 单字搜正文噪音太大（「我」「的」满篇都是），两个字符起才扫 */
const TEXT_MIN = 2

/** 取命中词前后各 16 个字，抹平换行，两头补省略号 */
function snippet(content: string, at: number, len: number): string {
  const start = Math.max(0, at - 16)
  const end = Math.min(content.length, at + len + 16)
  const body = content.slice(start, end).replace(/\s+/g, ' ').trim()
  return `${start > 0 ? '…' : ''}${body}${end < content.length ? '…' : ''}`
}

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
  // 正文扫描可能几十毫秒：输入框跟手，列表慢半拍，别让人打字卡住
  const dq = useDeferredValue(q)
  const [sel, setSel] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  /** 选中一项跳走时不要再把焦点抢回来，否则新页面的聚焦会被打断 */
  const jumped = useRef(false)
  // 输入框在下面自己 focus；这里只保证 Tab 不跑到弹层外面
  useFocusTrap(true, panelRef, { autofocus: false })

  const projects = useLiveQuery(() => projectsByRecent(), [])
  const chapters = useLiveQuery(
    () =>
      currentProjectId
        ? db.chapters.where('projectId').equals(currentProjectId).toArray()
        : Promise.resolve([] as ChapterRow[]),
    [currentProjectId],
  )

  const volumes = useLiveQuery(
    () =>
      currentProjectId
        ? db.volumes.where('projectId').equals(currentProjectId).toArray()
        : Promise.resolve([] as VolumeRow[]),
    [currentProjectId],
  )

  /** 设定条目：Ctrl+K 里直接找到某条名词 / 势力 / 金手指，回车跳到设定页并选中它 */
  const settingRows = useLiveQuery(
    async () => {
      if (currentProjectId == null) return []
      const [terms, factions, gfs] = await Promise.all([
        db.terms.where('projectId').equals(currentProjectId).toArray(),
        db.factions.where('projectId').equals(currentProjectId).toArray(),
        db.goldenFingers.where('projectId').equals(currentProjectId).toArray(),
      ])
      const vol = (v: unknown) => (v == null ? '未标卷' : `第 ${v} 卷`)
      return [
        ...terms.map((t) => ({
          id: t.id,
          tab: '名词表',
          name: t.name,
          type: t.type || '名词',
          extra: vol(t.revealVolume),
          hay: `${t.name} ${(t.aliases ?? []).join(' ')} ${t.definition ?? ''}`,
        })),
        ...factions.map((f) => ({
          id: f.id,
          tab: '势力',
          name: f.name,
          type: f.type || '势力',
          extra: vol(f.revealVolume),
          hay: `${f.name} ${f.ideology ?? ''} ${f.stance ?? ''}`,
        })),
        ...gfs.map((g) => ({
          id: g.id,
          tab: '金手指',
          name: g.name,
          type: '金手指',
          extra: vol(g.revealVolume),
          hay: `${g.name} ${g.ability ?? ''} ${g.boundary ?? ''}`,
        })),
      ]
    },
    [currentProjectId],
  )

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    inputRef.current?.focus()
    return () => {
      if (jumped.current) return
      // Ctrl K 打开时焦点在 body，那就还给顶栏那颗按钮，别让焦点掉到页面上
      const back =
        opener && opener !== document.body && document.contains(opener)
          ? opener
          : document.querySelector<HTMLElement>('header button[title^="跳转页面"]')
      back?.focus?.()
    }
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
    const kw = dq.trim().toLowerCase()
    const hit = (...s: (string | undefined)[]) =>
      !kw || s.some((x) => (x ?? '').toLowerCase().includes(kw))

    const out: Item[] = []

    // 章节排在最前面：写的时候十次里有九次是要跳到某一章，不是去某个功能页
    const sorted = [...(chapters ?? [])].sort((a, b) => a.index - b.index)
    const titleHit = new Set<number>()
    let shown = 0
    for (const c of sorted) {
      if (!hit(c.title, `第${c.index}章`, `第 ${c.index} 章`)) continue
      if (shown >= CHAPTER_CAP) break
      shown++
      if (c.id != null) titleHit.add(c.id)
      out.push({
        key: `c:${c.id}`,
        kind: 'chapter',
        label: `第 ${c.index} 章 · ${c.title || '未命名'}`,
        hint: `${countWords(c.content).toLocaleString()} 字`,
        pick: () => go(`/manuscript?index=${c.index}`),
      })
    }

    // 卷：按卷号 / 卷名 / 卷目标搜，回车跳到大纲页对应卷卡片
    for (const v of [...(volumes ?? [])].sort((a, b) => volumeSortKey(a) - volumeSortKey(b))) {
      if (!hit(`第${v.index}卷`, `第 ${v.index} 卷`, v.title, v.goal, v.conflict)) continue
      out.push({
        key: `v:${v.id}`,
        kind: 'volume',
        label: `第 ${v.index} 卷${v.title ? ` · ${v.title}` : ''}`,
        hint: v.goal || v.conflict || '卷纲待补',
        pick: () => go(`/outline#vol-${v.id}`),
      })
    }

    // 正文命中：只在当前这本书里找，且跳过标题已经命中的章，同一章不占两行
    if (kw.length >= TEXT_MIN) {
      let n = 0
      for (const c of sorted) {
        if (n >= TEXT_CAP) break
        if (c.id != null && titleHit.has(c.id)) continue
        const content = c.content ?? ''
        if (!content) continue
        let at = content.indexOf(kw)
        if (at < 0 && /[a-z]/.test(kw)) at = content.toLowerCase().indexOf(kw)
        if (at < 0) continue
        n++
        out.push({
          key: `t:${c.id}`,
          kind: 'text',
          label: snippet(content, at, kw.length),
          hint: `第 ${c.index} 章`,
          pick: () => go(`/manuscript?index=${c.index}`),
        })
      }
    }

    // 设定：书名记得住、条目名字记不住的时候，直接输一个字就能落到那一条
    let settingShown = 0
    for (const s of settingRows ?? []) {
      if (settingShown >= SETTING_CAP) break
      if (kw && !s.hay.toLowerCase().includes(kw)) continue
      settingShown++
      out.push({
        key: `s:${s.tab}:${s.id}`,
        kind: 'setting',
        label: `${s.tab} · ${s.name || '未命名'}`,
        hint: `${s.type} · ${s.extra}`,
        pick: () => go(`/setting?tab=${encodeURIComponent(s.tab)}&q=${encodeURIComponent(s.name || '')}&id=${s.id}`),
      })
    }

    const extras = Object.entries(GROUP_EXTRAS)
      .filter(([to]) => !HIDDEN_EXTRAS.includes(to))
      .map(([to, v]) => ({ to, ...v }))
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
  }, [dq, chapters, volumes, settingRows, projects, currentProjectId, setCurrentProject]) // eslint-disable-line react-hooks/exhaustive-deps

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
      if (it) {
        jumped.current = true
        it.pick()
      }
    } else if (e.key === 'Escape') {
      onClose()
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="跳转面板"
      className="fixed inset-0 z-[60] flex items-start justify-center bg-ink/25 px-3 pt-[10vh] backdrop-blur-sm sm:px-4 sm:pt-[12vh]"
      onMouseDown={onClose}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="w-full max-w-[520px] overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl outline-none"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-line px-4">
          <span aria-hidden className="shrink-0 text-h3 text-ink-soft/85">
            ⌕
          </span>
          <input
            ref={inputRef}
            aria-label="搜索页面、章节、正文、项目"
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setSel(0)
            }}
            onKeyDown={onKeyDown}
            placeholder="去哪儿？页面、章节、正文、项目"
            className="min-w-0 flex-1 bg-transparent py-3 text-sm text-ink outline-none placeholder:text-ink-soft/85"
            spellCheck={false}
          />
          <kbd className="shrink-0 rounded-md border border-line px-1.5 py-0.5 text-small leading-none text-ink-soft/85">
            Esc
          </kbd>
        </div>

        <div ref={listRef} className="thin-scroll max-h-[52vh] overflow-y-auto py-1">
          {!items.length && (
            <div className="px-4 py-8 text-center text-small text-ink-soft/85">
              {q.trim() ? `没有和「${q.trim()}」对得上的` : '这里还什么都没有'}
            </div>
          )}

          {items.map((it, i) => (
            <div key={it.key}>
              {(i === 0 || items[i - 1].kind !== it.kind) && (
                <div className="px-4 pb-1 pt-2 text-small font-medium tracking-[0.1em] text-ink-soft/85">
                  {GROUP[it.kind]}
                </div>
              )}
              <button
                type="button"
                data-idx={i}
                onMouseEnter={() => setSel(i)}
                onClick={() => {
                  jumped.current = true
                  it.pick()
                }}
                className={`flex w-full items-center gap-3 px-4 py-2 text-left text-h3 transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
                  i === sel ? 'bg-brand/10 text-ink' : 'text-ink-soft hover-solid'
                }`}
              >
                <span className="min-w-0 flex-1 truncate">{it.label}</span>
                {it.hint && <span className="shrink-0 text-small text-ink-soft">{it.hint}</span>}
              </button>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-3 border-t border-line px-4 py-2 text-small text-ink-soft/85">
          <span>↑ ↓ 选</span>
          <span>↵ 打开</span>
          <span className="ml-auto">Ctrl K 随时唤起</span>
        </div>
      </div>
    </div>
  )
}
