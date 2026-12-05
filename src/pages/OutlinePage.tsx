import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import type { FieldDef } from '../components/EntityList'
import { EntityList } from '../components/EntityList'
import { RequireProject } from '../components/RequireProject'
import { Badge, PageHeader, Section } from '../components/ui'
import { NextStepBar } from '../components/NextStepBar'
import { useApp } from '../store/app'

const volumeFields: FieldDef[] = [
  { key: 'index', label: '卷号', type: 'number' },
  { key: 'title', label: '卷名', type: 'text' },
  { key: 'goal', label: '卷目标', type: 'textarea', wide: true },
  { key: 'conflict', label: '卷内主要冲突', type: 'textarea', wide: true },
  { key: 'climax', label: '卷末高潮', type: 'textarea', wide: true },
  { key: 'hook', label: '卷末钩子（引向下一卷）', type: 'textarea', wide: true },
]

const foreshadowFields: FieldDef[] = [
  { key: 'plantChapter', label: '埋设章', type: 'chapter' },
  { key: 'planChapter', label: '计划回收章', type: 'chapter' },
  { key: 'content', label: '伏笔内容', type: 'textarea', wide: true },
  { key: 'resolved', label: '回收状态', type: 'checkbox', placeholder: '已回收' },
]

function OutlineInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const chapters = useLiveQuery(
    () => db.chapters.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const maxChapter = Math.max(0, ...(chapters ?? []).map((c) => c.index))
  const t = now()

  return (
    <div className="space-y-4">
      <PageHeader
        step="⑤"
        title="大纲"
        desc="长篇按分卷写，每卷四件事：卷目标 / 卷内冲突 / 卷末高潮 / 卷末钩子。伏笔单独成表 —— 只写在脑子里的伏笔，60 万字时自己都会忘。"
      />

      <Section title="分卷大纲" desc="每卷 15–30 万字，卷末必须有大高潮。">
        <EntityList
          table={db.volumes}
          projectId={projectId}
          fields={volumeFields}
          titleKey="title"
          addLabel="加一卷"
          makeDefault={(rows) => ({
            projectId,
            index: rows.length + 1,
            title: '',
            goal: '',
            conflict: '',
            climax: '',
            hook: '',
            createdAt: t,
            updatedAt: t,
          })}
          badge={(d) => <Badge>第 {d.index} 卷</Badge>}
          empty="先定卷数与每卷目标。三幕式只适合短篇，长篇用分卷。"
        />
      </Section>

      <Section
        title="伏笔表"
        desc={`当前进度：写到第 ${maxChapter} 章。计划回收章已过但仍未回收的，会在卡片头上标红。`}
      >
        <EntityList
          table={db.foreshadows}
          projectId={projectId}
          fields={foreshadowFields}
          titleKey="content"
          addLabel="埋一个伏笔"
          makeDefault={() => ({
            projectId,
            plantChapter: null,
            content: '',
            planChapter: null,
            resolved: false,
            createdAt: t,
            updatedAt: t,
          })}
          badge={(d) => {
            if (d.resolved) return <Badge tone="brand">已回收</Badge>
            if (d.planChapter != null && d.planChapter <= maxChapter) {
              return <Badge tone="danger">逾期未收</Badge>
            }
            return <Badge tone="warn">待回收</Badge>
          }}
          empty="每 10 万字至少一个「读者以为要这样，结果是那样」的转折，每个转折提前埋 3 处伏笔。"
        />
      </Section>

      <NextStepBar
        step="⑤ 大纲"
        to="/chapters"
        nextLabel="⑥ 细纲"
        note="卷和伏笔定完就能拆章。大纲不求细，求方向不漂 —— 逐章落点在细纲里做。"
      />
    </div>
  )
}

export function OutlinePage() {
  return (
    <RequireProject>
      <OutlineInner />
    </RequireProject>
  )
}
