import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import type { ID, MaterialKind, MaterialRow } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import { Badge, Btn, PageHeader, Section } from '../components/ui'
import { EntityList, type FieldDef } from '../components/EntityList'
import { BuiltinLibrary } from '../components/BuiltinLibrary'
import { ToolKitBoard } from '../components/ToolKitBoard'
import { can, ROLE_HINT } from '../lib/permission'
import { useRole } from '../lib/useRole'
import { noteError } from '../lib/errorLog'
import { toast } from '../lib/toast'
import { useApp } from '../store/app'

const KINDS: MaterialKind[] = ['桥段', '灵感', '资料']

const materialFields: FieldDef[] = [
  { key: 'title', label: '标题', type: 'text', placeholder: '一句话说清这条是什么' },
  { key: 'kind', label: '类型', type: 'select', options: KINDS },
  { key: 'content', label: '内容 / 用法', type: 'textarea', wide: true, placeholder: '细节、怎么用、用在哪段冲突里' },
  { key: 'chapterRef', label: '引用章（可空）', type: 'chapter', placeholder: '第 12 章' },
  { key: 'tags', label: '标签', type: 'tags', wide: true },
]

/**
 * 第41/42项：素材卡片视图。
 * 类型 tab + 标签云 + 已引用/未引用筛选 + 引用章跳正文 + 批量打标签。
 * 长内容不再被列表截断，适合「翻一翻找灵感」。
 */
