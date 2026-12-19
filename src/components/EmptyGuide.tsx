/**
 * 细纲页空态引导（P3-2 拆组件）：没有任何章时展示的填写范例 + 新增入口。
 * 纯展示，动作由页面注入。
 */
import type { ChapterTemplate } from '../lib/chapterTemplates'
import { Btn, Section } from './ui'

export function EmptyGuide({
  tpl,
  readOnly,
  adding,
  onAdd,
  onBatchImport,
}: {
  tpl: ChapterTemplate
  readOnly: boolean
  adding: boolean
  onAdd: () => void
  onBatchImport: () => void
}) {
  return (
    <Section
      title="怎么填第一章细纲"
      desc="一章一行：先写这一章要做什么、卡在哪，再挂人物和钩子爽点。下面是一条填好的范例，只是填写粒度参照，不是必须照搬的剧情。"
    >
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-line bg-surface px-4 py-3">
          <div className="text-small text-ink-soft">范例 · {tpl.label}</div>
          <div className="mt-1.5 text-sm font-medium text-ink">{tpl.example.title}</div>
          <dl className="mt-2 space-y-1.5 text-small">
            <div className="flex gap-2">
              <dt className="w-9 shrink-0 text-ink-soft/85">目标</dt>
              <dd className="min-w-0 text-ink">{tpl.example.goal}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-9 shrink-0 text-ink-soft/85">冲突</dt>
              <dd className="min-w-0 text-ink">{tpl.example.conflict}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-9 shrink-0 text-ink-soft/85">钩子</dt>
              <dd className="min-w-0 text-ink">{tpl.example.hookType}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-9 shrink-0 text-ink-soft/85">爽点</dt>
              <dd className="min-w-0 text-ink">{tpl.example.pleasureType}</dd>
            </div>
          </dl>
        </div>
        <div className="space-y-2 text-small leading-relaxed text-ink-soft">
          <p><span className="font-medium text-ink">目标</span>：{tpl.hints.goal}</p>
          <p><span className="font-medium text-ink">冲突</span>：{tpl.hints.conflict}</p>
          <p><span className="font-medium text-ink">钩子</span>：{tpl.hints.hook}</p>
          <p><span className="font-medium text-ink">爽点</span>：{tpl.hints.pleasure}</p>
        </div>
      </div>
      {!readOnly && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Btn variant="primary" onClick={onAdd} disabled={adding}>
            + 新增一章
          </Btn>
          <Btn onClick={onBatchImport}>批量粘贴 Excel 细纲表</Btn>
        </div>
      )}
    </Section>
  )
}
