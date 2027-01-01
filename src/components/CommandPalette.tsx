import { useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useFocusTrap } from '../lib/useFocusTrap'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { projectsByRecent } from '../db/queries'
import type { ChapterRow, VolumeRow } from '../db/types'
import { countWords } from '../lib/rules'
import { volumeSortKey } from '../lib/volumes'
import { GROUP_EXTRAS, HIDDEN_EXTRAS, SHORTCUTS, STAGES } from '../lib/stages'
import { pageVisible, settingTabsFor } from '../lib/genreProfile'
import { useGenreProfile } from '../lib/useGenreProfile'
import { useApp } from '../store/app'

type Kind =
  | 'recent'
  | 'chapter'
  | 'volume'
  | 'text'
  | 'setting'
  | 'character'
  | 'foreshadow'
  | 'material'
  | 'contract'
  | 'page'
  | 'project'

type Item = {
  key: string
  kind: Kind
  label: string
  hint?: string
  pick: () => void
}

/** 分组标题：一个字的徽标 + 中文名，扫读时靠左边那一列区分「这是章节还是人物」 */
const GROUP: Record<Kind, { name: string; badge: string }> = {
  recent: { name: '最近改过的章节', badge: '章' },
  chapter: { name: '章节', badge: '章' },
  volume: { name: '卷', badge: '卷' },
  text: { name: '正文命中', badge: '文' },
  setting: { name: '设定', badge: '设' },
  character: { name: '人物', badge: '人' },
  foreshadow: { name: '伏笔', badge: '伏' },
  material: { name: '素材', badge: '材' },
  contract: { name: '合同', badge: '约' },
  page: { name: '页面', badge: '页' },
  project: { name: '项目', badge: '书' },
}

/** 各类实体在面板里的上限：这是跳转面板，不是第二套列表页 */
const CAP = {
  chapter: 30,
  volume: 12,
  text: 8,
  setting: 18,
  character: 12,
  foreshadow: 12,
  material: 12,
  contract: 6,
  page: 24,
  project: 12,
  recent: 5,
}

/** 正文扫描两个字符起：单字（我 / 的）满篇都是，扫出来全是噪音 */
const TEXT_MIN = 2

/** 空查询时先给最近改过的五章：打开面板十次有九次是要回到刚才写到的地方 */
function recentChapters(rows: ChapterRow[]): ChapterRow[] {
  return [...rows].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)).slice(0, CAP.recent)
}

/** 章标题自己写了「第 3 章 · …」时别再拼一遍，否则一行里出现两个章号 */
function chapterLabel(c: ChapterRow): string {
  const t = (c.title ?? '').trim()
  if (!t) return `第 ${c.index} 章 · 未命名`
  return /^第\s*[0-9０-９一二三四五六七八九十百千]+\s*章/.test(t) ? t : `第 ${c.index} 章 · ${t}`
}

/** 取命中词前后各 16 个字，抹平换行，两头补省略号 */
function snippet(content: string, at: number, len: number): string {
  const start = Math.max(0, at - 16)
  const end = Math.min(content.length, at + len + 16)
  const body = content.slice(start, end).replace(/\s+/g, ' ').trim()
  return `${start > 0 ? '…' : ''}${body}${end < content.length ? '…' : ''}`
}

/** 把命中的那几个字圈出来：长列表里一眼看见「为什么这行被列出来」 */
function highlight(text: string, kw: string): ReactNode {
  if (!kw) return text
  const at = text.toLowerCase().indexOf(kw)
  if (at < 0) return text
  return (
    <>
      {text.slice(0, at)}
      {/* 用下划线而不是底色：选中行本身已经有一层 brand 底，再叠一层同色块就看不出来了 */}
      <mark className="bg-transparent font-medium text-ink underline decoration-brand/50 decoration-[2px] underline-offset-[3px]">
        {text.slice(at, at + kw.length)}
      </mark>
      {text.slice(at + kw.length)}
    </>
  )
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[4px] border border-line/90 bg-surface px-1 text-micro leading-none text-ink-soft/90">
      {children}
    </kbd>
  )
}

