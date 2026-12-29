import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import type { ID, TimelineRow } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import { Badge, Btn, PageHeader, Section } from '../components/ui'
import { EntityList, type FieldDef } from '../components/EntityList'
import { RowMaterial } from '../components/RowMaterial'
import { can, ROLE_HINT } from '../lib/permission'
import { useRole } from '../lib/useRole'
import { noteError } from '../lib/errorLog'
import { toast } from '../lib/toast'
import { useApp } from '../store/app'

const timelineFields: FieldDef[] = [
  { key: 'order', label: '顺序', type: 'number' },
  { key: 'name', label: '事件', type: 'text', placeholder: '灵气初现' },
  { key: 'when', label: '时间锚点', type: 'text', placeholder: '二十年前 / 卷零' },
  { key: 'chapter', label: '首次交代章', type: 'chapter' },
  { key: 'detail', label: '发生了什么', type: 'textarea', wide: true },
  { key: 'effect', label: '波及到现在什么', type: 'textarea', wide: true },
]

/**
 * 第39/40项：横向时间轴视图。
 * 上排 = 故事内时间（when，青绿），下排 = 披露章节（chapter，琥珀），两轴分色不混淆。
 * 披露章比前一个节点更早 = 倒叙披露，给出提示（不是错误，倒叙是合法手法）。
 */
function TimelineAxis({ rows, onAddFirst }: { rows: TimelineRow[]; onAddFirst: () => void }) {
  const sorted = [...rows].sort((a, b) => a.order - b.order)
  if (sorted.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-line px-4 py-10 text-center">
        <p className="text-small text-ink-soft">还没有历史节点。第一条随便写：一场大战、一次禁令、一件遗物。</p>
        <Btn className="mt-3" onClick={onAddFirst}>加第一个节点</Btn>
      </div>
    )
  }
  let prevChapter: number | null = null
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-xl border border-line bg-paper/40 px-4 py-5 thin-scroll">
        <div className="flex items-stretch gap-0" style={{ minWidth: `${sorted.length * 168}px` }}>
          {sorted.map((r, i) => {
            const flashback = r.chapter != null && prevChapter != null && r.chapter < prevChapter
            if (r.chapter != null) prevChapter = r.chapter
            return (
              <div key={r.id ?? i} className="relative flex w-[168px] shrink-0 flex-col items-center px-2">
                {/* 故事时间（上） */}
                <div className="flex h-10 w-full items-end justify-center">
                  <span className="max-w-full truncate text-center text-small font-medium text-brand" title={r.when || '未填时间锚点'}>
                    {r.when || '—'}
                  </span>
                </div>
                <div className="text-small text-ink-soft/60">故事时间</div>
                {/* 轴点 */}
                <div className="relative my-1 flex w-full items-center justify-center">
                  <span className="absolute left-0 right-0 top-1/2 h-px -translate-y-1/2 bg-line" aria-hidden />
                  <span className={`relative z-10 h-3 w-3 rounded-full ring-2 ring-surface ${flashback ? 'bg-warn-dot' : 'bg-brand'}`} />
                  <span className="absolute -top-1 right-3 text-small tabular-nums text-ink-soft/85">{r.order}</span>
                </div>
                {/* 披露章节（下） */}
                <div className="text-small text-ink-soft/60">披露章</div>
                <div className="flex h-10 w-full items-start justify-center">
                  {r.chapter != null ? (
                    <Link
                      to={`/manuscript?index=${r.chapter}`}
                      className={`max-w-full truncate rounded-md px-1.5 py-0.5 text-small font-medium ${
                        flashback ? 'bg-warn-bg text-warn-ink-soft' : 'bg-paper-deep text-ink-soft'
                      }`}
                      title={`第 ${r.chapter} 章首次交代${flashback ? '（倒叙披露）' : ''}`}
                    >
                      第 {r.chapter} 章 →
                    </Link>
                  ) : (
                    <span className="text-small text-ink-soft/60">未定</span>
                  )}
                </div>
                <div className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-center">
                  <div className="truncate text-small font-medium text-ink" title={r.name}>{r.name || '未命名'}</div>
                  {flashback && <div className="text-small text-warn-ink-soft/85">倒叙披露</div>}
                </div>
              </div>
            )
          })}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-ink-soft/85">
        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-brand" />故事内时间（青绿）</span>
        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-warn-dot" />披露章节（琥珀）</span>
        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-warn-dot" />倒叙披露</span>
        <span className="text-ink-soft/85">横向滚动看完全部节点；披露章比前一节点早，说明这段历史是倒着讲出来的。</span>
      </div>
    </div>
  )
}

/** 新增节点的默认值：列表里的「新增」与空态里的「加第一个节点」共用一份 */
const makeTimeline = (projectId: ID, rows: TimelineRow[]): TimelineRow => ({
  projectId,
  order: rows.length ? Math.max(...rows.map((r) => r.order)) + 1 : 1,
  name: '',
  when: '',
  detail: '',
  effect: '',
  chapter: null,
  createdAt: now(),
  updatedAt: now(),
})

/**
 * 架空年表：一条 = 一个历史节点。order 决定先后，跟章节号无关。
 * 与正文校验里的「故事天」是两回事：那边管章节内时间先后，这边管世界观的来龙去脉。
 */
function TimelineInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const role = useRole()
  /** 年表是世界观规划产物：作者 / 编辑可写，运营 / 只读只看（与卷纲口径一致） */
  const readOnly = !can(role, 'plan')
  /** 第39项：列表 / 时间轴双视图；默认跟随数据（有节点看轴，空库给建入口） */
  const [view, setView] = useState<'list' | 'axis'>('axis')
  const [focusId, setFocusId] = useState<ID | null>(null)
  const viewPicked = useRef(false)
  const pickView = (v: 'list' | 'axis') => {
    viewPicked.current = true
    setView(v)
  }
  const rows = useLiveQuery(
    () => db.timeline.where('projectId').equals(projectId).toArray(),
    [projectId],
  )

  /** 空库时轴视图直接把「加第一个节点」摆出来，不再让用户自己去列表找 */
  useEffect(() => {
    if (viewPicked.current || rows === undefined) return
    setView(rows.length === 0 ? 'list' : 'axis')
  }, [rows])

  const addFirst = async () => {
    try {
      const cur = await db.timeline.where('projectId').equals(projectId).toArray()
      const id = await db.timeline.add(makeTimeline(projectId, cur))
      setView('list')
      setFocusId(id as ID)
    } catch (err) {
      noteError(err, 'timeline-add-first')
      toast('没写进本机；再试一次', 'error')
    }
  }

  /** 相邻交换展示序；order 归一到 1..n 之外的空洞不影响排序 */
  const move = async (id: ID, dir: -1 | 1) => {
    if (readOnly) return
    const rows = await db.timeline.where('projectId').equals(projectId).toArray()
    const cur = [...rows].sort((a, b) => a.order - b.order)
    const i = cur.findIndex((r) => r.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= cur.length) return
    const a = cur[i]
    const b = cur[j]
    try {
      await db.transaction('rw', db.timeline, async () => {
        await db.timeline.update(a.id!, { order: b.order, updatedAt: now() })
        await db.timeline.update(b.id!, { order: a.order, updatedAt: now() })
      })
    } catch (err) {
      noteError(err, 'timeline-move')
      toast('顺序没写进本机；再试一次', 'error')
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="◷"
        title="架空年表"
        desc="对现在影响最大的历史节点：什么时候发生、留下了什么。读者卷一看到的矛盾，多半能在这里找到根。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {readOnly && <Badge tone="warn">只读 · {role}</Badge>}
            <div className="inline-flex shrink-0 rounded-lg border border-line bg-surface p-0.5" role="group" aria-label="年表视图">
              <button
                type="button"
                aria-pressed={view === 'axis'}
                onClick={() => pickView('axis')}
                className={`rounded-md px-2 py-1 text-small transition-colors ${view === 'axis' ? 'bg-brand/8 font-medium text-brand' : 'text-ink-soft hover:text-ink'}`}
              >
                时间轴
              </button>
              <button
                type="button"
                aria-pressed={view === 'list'}
                onClick={() => pickView('list')}
                className={`rounded-md px-2 py-1 text-small transition-colors ${view === 'list' ? 'bg-brand/8 font-medium text-brand' : 'text-ink-soft hover:text-ink'}`}
              >
                列表
              </button>
            </div>
          </div>
        }
      />
      {readOnly && (
        <div role="status" className="panel px-4 py-2.5 text-small leading-relaxed text-ink-soft">
          当前身份「{role}」只读 · {ROLE_HINT[role]}改年表在「协作与权限」切回作者。
        </div>
      )}
      {view === 'axis' ? (
        <Section
          title="历史时间轴"
          desc="上排是故事里的真实时间，下排是读者第几章才看到 —— 两轴分色，倒着讲的节点会标出来。"
        >
          <TimelineAxis rows={rows ?? []} onAddFirst={() => void addFirst()} />
        </Section>
      ) : (
      <Section
        title="历史节点"
        desc="按 order 排序；没填时间锚点也能先记事件，之后再补。"
      >
        <EntityList<TimelineRow>
          table={db.timeline}
          projectId={projectId}
          fields={timelineFields}
          titleKey="name"
          addLabel="加一个历史节点"
          makeDefault={(rows) => makeTimeline(projectId, rows)}
          focusId={focusId ?? undefined}
          empty="先记一个对现在影响最大的历史节点，比如一场大战、一次禁令、一件遗物。"
          readOnly={readOnly}
          searchable
          collapsible
          /* 12 个节点不该一进来就全展开（人物页 / 大纲页同口径） */
          defaultCollapsed
          /* 收起态只剩标题时看不出年代，副信息补「时间锚点 · 披露章」 */
          subtitle={(r) => (
            <span className="text-small font-normal tabular-nums text-ink-soft/85">
              {r.when || '未填时间锚点'} · {r.chapter != null ? `第 ${r.chapter} 章` : '未定'}
            </span>
          )}
          insertable={['textarea']}
          rowAside={(_draft, _patch, field) => (
            <RowMaterial projectId={projectId} readOnly={readOnly} target={field} testid="tlmat" />
          )}
          onReorder={move}
          cardId={(r) => `timeline-${r.id}`}
          rowExtra={(r) =>
            r.chapter != null ? (
              <Link
                to={`/manuscript?index=${r.chapter}`}
                className="mt-2 inline-block text-small font-medium text-brand underline"
              >
                首次交代于第 {r.chapter} 章 →
              </Link>
            ) : null
          }
        />
      </Section>
      )}
    </div>
  )
}

export function TimelinePage() {
  return (
    <RequireProject>
      <TimelineInner />
    </RequireProject>
  )
}
