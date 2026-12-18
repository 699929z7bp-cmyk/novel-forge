import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { db, now } from '../db/db'
import type { ID, MemberRole, TimelineRow } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import { Badge, PageHeader, Section } from '../components/ui'
import { EntityList, type FieldDef } from '../components/EntityList'
import { can, loadRole } from '../lib/permission'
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
 * 架空年表：一条 = 一个历史节点。order 决定先后，跟章节号无关。
 * 与正文校验里的「故事天」是两回事：那边管章节内时间先后，这边管世界观的来龙去脉。
 */
function TimelineInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const [role, setRole] = useState<MemberRole>(() => loadRole())

  /** 身份是 localStorage：别的窗口 / 设置页改了，这里跟着变，不用刷新 */
  useEffect(() => {
    const sync = () => setRole(loadRole())
    window.addEventListener('storage', sync)
    window.addEventListener('focus', sync)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('focus', sync)
    }
  }, [])
  /** 年表是世界观规划产物：作者 / 编辑可写，运营 / 只读只看（与卷纲口径一致） */
  const readOnly = !can(role, 'plan')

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
        actions={readOnly ? <Badge tone="warn">只读 · {role}</Badge> : undefined}
      />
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
          makeDefault={(rows) => ({
            projectId,
            order: rows.length ? Math.max(...rows.map((r) => r.order)) + 1 : 1,
            name: '',
            when: '',
            detail: '',
            effect: '',
            chapter: null,
            createdAt: now(),
            updatedAt: now(),
          })}
          empty="先记一个对现在影响最大的历史节点，比如一场大战、一次禁令、一件遗物。"
          readOnly={readOnly}
          searchable
          collapsible
          onReorder={move}
          cardId={(r) => `timeline-${r.id}`}
          rowExtra={(r) =>
            r.chapter != null ? (
              <Link
                to={`/manuscript?index=${r.chapter}`}
                className="mt-2 inline-block text-xs font-medium text-brand underline"
              >
                首次交代于第 {r.chapter} 章 →
              </Link>
            ) : null
          }
        />
      </Section>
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
