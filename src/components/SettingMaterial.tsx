/**
 * 设定页的「取素材」折叠条。
 *
 * 设定页七栏里最缺的是**具体料**：「地理」那格要写气候、地形、山脉走向，「经济」要写货币与物价，
 * 光靠 AI 生成容易空；而内置库里地理 / 城市 / 朝代 / 服饰 / 医药这类条目一大片。
 *
 * 所以这里只做一件事：选一条素材，追加进「刚才点过的那个字段」末尾。
 * 目标字段由 SettingWorkbench 跟踪（点过哪个就插哪个），本组件不猜 ——
 * 猜第一个 textarea 会插错格，插错比插不进去更烦。
 */
import { useState } from 'react'
import { MaterialPicker } from './MaterialPicker'

export function SettingMaterial({
  projectId,
  readOnly,
  targetLabel,
  onInsert,
}: {
  projectId: number
  readOnly: boolean
  /** 当前要插进去的字段中文名；null = 还没点过任何字段 */
  targetLabel: string | null
  onInsert: (block: string) => void
}) {
  const [open, setOpen] = useState(false)

  return (
    <div data-nf-field-keep="1" className="rounded-xl border border-line bg-surface">
      <button
        type="button"
        aria-label="取素材"
        aria-expanded={open}
        data-testid="set-mat-toggle"
        onClick={() => setOpen((v) => !v)}
        className="min-h-7 flex w-full items-center gap-2 px-3 py-2 text-left"
      >
        <span className="text-small font-medium text-ink">取素材</span>
        <span className="min-w-0 flex-1 truncate text-micro text-ink-soft">
          {targetLabel ? `插到「${targetLabel}」末尾` : readOnly ? '只读' : '先点一下要填的那一格'}
        </span>
        <span className="shrink-0 text-micro text-ink-soft">{open ? '收起' : '展开'}</span>
      </button>

      {open && (
          <div className="max-h-80 overflow-y-auto border-t border-line/70 px-3 py-2.5">
          {readOnly ? (
            <p className="text-small text-ink-soft">当前身份只能看：能搜、能复制，不能往设定里写。</p>
          ) : (
            <MaterialPicker
              projectId={projectId}
              testid="setmat"
              note={targetLabel ? `→ ${targetLabel}` : '先点一格再插'}
              onInsert={(block) => onInsert(block)}
            />
          )}
        </div>
      )}
    </div>
  )
}
