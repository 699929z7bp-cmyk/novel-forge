import { db, now } from '../db/db'
import type { TimelineRow } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import { PageHeader, Section } from '../components/ui'
import { EntityList, type FieldDef } from '../components/EntityList'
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

  return (
    <div className="space-y-4">
      <PageHeader
        step="◷"
        title="架空年表"
        desc="对现在影响最大的历史节点：什么时候发生、留下了什么。读者卷一看到的矛盾，多半能在这里找到根。"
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