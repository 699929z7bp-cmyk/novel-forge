import { Link } from 'react-router-dom'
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
  { key: 'fromChapter', label: '起始章', type: 'number', placeholder: '如 1' },
  { key: 'toChapter', label: '结束章', type: 'number', placeholder: '如 30' },
  { key: 'goal', label: '卷目标', type: 'textarea', wide: true },
  { key: 'conflict', label: '卷内主要冲突', type: 'textarea', wide: true },
  { key: 'climax', label: '卷末高潮', type: 'textarea', wide: true },
  { key: 'hook', label: '卷末钩子（引向下一卷）', type: 'textarea', wide: true },
]

function OutlineInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const t = now()

  /* 伏笔已经单独成页了，这里只报一个数、给一个入口 */
  const fs = useLiveQuery(
    () => db.foreshadows.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const openFs = (fs ?? []).filter((f) => !f.resolved).length

  return (
    <div className="space-y-4">
      <PageHeader
        step="⑤"
        title="大纲"
        desc="长篇按分卷写，每卷四件事：卷目标 / 卷内冲突 / 卷末高潮 / 卷末钩子。伏笔有自己的簿子 —— 只写在脑子里的伏笔，60 万字时自己都会忘。"
      />

      <Section title="分卷大纲" desc="每卷 15–30 万字，卷末必须有大高潮。填了「起始章 / 结束章」之后，导出就能按卷拆文件。">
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
            fromChapter: null,
            toChapter: null,
            createdAt: t,
            updatedAt: t,
          })}
          badge={(d) => (
            <Badge>
              第 {d.index} 卷
              {d.fromChapter && d.toChapter ? ` · ${d.fromChapter}–${d.toChapter} 章` : ' · 没标章范围'}
            </Badge>
          )}
          empty="先定卷数与每卷目标。三幕式只适合短篇，长篇用分卷。"
        />
      </Section>

      <Section
        title="伏笔"
        desc="埋点、计划回收章、回收思路都在伏笔簿里记；计划回收章过了还没收的会标红。"
      >
        <Link
          to="/foreshadows"
          className="flex items-center justify-between gap-3 rounded-xl border border-line/80 bg-surface px-3.5 py-3 transition-[border-color,background-color] hover:border-brand/45 hover:bg-paper/60"
        >
          <span className="min-w-0">
            <span className="block text-[12.5px] font-medium text-ink">
              {openFs ? `${openFs} 条还等着回收` : fs?.length ? '全收干净了' : '还没埋过伏笔'}
            </span>
            <span className="mt-0.5 block text-[10.5px] leading-relaxed text-ink-soft">
              {fs?.length
                ? `共 ${fs.length} 条 · 点开看埋在哪、打算在哪收`
                : '每 10 万字至少一个转折，每个转折提前埋 3 处'}
            </span>
          </span>
          <span className="shrink-0 text-[11px] font-medium text-brand">去伏笔簿 →</span>
        </Link>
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