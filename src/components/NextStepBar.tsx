import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

/**
 * 阶段收口条：每条流水线走完，给一个明确的「下一步」。
 * 之前每页填完都得回左侧栏点下一步，九步像是九个互不相干的表单。
 *
 * 完成度有两种传法：
 * - items：页面自己知道缺口是什么（选题、验证），顺手把「还差哪几项」说出来
 * - done/total：复用页面已有的算法（方向页的 directionProgress），不另起一套口径
 *
 * hard：硬门禁。未全部通过时主操作禁用，必须显式点「仍要继续」才允许越过。
 * minRatio：比例门禁。完成度低于该比例（如 0.6）时锁住，同样可显式豁免。
 */
export function NextStepBar({
  step,
  items,
  done,
  total,
  to,
  nextLabel,
  note,
  hard = false,
  minRatio,
}: {
  /** 本步的名字，如「① 选题」 */
  step: string
  items?: { label: string; ok: boolean }[]
  done?: number
  total?: number
  to: string
  /** 下一步的名字，如「② 验证」 */
  nextLabel: string
  /** 全部通过时显示的一句，默认一句通用的话 */
  note?: ReactNode
  /** 未全部通过时是否禁用前进，需显式豁免 */
  hard?: boolean
  /** 完成度低于该比例时禁用前进，需显式豁免（0–1） */
  minRatio?: number
}) {
  const passed = items ? items.filter((i) => i.ok).length : (done ?? 0)
  const all = items ? items.length : (total ?? 0)
  // 不传计数就是「纯导航」模式：④–⑨ 那种页面「有内容」不等于「写完了」，不装完成度
  const hasCount = !!items || typeof total === 'number'
  const complete = hasCount && all > 0 && passed === all
  const missing = items ? items.filter((i) => !i.ok).map((i) => i.label) : []
  const [override, setOverride] = useState(false)

  const ratio = all > 0 ? passed / all : 1
  const belowRatio = minRatio != null && all > 0 && ratio < minRatio
  // 硬门禁：全过要求未满足，或比例未到门槛，且没显式豁免时锁住
  // 以前 hard 分支不看 override，点了「仍要继续」也不解锁，是个死按钮。
  const locked = (hard && !complete && !override) || (belowRatio && !override)
  const lockReason = belowRatio
    ? `完成度 ${Math.round(ratio * 100)}% · 未到 ${Math.round((minRatio ?? 0) * 100)}% 门槛`
    : `还差 ${all - passed} 项 · 不能前进`

  return (
    <div
      className={`rounded-2xl border p-4 transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
        complete ? 'border-brand/35 bg-brand/[0.05]' : 'border-line bg-surface'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-medium">
            <span className={complete ? 'text-brand' : 'text-ink-soft/85'}>{complete ? '✓' : '○'}</span>
            <span className={complete ? 'text-brand' : 'text-ink'}>{step}</span>
            {hasCount && (
              <span className="text-xs font-normal text-ink-soft/85">
                {passed}/{all}
              </span>
            )}
          </div>
          <div className="mt-1 text-xs leading-relaxed text-ink-soft">
            {complete
              ? (note ?? '这一步该定的都定了，可以往下走。')
              : missing.length > 0
                ? `还差：${missing.slice(0, 3).join('、')}${missing.length > 3 ? ` 等 ${missing.length} 项` : ''}`
                : hasCount
                  ? `还有 ${all - passed} 项没填完，先往下走也行，回头补。`
                  : (note ?? '先往下走也行，回头补。')}
          </div>
          {locked && (
            <button
              type="button"
              onClick={() => setOverride(true)}
              className="mt-1.5 inline-flex min-h-11 items-center text-xs text-ink-soft underline decoration-line underline-offset-2 hover:text-ink"
            >
              我知道没填全，仍要继续
            </button>
          )}
          {!locked && override && !complete && (
            <div className="mt-1 text-xs text-brand">已豁免门禁：可以前进，缺口仍记在体检里。</div>
          )}
        </div>

        {complete ? (
          <Link
            to={to}
            className="inline-flex w-full shrink-0 items-center justify-center gap-1 rounded-lg bg-brand px-3 py-1.5 min-h-11 sm:min-h-0 text-xs font-medium text-paper hover:opacity-90 sm:w-auto"
          >
            {`去${nextLabel}`}
            <span aria-hidden>→</span>
          </Link>
        ) : locked ? (
          <span
            aria-disabled="true"
            className="inline-flex w-full shrink-0 items-center justify-center gap-1 rounded-lg border border-line/60 px-3 py-1.5 min-h-11 sm:min-h-0 text-xs font-medium text-ink-soft/50 sm:w-auto"
          >
            {lockReason}
          </span>
        ) : (
          <Link
            to={to}
            className="inline-flex w-full shrink-0 items-center justify-center gap-1 rounded-lg border border-line text-ink-soft hover:border-ink-soft/40 hover:text-ink px-3 py-1.5 min-h-11 sm:min-h-0 text-xs font-medium transition-[color,background-color,border-color,box-shadow,transform,opacity] sm:w-auto"
          >
            {override && !complete ? `已豁免 · 去${nextLabel}` : hasCount ? `先去${nextLabel}看看` : `下一步 · ${nextLabel}`}
            <span aria-hidden>→</span>
          </Link>
        )}
      </div>
    </div>
  )
}