/**
 * Ctrl/⌘ + K 全局跳转。
 *
 * 排版上只做一件事：左边一列单字徽标（章 / 卷 / 文 / 设 / 人 / 伏 / 材 / 约 / 页 / 书），
 * 右边是内容，最右是一句克制的附注。不画图标、不加边框，靠字距和留白分层次。
 *
 * 不做模糊评分，也不做拼音首字母：书里的章名是中文，拼音首字母匹配听着聪明，
 * 实际记不住谁打过什么，反而更难找。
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

  const kw = dq.trim().toLowerCase()
  const empty = kw === ''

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

  /** 人物 / 伏笔 / 素材 / 合同：这四类以前只能进页面里再找 */
  const entities = useLiveQuery(
    async () => {
      if (currentProjectId == null) return null
      const pid = currentProjectId
      const [chars, fores, mats, cons] = await Promise.all([
        db.characters.where('projectId').equals(pid).toArray(),
        db.foreshadows.where('projectId').equals(pid).toArray(),
        db.materials.where('projectId').equals(pid).toArray(),
        db.contracts.where('projectId').equals(pid).toArray(),
      ])
      return { chars, fores, mats, cons }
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

  // 面板里也不许出现跟本书题材无关的页面：跳过去是一屏「不适用」，比找不到更糟
  const profile = useGenreProfile()
  const liveTabs = settingTabsFor(profile)

  const items = useMemo<Item[]>(() => {
    const hit = (...s: (string | undefined)[]) =>
      !kw || s.some((x) => (x ?? '').toLowerCase().includes(kw))

    const out: Item[] = []
    const sorted = [...(chapters ?? [])].sort((a, b) => a.index - b.index)

    if (empty) {
      // 空查询：先「最近改过的五章」，再页面，最后项目 —— 不铺一整张章节目录
      for (const c of recentChapters(chapters ?? [])) {
        out.push({
          key: `r:${c.id}`,
          kind: 'recent',
          label: chapterLabel(c),
          hint: `${countWords(c.content).toLocaleString()} 字`,
          pick: () => go(`/manuscript?index=${c.index}`),
        })
      }

      const extras0 = Object.entries(GROUP_EXTRAS)
        .filter(([to]) => !HIDDEN_EXTRAS.includes(to))
        .map(([to, v]) => ({ to, ...v }))
      for (const s of [...SHORTCUTS, ...STAGES, ...extras0].filter((s) => pageVisible(profile, s.to)).slice(0, CAP.page)) {
        out.push({ key: `p:${s.to}`, kind: 'page', label: s.label, hint: s.to, pick: () => go(s.to) })
      }

      for (const p of (projects ?? []).slice(0, CAP.project)) {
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
    }

    // 章节排在最前面：写的时候十次里有九次是要跳到某一章，不是去某个功能页
    const titleHit = new Set<number>()
    let shown = 0
    for (const c of sorted) {
      if (!hit(c.title, `第${c.index}章`, `第 ${c.index} 章`)) continue
      if (shown >= CAP.chapter) break
      shown++
      if (c.id != null) titleHit.add(c.id)
      out.push({
        key: `c:${c.id}`,
        kind: 'chapter',
        label: chapterLabel(c),
        hint: `${countWords(c.content).toLocaleString()} 字`,
        pick: () => go(`/manuscript?index=${c.index}`),
      })
    }

    // 卷：按卷号 / 卷名 / 卷目标搜，回车跳到大纲页对应卷卡片
    let volShown = 0
    for (const v of [...(volumes ?? [])].sort((a, b) => volumeSortKey(a) - volumeSortKey(b))) {
      if (volShown >= CAP.volume) break
      if (!hit(`第${v.index}卷`, `第 ${v.index} 卷`, v.title, v.goal, v.conflict)) continue
      volShown++
      out.push({
        key: `v:${v.id}`,
        kind: 'volume',
        label: `第 ${v.index} 卷${v.title ? ` · ${v.title}` : ''}`,
        hint: v.goal || v.conflict || '卷纲待补',
        pick: () => go(`/outline#vol-${v.id}`),
      })
    }

    // 设定：书名记得住、条目名字记不住的时候，直接输一个字就能落到那一条
    let settingShown = 0
        // 言情不写金手指、都市日常不写势力：这些栏目的条目搜得到就是坑（跳过去也只是落回第一栏）
    for (const s of (settingRows ?? []).filter((r) => liveTabs.some((t) => t.id === r.tab))) {
      if (settingShown >= CAP.setting) break
      if (!s.hay.toLowerCase().includes(kw)) continue
      settingShown++
      out.push({
        key: `s:${s.tab}:${s.id}`,
        kind: 'setting',
        label: `${s.tab} · ${s.name || '未命名'}`,
        hint: `${s.type} · ${s.extra}`,
        pick: () => go(`/setting?tab=${encodeURIComponent(s.tab)}&q=${encodeURIComponent(s.name || '')}&id=${s.id}`),
      })
    }

    // 人物：回车直接打开这个人的档案弹窗，不用在人群里再点一次
    let charShown = 0
    for (const c of entities?.chars ?? []) {
      if (charShown >= CAP.character) break
      if (!hit(c.name, ...(c.aliases ?? []), c.role, c.tier, c.faction)) continue
      charShown++
      out.push({
        key: `h:${c.id}`,
        kind: 'character',
        label: c.name || '未命名',
        hint: [c.tier || c.role, c.faction].filter(Boolean).join(' · ') || '档案待补',
        pick: () => go(`/characters?id=${c.id}`),
      })
    }

    // 伏笔：埋在第几章、收了没，都写在右注里
    let foreShown = 0
    for (const f of entities?.fores ?? []) {
      if (foreShown >= CAP.foreshadow) break
      if (!hit(f.content, f.note)) continue
      foreShown++
      const state = f.resolved
        ? `已回收${f.resolvedChapter ? ` · 第 ${f.resolvedChapter} 章` : ''}`
        : f.planChapter
          ? `计划第 ${f.planChapter} 章回收`
          : '未安排回收'
      out.push({
        key: `f:${f.id}`,
        kind: 'foreshadow',
        label: (f.content || '未填内容').slice(0, 40),
        hint: `${f.plantChapter ? `埋 ${f.plantChapter} 章 · ` : ''}${state}`,
        pick: () => go(`/foreshadows?q=${encodeURIComponent((f.content || '').slice(0, 12))}`),
      })
    }

    // 素材：标题 + 正文 + 标签一起搜
    let matShown = 0
    for (const m of entities?.mats ?? []) {
      if (matShown >= CAP.material) break
      if (!hit(m.title, m.content, ...(m.tags ?? []))) continue
      matShown++
      out.push({
        key: `m:${m.id}`,
        kind: 'material',
        label: m.title || '未命名素材',
        hint: [m.kind, m.tags?.[0]].filter(Boolean).join(' · '),
        pick: () => go(`/materials?q=${encodeURIComponent(m.title || '')}`),
      })
    }

    // 合同：一本书通常就一两条，平台名 + 到期日够认了
    let conShown = 0
    for (const c of entities?.cons ?? []) {
      if (conShown >= CAP.contract) break
      if (!hit(c.platform, c.mode, c.note)) continue
      conShown++
      out.push({
        key: `k:${c.id}`,
        kind: 'contract',
        label: c.platform || '未填平台',
        hint: c.copyrightUntil ? `${c.mode} · 到期 ${c.copyrightUntil}` : c.mode,
        pick: () => go('/contracts'),
      })
    }

    // 正文命中：只在当前这本书里找，且跳过标题已经命中的章，同一章不占两行
    if (kw.length >= TEXT_MIN) {
      let n = 0
      for (const c of sorted) {
        if (n >= CAP.text) break
        if (c.id != null && titleHit.has(c.id)) continue
        const content = c.content ?? ''
        if (!content) continue
        let at = content.toLowerCase().indexOf(kw)
        if (at < 0) at = content.indexOf(kw)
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

    const extras = Object.entries(GROUP_EXTRAS)
      .filter(([to]) => !HIDDEN_EXTRAS.includes(to))
      .map(([to, v]) => ({ to, ...v }))
    let pageShown = 0
    for (const s of [...SHORTCUTS, ...STAGES, ...extras].filter((s) => pageVisible(profile, s.to))) {
      if (pageShown >= CAP.page) break
      if (!hit(s.label, s.n)) continue
      pageShown++
      out.push({
        key: `p:${s.to}`,
        kind: 'page',
        label: s.label,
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
  }, [kw, empty, chapters, volumes, settingRows, entities, projects, currentProjectId, setCurrentProject, profile]) // eslint-disable-line react-hooks/exhaustive-deps

  // 列表变短（或换关键词）时别停在越界的下标上
  useEffect(() => {
    setSel((s) => Math.min(s, Math.max(0, items.length - 1)))
  }, [items.length])

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${sel}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [sel])

  /** 分组计数：每组标题右边挂一个数字，免得「只有两条」的分组看着像加载失败 */
  const groupCount = useMemo(() => {
    const m = new Map<Kind, number>()
    for (const it of items) m.set(it.kind, (m.get(it.kind) ?? 0) + 1)
    return m
  }, [items])

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSel((s) => Math.min(items.length - 1, s + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSel((s) => Math.max(0, s - 1))
    } else if (e.key === 'Home') {
      e.preventDefault()
      setSel(0)
    } else if (e.key === 'End') {
      e.preventDefault()
      setSel(Math.max(0, items.length - 1))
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
      className="fixed inset-0 z-[60] flex items-start justify-center bg-ink/25 px-4 pt-[74px] backdrop-blur-sm"
      onMouseDown={onClose}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="w-full max-w-[560px] overflow-hidden rounded-[14px] border border-line bg-surface shadow-[0_28px_70px_-28px_rgba(20,20,24,0.45)] outline-none"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-line/60 px-4">
          <svg aria-hidden viewBox="0 0 16 16" className="h-4 w-4 shrink-0 text-ink-soft/70" fill="none" stroke="currentColor" strokeWidth="1.6">
            <circle cx="7" cy="7" r="4.2" />
            <path d="M10.3 10.3 13.6 13.6" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            className="palette-input min-w-0 flex-1 bg-transparent py-3.5 text-body text-ink placeholder:text-ink-soft/70"
            aria-label="搜索页面、章节、正文、项目"
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setSel(0)
            }}
            onKeyDown={onKeyDown}
            placeholder="去哪儿？页面、章节、正文、项目"
            spellCheck={false}
          />
          {q ? (
            <button
              type="button"
              aria-label="清空"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setQ('')
                setSel(0)
                inputRef.current?.focus()
              }}
              className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-ink-soft/70 transition-colors hover:bg-ink/[0.05] hover:text-ink"
            >
              ×
            </button>
          ) : (
            <span className="shrink-0 rounded-[5px] border border-line/80 px-1.5 py-0.5 text-micro leading-none text-ink-soft/80">
              Ctrl K
            </span>
          )}
        </div>

        <div ref={listRef} className="thin-scroll max-h-[356px] overflow-y-auto px-1.5 pb-1">
          {!items.length && (
            <div className="px-5 py-9 text-center">
              <div className="text-body text-ink">
                {q.trim() ? `没有和「${q.trim()}」对得上的` : '这本书还没开始写'}
              </div>
              <div className="mt-1.5 text-small leading-relaxed text-ink-soft/80">
                {q.trim() ? '试试章名、人物名，或者「素材」「运营」这样的页面名' : '先去写第一章，回来这里就会列出最近改过的几章'}
              </div>
            </div>
          )}

          {items.map((it, i) => (
            <div key={it.key}>
              {(i === 0 || items[i - 1].kind !== it.kind) && (
                <div className="flex items-baseline gap-2 px-2.5 pb-1 pt-3 text-micro font-medium tracking-[0.12em] text-ink-soft/70">
                  <span>{GROUP[it.kind].name}</span>
                  <span className="tracking-normal text-ink-soft/45">{groupCount.get(it.kind)}</span>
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
                className={`flex h-9 w-full items-center gap-2.5 rounded-md pl-2 pr-3 text-left text-body transition-colors ${
                  i === sel ? 'bg-brand/10 text-ink' : 'text-ink/90 hover:bg-ink/[0.035]'
                }`}
              >
                <span
                  aria-hidden
                  className={`grid h-5 w-5 shrink-0 place-items-center rounded-[5px] text-micro leading-none ${
                    i === sel ? 'bg-brand text-white' : 'bg-ink/[0.055] text-ink-soft'
                  }`}
                >
                  {GROUP[it.kind].badge}
                </span>
                <span className="min-w-0 flex-1 truncate">{highlight(it.label, kw)}</span>
                {it.hint && <span className="shrink-0 text-small text-ink-soft/75">{it.hint}</span>}
              </button>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2 border-t border-line/60 px-3.5 py-2 text-small text-ink-soft/75">
          <span className="tabular-nums">{items.length} 条</span>
          <span className="ml-auto flex items-center gap-1.5">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd>
            <span>选</span>
            <Kbd>↵</Kbd>
            <span>打开</span>
            <Kbd>esc</Kbd>
            <span>关</span>
          </span>
        </div>
      </div>
    </div>
  )
}
