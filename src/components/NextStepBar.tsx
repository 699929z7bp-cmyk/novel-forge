import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

/**
 * 阶段收口条：每条流水线走完，给一个明确的「下一步」。
 * 之前每页填完都得回左侧栏点下一步，九步像是九个互不相干的表单。
 *
 * 完成度有两种传法：
 * - items：页面自己知道缺口是什么（选题、方向），顺手把「还差哪几项」说出来
 * - done/total：复用页面已有的算法（方向页的 directionProgress），不另起一套口径
 *
 * hard：硬门禁。未全部通过时主操作禁用，必须显式点「仍要继续」才允许越过。
 * minRatio：比例门禁。完成度低于该比例时锁住，同样可显式豁免。
 * blocking：红线数。>0 时即使格子填满也不能前进——「填了」不等于「对」。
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
  blocking,
  hideCount = false,
}: {
  /** 本步的名字，如「① 选题」 */
  step: string
  items?: { label: string; ok: boolean }[]
  done?: number
  total?: number
  to: string
  /** 下一步的名字，如「② 方向」 */
  nextLabel: string
  /** 全部通过时显示的一句，默认一句通用的话 */
  note?: ReactNode
  /** 未全部通过时是否禁用前进，需显式豁免 */
  hard?: boolean
  /** 完成度低于该比例时禁用前进，需显式豁免（0–1） */
  minRatio?: number
  /** 红线数：填满也挡住，豁免后仍显示「已知有红线」 */
  blocking?: number
  /** 页头/右栏已经有主进度时，底部不再重复「N/M」；门禁仍按同一组数算 */
  hideCount?: boolean
}) {
  const passed = items ? items.filter((i) => i.ok).length : (done ?? 0)
  const all = items ? items.length : (total ?? 0)
  // 不传计数就是「纯导航」模式：③–⑧ 那种页面「有内容」不等于「写完了」，不装完成度
  const hasCount = !!items || typeof total === 'number'
  const filled = hasCount && all > 0 && passed === all
  const blockingCount = blocking ?? 0
  const blockedByIssues = blockingCount > 0
  const complete = filled && !blockedByIssues
  const missing = items ? items.filter((i) => !i.ok).map((i) => i.label) : []
  const [override, setOverride] = useState(false)

  const ratio = all > 0 ? passed / all : 1
  const belowRatio = minRatio != null && all > 0 && ratio < minRatio
  // 硬门禁：红线、全过要求、比例门槛，任一不满足且没显式豁免时锁住
  // 以前 hard 分支不看 override，点了「仍要继续」也不解锁，是个死按钮。
  const locked = ((blockedByIssues || (hard && !filled) || belowRatio) && !override)
  // 文案别喊「不能前进」（P1-A4）：门禁该锁就锁，但话要说成「建议先补」——
  // 作者看到「不能」只会去找绕过按钮，看到「建议」才会想想是不是真该补。
  const lockReason = blockedByIssues
    ? `先处理 ${blockingCount} 处红线 · 也可以先写着`
    : belowRatio
      ? `完成度 ${Math.round(ratio * 100)}% · 还没到 ${Math.round((minRatio ?? 0) * 100)}% 门槛`
      : `还差 ${all - passed} 项 · 建议先补，也可以直接去写`

  return (
    <div
      className={`rounded-2xl border p-4 transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
        complete ? 'border-brand/35 bg-brand/[0.05]' : 'border-line bg-surface'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-small font-medium">
            <span className={complete ? 'text-brand' : 'text-ink-soft/85'}>{complete ? '✓' : '○'}</span>
            <span className={complete ? 'text-brand' : 'text-ink'}>{step}</span>
            {hasCount && !hideCount && (
              <span className="text-small font-normal text-ink-soft/85">
                {passed}/{all}
              </span>
            )}
          </div>
          <div className="mt-1 text-small leading-relaxed text-ink-soft">
            {complete
              ? (note ?? '这一步该定的都定了，可以往下走。')
              : filled && blockedByIssues
                ? `${all} 项都填满了，但还有 ${blockingCount} 处红线要改——填了不等于对。`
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
              className="mt-1.5 inline-flex min-h-11 items-center text-small text-ink-soft underline decoration-line underline-offset-2 hover:text-ink"
            >
              {blockedByIssues ? '我知道有红线，仍要继续' : '我知道没填全，仍要继续'}
            </button>
          )}
          {!locked && override && !complete && (
            <div className="mt-1 text-small text-brand">
              {blockedByIssues ? '已豁免：红线还没处理，缺口与矛盾都记在体检里。' : '已豁免门禁：可以前进，缺口仍记在体检里。'}
            </div>
          )}
        </div>

        {complete ? (
          <Link
            to={to}
            className="inline-flex w-full shrink-0 items-center justify-center gap-1 rounded-lg bg-brand px-3 py-1.5 min-h-11 sm:min-h-0 text-small font-medium text-paper hover:opacity-90 sm:w-auto"
          >
            {`去${nextLabel}`}
            <span aria-hidden>→</span>
          </Link>
        ) : locked ? (
          <span
            aria-disabled="true"
            className="inline-flex w-full shrink-0 items-center justify-center gap-1 rounded-lg border border-line/60 px-3 py-1.5 min-h-11 sm:min-h-0 text-small font-medium text-ink-soft/50 sm:w-auto"
          >
            {lockReason}
          </span>
        ) : (
          <Link
            to={to}
            className="inline-flex w-full shrink-0 items-center justify-center gap-1 rounded-lg border border-line text-ink-soft hover:border-ink-soft/40 hover:text-ink px-3 py-1.5 min-h-11 sm:min-h-0 text-small font-medium transition-[color,background-color,border-color,box-shadow,transform,opacity] sm:w-auto"
          >
            {override && !complete ? `已豁免 · 去${nextLabel}` : hasCount ? `先去${nextLabel}看看` : `下一步 · ${nextLabel}`}
            <span aria-hidden>→</span>
          </Link>
        )}
      </div>
    </div>
  )
}
