import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

/**
 * 阶段收口条：每条流水线走完，给一个明确的「下一步」。
 * 之前每页填完都得回左侧栏点下一步，九步像是九个互不相干的表单。
 *
 * 完成度有两种传法：
 * - items：页面自己知道缺口是什么（选题、验证），顺手把「还差哪几项」说出来
 * - done/total：复用页面已有的算法（方向页的 directionProgress），不另起一套口径
 */
export function NextStepBar({
  step,
  items,
  done,
  total,
  to,
  nextLabel,
  note,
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
}) {
  const passed = items ? items.filter((i) => i.ok).length : (done ?? 0)
  const all = items ? items.length : (total ?? 0)
  // 不传计数就是「纯导航」模式：④–⑨ 那种页面「有内容」不等于「写完了」，不装完成度
  const hasCount = !!items || typeof total === 'number'
  const complete = hasCount && all > 0 && passed === all
  const missing = items ? items.filter((i) => !i.ok).map((i) => i.label) : []

  return (
    <div
      className={`rounded-2xl border p-4 transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
        complete ? 'border-brand/35 bg-brand/[0.05]' : 'border-line bg-surface'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-medium">
            <span className={complete ? 'text-brand' : 'text-ink-soft/85'}>{complete ? '✓' : '○'}</span>
            <span className={complete ? 'text-brand' : 'text-ink'}>{step}</span>
            {hasCount && (
              <span className="text-[10px] font-normal text-ink-soft/85">
                {passed}/{all}
              </span>
            )}
          </div>
          <div className="mt-1 text-[11px] leading-relaxed text-ink-soft">
            {complete
              ? (note ?? '这一步该定的都定了，可以往下走。')
              : missing.length > 0
                ? `还差：${missing.slice(0, 3).join('、')}${missing.length > 3 ? ` 等 ${missing.length} 项` : ''}`
                : hasCount
                  ? `还有 ${all - passed} 项没填完，先往下走也行，回头补。`
                  : (note ?? '先往下走也行，回头补。')}
          </div>
        </div>

        <Link
          to={to}
          className={`inline-flex w-full shrink-0 items-center justify-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-medium transition-[color,background-color,border-color,box-shadow,transform,opacity] sm:w-auto ${
            complete
              ? 'bg-brand text-paper hover:opacity-90'
              : 'border border-line text-ink-soft hover:border-ink-soft/40 hover:text-ink'
          }`}
        >
          {complete ? `去${nextLabel}` : hasCount ? `先去${nextLabel}看看` : `下一步 · ${nextLabel}`}
          <span aria-hidden>→</span>
        </Link>
      </div>
    </div>
  )
}
