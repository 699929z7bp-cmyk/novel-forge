import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge, Btn } from './ui'
import { Dialog } from './Dialog'
import { useApp } from '../store/app'
import { aiHealth, type AiError } from '../lib/ai'
import {
  applyAiDirection,
  generateDirectionPlan,
  type AiDirectionPlan,
} from '../lib/aiDirection'
import type { DirectionProfile, Project } from '../db/types'

type FieldKey = 'pov' | 'structure' | 'tone' | 'style' | 'mainPleasure' | 'mainHook' | 'likeWhat' | 'different'

const FIELDS: { key: FieldKey; label: string }[] = [
  { key: 'pov', label: '叙事视角' },
  { key: 'structure', label: '结构' },
  { key: 'tone', label: '情绪基调' },
  { key: 'style', label: '文风' },
  { key: 'mainPleasure', label: '主线爽点' },
  { key: 'mainHook', label: '钩子偏好' },
  { key: 'likeWhat', label: '像什么' },
  { key: 'different', label: '哪里不一样' },
]

/**
 * AI 起草整页方向：只出草稿，不自动写库。
 * 点位在页头「用题材模板」旁边；套用前可以逐项看，默认只补空白。
 */
export function AiDirectionDraft({
  dir,
  project,
  canEdit,
  locked,
  role,
  onApply,
}: {
  dir: DirectionProfile
  project: Project
  canEdit: boolean
  locked: boolean
  role: string
  onApply: (patch: Partial<DirectionProfile>, filled: number, plan: AiDirectionPlan) => void
}) {
  const ai = useApp((s) => s.ai)
  const health = aiHealth(ai)
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const [plan, setPlan] = useState<AiDirectionPlan | null>(null)
  const [overwrite, setOverwrite] = useState(false)

  const next = plan ? applyAiDirection(dir, plan, overwrite) : null

  const run = async () => {
    setLoading(true)
    setErr('')
    try {
      setPlan(await generateDirectionPlan(ai, project, dir))
    } catch (e) {
      setPlan(null)
      setErr((e as AiError).message || '请求失败')
    } finally {
      setLoading(false)
    }
  }

  const title = !canEdit
    ? `当前身份「${role}」不能改方向`
    : locked
      ? '方向已锁定：解锁后才能用 AI 起草'
      : !health.ok
        ? `${health.why}；点开后可去配置`
        : '让 AI 给一张方向草稿；套用前你可以逐项改，不会自动写库'

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true)
          setErr('')
        }}
        disabled={!canEdit || locked}
        aria-haspopup="dialog"
        title={title}
        className="min-h-7 rounded-lg border border-line bg-surface px-3 py-1.5 text-small text-ink-soft transition hover:border-ink-soft/60 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50 "
      >
        AI 起草方向
      </button>

      {open && (
        <Dialog onClose={() => setOpen(false)} label="AI 起草创作方向" dismissOnScrim={false}>
          <div className="max-h-[86vh] w-[min(94vw,760px)] overflow-y-auto rounded-2xl border border-line bg-surface p-5 text-sm shadow-[var(--shadow-card)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-base font-semibold text-ink">AI 起草方向</div>
                <p className="mt-1 text-small leading-relaxed text-ink-soft">
                  只生成一张草稿：六维从真实选项里选，定位和三条纪律一起给。按「套用草稿」才写入，写入后可撤销。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="min-h-7 shrink-0 rounded-lg border border-line px-2 py-1 text-small text-ink-soft"
                aria-label="关闭 AI 起草"
              >
                关闭
              </button>
            </div>

            {!health.ok && (
              <div className="mt-4 rounded-lg border border-warn-line bg-warn-bg px-3 py-2 text-small leading-relaxed text-warn-ink">
                {health.why}。开启后才能生成草稿。
                <Link to="/settings?tab=ai" className="ml-1 underline decoration-amber-700/30 underline-offset-2">
                  去配置 API →
                </Link>
              </div>
            )}

            <div className="mt-4 rounded-lg border border-line bg-paper/60 px-3 py-2 text-small leading-relaxed text-ink-soft">
              <div className="font-medium text-ink">这本书</div>
              <div className="mt-1">
                {project.title} · {project.genreGroup} / {project.subGenres.join('、') || '未填'} · {project.channel}
                {project.tags.length ? ` · ${project.tags.join('、')}` : ''}
              </div>
              <div className="mt-1 line-clamp-2">{project.pitch || '还没写卖点'}</div>
              <div className="mt-1 text-ink-soft/85">
                已有方向：{FIELDS.filter((f) => dir[f.key].trim()).length}/8 项 · 纪律{' '}
                {dir.discipline.filter((x) => x.trim()).length}/3 条。空着的地方 AI 会补，已有内容默认不动。
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Btn variant="primary" disabled={!health.ok || loading} onClick={run}>
                {loading ? '正在起草…' : plan ? '重新生成' : '生成方向草稿'}
              </Btn>
              <span className="text-small text-ink-soft/85">
                一次只发这一本书的上下文；不写正文，不碰已写章节。
              </span>
              {loading && <span role="status" className="text-small text-ink-soft">模型返回可能要几十秒</span>}
            </div>

            {err && (
              <div className="mt-3 rounded-lg border border-danger-line bg-danger-bg px-3 py-2 text-small leading-relaxed text-danger-ink" role="alert">
                {err}
              </div>
            )}

            {plan && next && (
              <div className="mt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-ink">草稿预览</span>
                  <Badge tone="muted">{next.filled} 处将写入</Badge>
                  {next.filled === 0 && <span className="text-small text-danger">没有空白可补</span>}
                </div>

                <div className="mt-2 overflow-hidden rounded-xl border border-line">
                  {FIELDS.map((f) => {
                    const keep = !overwrite && !!dir[f.key].trim()
                    return (
                      <div key={f.key} className="grid grid-cols-[88px_minmax(0,1fr)] gap-2 border-b border-line/70 px-3 py-2 text-small last:border-b-0">
                        <span className="text-ink-soft/85">{f.label}</span>
                        <div className="min-w-0">
                          <div className={keep ? 'text-ink-soft/85' : 'font-medium text-ink'}>{plan[f.key]}</div>
                          {keep && (
                            <div className="mt-0.5 break-words text-ink-soft/60">
                              现有：{dir[f.key]}（默认保留，不替换）
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })}
                  <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-2 px-3 py-2 text-small">
                    <span className="text-ink-soft/85">写作纪律</span>
                    <div className="min-w-0 space-y-1">
                      {plan.discipline.map((d, i) => (
                        <div key={`${i}-${d}`} className="break-words">
                          {i + 1}. {d}
                        </div>
                      ))}
                      <div className="text-ink-soft/60">默认只补空槽；已有纪律不动。</div>
                    </div>
                  </div>
                </div>

                {plan.reason && (
                  <p className="mt-2 border-l-2 border-brand/25 pl-2 text-small leading-relaxed text-ink-soft">
                    为什么这样配：{plan.reason}
                  </p>
                )}

                <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2 text-small text-ink-soft">
                  <input
                    type="checkbox"
                    checked={overwrite}
                    onChange={(e) => setOverwrite(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                  覆盖已填的 8 项与纪律（默认只补空白）
                </label>

                {dir.oneLine.trim() && (
                  <p className="mt-2 text-small leading-relaxed text-warn-ink-soft">
                    一句话定位是手写的，AI 不会覆盖；套用后请对照新的「像什么 / 哪里不一样」检查这句是否还成立。
                  </p>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                  <Btn variant="ghost" onClick={() => setOpen(false)} className="border border-line">
                    先不用
                  </Btn>
                  <Btn
                    variant="primary"
                    disabled={!canEdit || locked || next.filled === 0}
                    onClick={() => {
                      if (!canEdit || locked || next.filled === 0) return
                      onApply(next.patch, next.filled, plan)
                      setOpen(false)
                    }}
                  >
                    套用草稿 · 写 {next.filled} 处
                  </Btn>
                </div>
                {next.filled === 0 && (
                  <p className="mt-1 text-right text-small text-ink-soft/85">要替换现有内容，请勾选上面的「覆盖已填」。</p>
                )}
              </div>
            )}
          </div>
        </Dialog>
      )}
    </>
  )
}
