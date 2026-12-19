/**
 * 细纲历史版本抽屉（P3-1 的展示层，从 ChapterPlanPage 拆出，P3-2）。
 * 纯展示 + 回调：状态留在页面里，组件只管渲染和把点击回传，便于独立维护。
 */
import { Dialog } from './Dialog'
import type { SnapshotRow, ID } from '../db/types'

export function PlanHistoryDrawer({
  chapterIndex,
  snaps,
  readOnly,
  confirmSnapId,
  onClose,
  onSaveVersion,
  onConfirm,
  onRestore,
}: {
  chapterIndex: number | '?'
  snaps: SnapshotRow[]
  readOnly: boolean
  confirmSnapId: ID | null
  onClose: () => void
  onSaveVersion: () => void
  onConfirm: (id: ID) => void
  onRestore: (snap: SnapshotRow) => void
}) {
  return (
    <Dialog
      onClose={onClose}
      label="细纲历史版本"
      mode="bottom"
      panelClassName="max-h-[72vh] w-full overflow-y-auto rounded-t-2xl border-t border-line bg-surface pb-3 shadow-2xl thin-scroll sm:mx-auto sm:mb-8 sm:max-w-lg sm:rounded-2xl sm:border"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-4 py-2.5">
        <span className="text-body font-medium">第 {chapterIndex} 章 · 细纲历史</span>
        <div className="flex items-center gap-1">
          {!readOnly && (
            <button
              onClick={onSaveVersion}
              className="rounded-md border border-line/70 px-2 py-0.5 text-small text-ink-soft transition-colors hover:border-brand/40 hover:text-brand"
            >
              存一版
            </button>
          )}
          <button
            onClick={onClose}
            className="rounded-md px-2 py-0.5 text-small text-ink-soft hover:bg-paper-deep hover:text-ink"
          >
            收起
          </button>
        </div>
      </div>
      {snaps.length === 0 ? (
        <p className="px-4 py-7 text-center text-small leading-relaxed text-ink-soft/85">
          还没有留过细纲版本。点开历史时会自动留一版当前状态，之后每次改动都能在这里回头。
        </p>
      ) : (
        <ul className="divide-y divide-line/60">
          {snaps.map((s, i) => (
            <li key={s.id} className="px-4 py-2.5">
              <div className="flex items-baseline gap-2 text-small">
                <span className="shrink-0 tabular-nums text-ink">
                  {new Date(s.at).toLocaleString('zh-CN', {
                    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
                  })}
                </span>
                <span className="min-w-0 truncate text-small text-ink-soft/85">{s.reason}</span>
                {i === 0 && <span className="shrink-0 rounded bg-brand/10 px-1 text-micro text-brand">最近</span>}
              </div>
              <p className="mt-1 line-clamp-2 text-small leading-relaxed text-ink-soft/85">
                {s.plan?.goal || s.plan?.title || '（空）'}
              </p>
              <div className="mt-1.5 flex items-center justify-end gap-2">
                {confirmSnapId === s.id && <span className="text-small text-danger-ink/80">当前版会先存下</span>}
                {!readOnly && (
                  <button
                    onClick={() => (confirmSnapId === s.id ? void onRestore(s) : onConfirm(s.id!))}
                    className={`rounded-md px-2 py-0.5 text-small transition-colors ${
                      confirmSnapId === s.id
                        ? 'bg-danger-solid text-white'
                        : 'border border-line/70 text-ink-soft hover:border-brand/40 hover:text-brand'
                    }`}
                  >
                    {confirmSnapId === s.id ? '确认恢复' : '恢复这一版'}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  )
}
