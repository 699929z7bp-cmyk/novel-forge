import { useEffect, useMemo, useState } from 'react'
import { Dialog } from './Dialog'
import { Btn, Input } from './ui'
import { applyFixes, suggestUnit, summarizeFixes, type FixKind } from '../lib/settingFix'
import type { ID } from '../db/types'
import { toast } from '../lib/toast'

/**
 * 自检「一键修复」面板（U-4）。
 *
 * 为什么要有这一层而不是「点一下直接改完」：
 *   四类里有两类（单位、释放卷）机器不可能知道答案，硬猜等于替作者编设定。
 *   所以面板把「要改哪几类 + 需要你给的那个值」摆在一起，勾选后一次落地。
 * 每条修复都写历史，并给一个「撤销」。
 */
export function SettingFixDialog({
  projectId,
  items,
  volumeCount,
  onClose,
  onDone,
}: {
  projectId: ID
  items: { kind: string; table: string; id?: ID }[]
  volumeCount: number
  onClose: () => void
  onDone: () => void
}) {
  const options = useMemo(() => summarizeFixes(items), [items])
  const [kinds, setKinds] = useState<FixKind[]>(() => options.map((o) => o.kind))
  const [unit, setUnit] = useState('')
  const [volume, setVolume] = useState('1')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    suggestUnit(projectId)
      .then((u) => {
        if (alive && u) setUnit((cur) => cur || u)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [projectId])

  const toggle = (k: FixKind) => {
    setKinds((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]))
  }

  const total = options.filter((o) => kinds.includes(o.kind)).reduce((n, o) => n + o.count, 0)
  const needUnit = kinds.includes('unit') && !unit.trim()
  const needVolume = kinds.includes('volume') && !(Number(volume) >= 1)
  const canRun = total > 0 && !needUnit && !needVolume && !busy

  const run = async () => {
    setBusy(true)
    try {
      const res = await applyFixes(items, {
        kinds,
        unit,
        volume: Number(volume),
        volumeCount: volumeCount || undefined,
      })
      onDone()
      onClose()
      if (res.changed) {
        toast(res.note, 'ok', {
          label: '撤销',
          run: () => {
            void res.undo().then((n) => toast(n ? `已退回 ${n} 条` : '没东西可退'))
          },
        })
      } else {
        toast(res.note)
      }
    } catch {
      toast('修复没跑完，已改的都能在「历史」里退回去', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog onClose={onClose} label="一键修复自检问题">
      <div
        data-testid="nf-fix-panel"
        className="max-h-[calc(100vh-2rem)] w-[min(94vw,520px)] overflow-y-auto rounded-2xl border border-line bg-surface p-5 shadow-[var(--shadow-card)]"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-base font-semibold text-ink">一键修复</div>
            <p className="mt-1 text-small leading-relaxed text-ink-soft">
              只改下面这几类「机器知道该改成什么」的问题；每一处都会留一版历史，可以整体撤销。
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="关闭修复面板"
            className="shrink-0 rounded-lg border border-line px-2 py-1 text-small text-ink-soft hover:bg-paper-deep"
          >
            ✕
          </button>
        </div>

        {options.length === 0 ? (
          <p className="mt-4 text-small text-ink-soft">现在没有可一键修复的条目。剩下的都得你自己拿主意。</p>
        ) : (
          <div className="mt-4 space-y-2">
            {options.map((o) => {
              const on = kinds.includes(o.kind)
              return (
                <div key={o.kind} className="rounded-xl border border-line p-2.5">
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => toggle(o.kind)}
                      data-testid={`nf-fix-kind-${o.kind}`}
                      className="mt-0.5"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="text-small font-medium text-ink">{o.label}</span>
                        <span className="text-small tabular-nums text-ink-soft">{o.count} 条</span>
                      </span>
                      <span className="mt-0.5 block text-small leading-relaxed text-ink-soft">{o.how}</span>
                    </span>
                  </label>
                  {on && o.needs === 'unit' && (
                    <div className="mt-2 flex items-center gap-2 pl-6">
                      <span className="text-small text-ink-soft">单位</span>
                      <Input
                        value={unit}
                        onChange={(e) => setUnit(e.target.value)}
                        placeholder="比如 里 / 个 / 天"
                        aria-label="统一填写的单位"
                        data-testid="nf-fix-unit"
                        className="w-32"
                      />
                    </div>
                  )}
                  {on && o.needs === 'volume' && (
                    <div className="mt-2 flex items-center gap-2 pl-6">
                      <span className="text-small text-ink-soft">算第几卷释放</span>
                      <Input
                        type="number"
                        min={1}
                        max={volumeCount || undefined}
                        value={volume}
                        onChange={(e) => setVolume(e.target.value)}
                        aria-label="统一填写的释放卷"
                        data-testid="nf-fix-volume"
                        className="w-20"
                      />
                      <span className="text-small text-ink-soft">卷{volumeCount ? `（全书 ${volumeCount} 卷）` : '（还没分卷）'}</span>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        <div className="mt-5 flex items-center justify-between gap-2">
          <span className="text-small text-ink-soft">
            {needUnit ? '先填一个单位' : needVolume ? '先填第几卷' : `将改动 ${total} 条`}
          </span>
          <div className="flex gap-2">
            <Btn variant="ghost" onClick={onClose}>
              取消
            </Btn>
            <Btn variant="primary" onClick={run} disabled={!canRun} data-testid="nf-fix-run">
              {busy ? '修复中…' : '修复'}
            </Btn>
          </div>
        </div>
      </div>
    </Dialog>
  )
}