function MaterialCards({
  projectId,
  readOnly,
  onAddFirst,
  onOpenInList,
}: {
  projectId: ID
  readOnly: boolean
  onAddFirst: () => void
  onOpenInList: (id: ID) => void
}) {
  const rows = useLiveQuery(
    () => db.materials.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const [kind, setKind] = useState<MaterialKind | 'all'>('all')
  const [tag, setTag] = useState('')
  const [used, setUsed] = useState<'all' | 'used' | 'unused'>('all')
  const [selected, setSelected] = useState<Set<ID>>(new Set())
  const [bulkTag, setBulkTag] = useState('')
  /** S-26：卡片视图也能搜，作家的第一动作是搜索，不该为了搜切视图
   *  Ctrl+K 跳过来时带 ?q=：落地就是筛好的结果，不用再输一遍关键词 */
  const [jumpParams] = useSearchParams()
  const [q, setQ] = useState(() => jumpParams.get('q') ?? '')

  const allTags = useMemo(
    () => [...new Set((rows ?? []).flatMap((r) => r.tags ?? []))].sort(),
    [rows],
  )
  const shown = (rows ?? [])
    .filter((r) => (kind === 'all' ? true : r.kind === kind))
    .filter((r) => (tag ? (r.tags ?? []).includes(tag) : true))
    .filter((r) => (used === 'all' ? true : used === 'used' ? r.chapterRef != null : r.chapterRef == null))
    .filter((r) => {
      const k = q.trim().toLowerCase()
      if (!k) return true
      return `${r.title} ${r.content} ${(r.tags ?? []).join(' ')}`.toLowerCase().includes(k)
    })
    .sort((a, b) => a.order - b.order)

  const toggle = (id: ID) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const applyBulkTag = async () => {
    const t = bulkTag.trim()
    if (!t || readOnly || selected.size === 0) return
    try {
      await db.transaction('rw', db.materials, async () => {
        for (const r of rows ?? []) {
          if (r.id == null || !selected.has(r.id)) continue
          const tags = r.tags ?? []
          if (!tags.includes(t)) await db.materials.update(r.id, { tags: [...tags, t], updatedAt: now() })
        }
      })
      toast(`已给 ${selected.size} 条打上「${t}」`, 'ok')
      setSelected(new Set())
      setBulkTag('')
    } catch (err) {
      noteError(err, 'materials-bulk-tag')
      toast('标签没写进本机；再试一次', 'error')
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="搜标题 / 内容 / 标签…"
          aria-label="搜素材"
          className="ctl h-7 w-52 px-2 text-small"
        />
        {(['all', ...KINDS] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kind === k}
            onClick={() => setKind(k)}
            className={`min-h-7 rounded-lg border px-2.5 py-1 text-small transition-colors ${
              kind === k ? 'border-brand/45 bg-brand/8 font-medium text-brand' : 'border-line text-ink-soft hover:text-ink'
            }`}
          >
            {k === 'all' ? '全部类型' : k}
          </button>
        ))}
        <span className="h-3 w-px bg-line" />
        {(['used', 'unused'] as const).map((u) => (
          <button
            key={u}
            type="button"
            aria-pressed={used === u}
            onClick={() => setUsed(used === u ? 'all' : u)}
            title={used === u ? '再点一次取消' : undefined}
            className={`min-h-7 rounded-lg border px-2 py-1 text-small transition-colors ${
              used === u ? 'border-brand/45 bg-brand/8 text-brand' : 'border-line text-ink-soft hover:text-ink'
            }`}
          >
            {u === 'used' ? '已引用' : '未引用'}
          </button>
        ))}
        <span className="ml-auto text-small tabular-nums text-ink-soft">
          {shown.length} / {(rows ?? []).length} 条
        </span>
        {/* 空库时不给这颗胶囊：空态里已经有一个同样的按钮，两个并排反而像没做设计 */}
        {!readOnly && (rows ?? []).length > 0 && (
          <button
            type="button"
            onClick={onAddFirst}
            className="min-h-7 rounded-full border border-dashed border-line px-2.5 py-1 text-small text-ink-soft transition-colors hover:border-brand/45 hover:text-brand"
          >
            + 记一条素材
          </button>
        )}
      </div>

      {allTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-small text-ink-soft/85">标签</span>
          <button
            type="button"
            aria-pressed={!tag}
            onClick={() => setTag('')}
            className={`min-h-7 rounded-full border px-2 py-0.5 text-small ${!tag ? 'border-brand/45 bg-brand/8 text-brand' : 'border-line text-ink-soft hover:text-ink'}`}
          >
            全部
          </button>
          {allTags.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tag === t}
              onClick={() => setTag(tag === t ? '' : t)}
              className={`min-h-7 rounded-full border px-2 py-0.5 text-small ${tag === t ? 'border-brand/45 bg-brand/8 text-brand' : 'border-line text-ink-soft hover:text-ink'}`}
            >
              #{t}
            </button>
          ))}
        </div>
      )}

      {(kind !== 'all' || tag || used !== 'all' || q.trim()) && (
        <div className="flex flex-wrap items-center gap-1.5 text-small text-ink-soft" data-testid="mat-filter-receipt">
          <span>当前：</span>
          {q.trim() && <span className="rounded-full border border-line px-2 py-0.5">搜「{q.trim()}」</span>}
          {kind !== 'all' && <span className="rounded-full border border-line px-2 py-0.5">{kind}</span>}
          {tag && <span className="rounded-full border border-line px-2 py-0.5">#{tag}</span>}
          {used !== 'all' && <span className="rounded-full border border-line px-2 py-0.5">{used === 'used' ? '已引用' : '未引用'}</span>}
          <span className="tabular-nums">命中 {shown.length} / {(rows ?? []).length} 条</span>
          <button
            type="button"
            onClick={() => { setQ(''); setKind('all'); setTag(''); setUsed('all') }}
            className="min-h-7 font-medium text-brand underline"
          >
            清除筛选
          </button>
        </div>
      )}

      {!readOnly && selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-brand/25 bg-brand/[0.04] px-3 py-2">
          <span className="text-small text-ink-soft">已选 {selected.size} 条</span>
          <input
            value={bulkTag}
            onChange={(e) => setBulkTag(e.target.value)}
            placeholder="批量加标签"
            aria-label="批量加标签"
            className="ctl h-7 w-32 px-2 text-small"
          />
          <Btn size="xs" disabled={!bulkTag.trim()} onClick={() => void applyBulkTag()}>打标签</Btn>
          <Btn size="xs" variant="ghost" onClick={() => setSelected(new Set())}>取消选择</Btn>
        </div>
      )}

      {(rows ?? []).length === 0 ? (
        <div className="rounded-xl border border-dashed border-line px-4 py-10 text-center">
          <p className="text-small text-ink-soft">这个项目还没有素材。第一条不用写全，先记下一个桥段或一句灵感。</p>
          {!readOnly && <Btn className="mt-3" onClick={onAddFirst}>+ 记一条素材</Btn>}
        </div>
      ) : shown.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-small text-ink-soft">
          没有符合条件的素材。换个类型或清掉标签筛选试试。
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3">
          {shown.map((r) => {
            /** S-22：长素材把卡撑到 378 px 是网格节奏的唯一致命项，6 行封顶 + 去列表看全文 */
            const tooLong = (r.content ?? '').length > 160
            return (
            <article key={r.id} className="flex flex-col rounded-xl border border-line bg-surface p-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {!readOnly && (
                  <input
                    type="checkbox"
                    checked={r.id != null && selected.has(r.id)}
                    onChange={() => r.id != null && toggle(r.id)}
                    aria-label={`选择素材 ${r.title}`}
                    className="h-4 w-4 shrink-0 accent-brand"
                  />
                )}
                <Badge tone="brand">{r.kind}</Badge>
                <button
                  type="button"
                  onClick={() => r.id != null && onOpenInList(r.id)}
                  className="min-h-7 min-w-0 flex-1 truncate text-left font-medium text-ink transition-colors hover:text-brand"
                  title={`${r.title || '未命名'} · 点开编辑`}
                >
                  {r.title || '未命名'}
                </button>
              </div>
              <p className={`mt-2 whitespace-pre-wrap text-small leading-relaxed text-ink-soft ${tooLong ? 'line-clamp-4' : ''}`}>
                {r.content || <span className="opacity-60">（还没写内容）</span>}
              </p>
              {tooLong && (
                <button
                  type="button"
                  onClick={() => r.id != null && onOpenInList(r.id)}
                  className="min-h-7 mt-1 self-start text-small font-medium text-brand underline"
                >
                  看全文
                </button>
              )}
              <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-2">
                {(r.tags ?? []).map((t) => <Badge key={t} tone="muted">#{t}</Badge>)}
                {r.chapterRef != null && (
                  <Link to={`/manuscript?index=${r.chapterRef}`} className="ml-auto text-small font-medium text-brand underline">
                    第 {r.chapterRef} 章 →
                  </Link>
                )}
              </div>
            </article>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** 新增素材的默认值：列表「新增」与卡片视图「+ 记一条素材」共用 */
const makeMaterial = (projectId: ID, rows: MaterialRow[]): MaterialRow => ({
  projectId,
  kind: '灵感',
  title: '',
  content: '',
  tags: [],
  chapterRef: null,
  order: rows.length ? Math.max(...rows.map((r) => r.order)) + 1 : 1,
  createdAt: now(),
  updatedAt: now(),
})

/**
 * 素材库：攒下来就能用的东西。编辑即存，不另设保存按钮。
 * 底层复用 EntityList —— 权限门控 / 回收站 / 保存状态 / 失败重试 / 卸载 flush /
 * 撤销删除 / 批量 / 章节号清洗全部继承，不再自己维护一套更弱的防抖。
 */
function MaterialsInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const role = useRole()
  /** 素材是世界观/创作资料：作者 / 编辑可写，运营 / 只读只看（与设定页「改设定」口径一致） */
  const readOnly = !can(role, 'edit')
  /** 第42项：卡片 / 列表视图切换 */
  const [view, setView] = useState<'cards' | 'list' | 'lib' | 'tools'>('cards')
  /** 从卡片点开某条时，让列表滚过去并展开那一张 */
  const [focusId, setFocusId] = useState<ID | null>(null)

  const openInList = (id: ID) => {
    setView('list')
    setFocusId(id)
  }

  /** 卡片视图的「+ 记一条素材」：建完直接开在列表里，省得建了看不见 */
  const addMaterial = async () => {
    try {
      const cur = await db.materials.where('projectId').equals(projectId).toArray()
      const id = await db.materials.add(makeMaterial(projectId, cur))
      setView('list')
      setFocusId(id as ID)
    } catch (err) {
      noteError(err, 'materials-add-first')
      toast('没写进本机；再试一次', 'error')
    }
  }

  const move = async (id: ID, dir: -1 | 1) => {
    if (readOnly) return
    const rows = await db.materials.where('projectId').equals(projectId).toArray()
    const cur = [...rows].sort((a, b) => a.order - b.order)
    const i = cur.findIndex((r) => r.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= cur.length) return
    const a = cur[i]
    const b = cur[j]
    try {
      await db.transaction('rw', db.materials, async () => {
        await db.materials.update(a.id!, { order: b.order, updatedAt: now() })
        await db.materials.update(b.id!, { order: a.order, updatedAt: now() })
      })
    } catch (err) {
      noteError(err, 'materials-move')
      toast('顺序没写进本机；再试一次', 'error')
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="🏷"
        title="素材库"
        desc="攒下来的桥段、灵感、参考资料。先记下来再说，写卡壳时翻得到就够了；标签和引用章方便以后回查。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {readOnly && <Badge tone="warn">只读 · {role}</Badge>}
            <div className="flex items-center gap-1.5">
              <span className="text-micro text-ink-soft/70">我的素材</span>
              <div className="inline-flex shrink-0 rounded-lg border border-line bg-surface p-0.5" role="group" aria-label="我的素材">
                <button
                  type="button"
                  aria-pressed={view === 'cards'}
                  onClick={() => setView('cards')}
                  className={`min-h-7 rounded-md px-2 py-1 text-small transition-colors ${view === 'cards' ? 'bg-brand/8 font-medium text-brand' : 'text-ink-soft hover:text-ink'}`}
                >
                  卡片
                </button>
                <button
                  type="button"
                  aria-pressed={view === 'list'}
                  onClick={() => setView('list')}
                  className={`min-h-7 rounded-md px-2 py-1 text-small transition-colors ${view === 'list' ? 'bg-brand/8 font-medium text-brand' : 'text-ink-soft hover:text-ink'}`}
                >
                  列表
                </button>
              </div>
            </div>
            <span className="h-4 w-px bg-line" aria-hidden />
            <div className="flex items-center gap-1.5">
              <span className="text-micro text-ink-soft/70">模板</span>
              <div className="inline-flex shrink-0 rounded-lg border border-line bg-surface p-0.5" role="group" aria-label="模板">
                <button
                  type="button"
                  aria-pressed={view === 'lib'}
                  onClick={() => setView('lib')}
                  className={`min-h-7 rounded-md px-2 py-1 text-small transition-colors ${view === 'lib' ? 'bg-brand/8 font-medium text-brand' : 'text-ink-soft hover:text-ink'}`}
                >
                  内置库
                </button>
                <button
                  type="button"
                  aria-pressed={view === 'tools'}
                  onClick={() => setView('tools')}
                  className={`min-h-7 rounded-md px-2 py-1 text-small transition-colors ${view === 'tools' ? 'bg-brand/8 font-medium text-brand' : 'text-ink-soft hover:text-ink'}`}
                  data-testid="materials-tab-tools"
                >
                  工具台
                </button>
              </div>
            </div>
          </div>
        }
      />

      {readOnly && (
        <div role="status" className="panel px-4 py-2.5 text-small leading-relaxed text-ink-soft">
          当前身份「{role}」只读 · {ROLE_HINT[role]}改素材在「协作与权限」切回作者。
        </div>
      )}

      {view === 'cards' ? (
        <Section title="素材卡片" desc="按类型、标签、引用状态筛；勾选多条可批量打标签，点标题直接打开这一条。">
          <MaterialCards projectId={projectId} readOnly={readOnly} onAddFirst={() => void addMaterial()} onOpenInList={openInList} />
        </Section>
      ) : view === 'lib' ? (
        <Section
          title="内置库"
          desc="随软件带的 6,000+ 条写作模板（选题、开篇、人设、对话、场景、文风、题材套路），搜到合适的点「收进素材库」就变成你自己的素材。"
        >
          <BuiltinLibrary projectId={projectId} readOnly={readOnly} />
        </Section>
      ) : view === 'tools' ? (
        <Section
          title="工具台"
          desc="内置库里那些「带空骨架」的模板：填书名、主角名、类型这些空，直接出一段能喂给 AI 的完整提示词；也能收进素材库，正文 / 细纲 / 大纲三处都能插。"
        >
          <ToolKitBoard projectId={projectId} readOnly={readOnly} />
        </Section>
      ) : (
      <Section title="素材列表" desc="条目即改即存；引用章可以直接跳过去看正文。删除进回收站，7 天内可恢复。">
        <EntityList<MaterialRow>
          table={db.materials}
          projectId={projectId}
          fields={materialFields}
          titleKey="title"
          badge={(r) => <Badge tone="brand">{r.kind}</Badge>}
          addLabel="记一条素材"
          empty="还没有素材。读到好桥段、想到一个点子，先往这里丢一条，标签之后再补。"
          makeDefault={(rows) => makeMaterial(projectId, rows)}
          focusId={focusId ?? undefined}
          readOnly={readOnly}
          searchable
          searchLabel="搜索素材"
          collapsible
          /* 16 条不该一进来就全展开 */
          defaultCollapsed
          bulk
          onReorder={move}
          cardId={(r) => `material-${r.id}`}
          rowExtra={(r) =>
            r.chapterRef != null ? (
              <Link
                to={`/manuscript?index=${r.chapterRef}`}
                className="mt-2 inline-block text-small font-medium text-brand underline"
              >
                第 {r.chapterRef} 章 →
              </Link>
            ) : null
          }
        />
      </Section>
      )}
    </div>
  )
}

export function MaterialsPage() {
  return (
    <RequireProject>
      <MaterialsInner />
    </RequireProject>
  )
}
