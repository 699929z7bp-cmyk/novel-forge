/**
 * 通用「取素材」折叠条：挂在任意一张可写卡片底部（人物卡、卷卡…）。
 *
 * 和设定页那一条是同一个思路：目标由卡片自己跟踪（点过哪一格就插哪一格），本组件不猜。
 * 差别只在于：这里的目标形状是 RowFieldAside（key / label / insert），
 * 插入函数由 EntityList 提供，本组件不碰 DOM —— 少一个知道 DOM 细节的人。
 *
 * 文案一律不用「展开 / 收起」做可访问名：页面里已经有一堆同名按钮，
 * 重名会把别处的用例和读屏都带偏（设定页当年就是这么栽的）。
 */
import { useState } from 'react'
import { MaterialPicker } from './MaterialPicker'
import { toast } from '../lib/toast'
import type { RowFieldAside } from './EntityList'

export function RowMaterial({
  projectId,
  readOnly,
  target,
  testid = 'rowmat',
}: {
  projectId: number
  readOnly: boolean
  /** 卡片当前跟踪到的那一格；undefined = 作者还没点过任何字段 */
  target?: RowFieldAside
  testid?: string
}) {
  const [open, setOpen] = useState(false)
  const label = target?.label ?? ''

  const insert = (block: string) => {
    if (!target) {
      toast('先点一下要填的那一格，再取素材')
      return
    }
    if (!target.insert(block)) {
      // 短字段（姓名 / 性格这种单行格）收不下整条素材：说清该点哪一格，别让它静默失败
      toast('这一格收不下整条素材，换能写多行的格子（背景小传 / 弧光）再试', 'error')
    }
  }

  return (
    <div data-nf-field-keep="1" data-target-key={target?.key ?? ''} className="rounded-xl border border-line bg-surface">
      <button
        type="button"
        aria-label="取素材"
        data-open={open ? '1' : '0'}
        data-testid={`${testid}-toggle`}
        onClick={() => setOpen((v) => !v)}
        className="min-h-7 flex w-full items-center gap-2 px-3 py-2 text-left"
      >
        <span className="text-small font-medium text-ink">取素材</span>
        <span className="min-w-0 flex-1 truncate text-micro text-ink-soft">
          {label ? `插到「${label}」末尾` : readOnly ? '只读' : '先点一下要填的那一格'}
        </span>
        <span className="shrink-0 text-micro text-ink-soft">{open ? '收起' : '展开'}</span>
      </button>

      {open && (
        <div className="max-h-80 overflow-y-auto border-t border-line/70 px-3 py-2.5">
          {readOnly ? (
            <p className="text-small text-ink-soft">当前身份只能看：能搜、能复制，不能往人物卡里写。</p>
          ) : (
            <MaterialPicker
              projectId={projectId}
              testid={testid}
              note={label ? `→ ${label}` : '先点一格再插'}
              onInsert={insert}
            />
          )}
        </div>
      )}
    </div>
  )
}
