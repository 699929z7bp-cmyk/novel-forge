import type { CharacterRow, ID } from '../db/types'
import { Checkbox } from './ui'
import { Popover } from './Popover'

/**
 * 章节里挑出场人物。原来自己铺一层全屏透明 div 挡点击，
 * 现在跟主题菜单、导出菜单共用 Popover 的关闭逻辑。
 */
export function CharacterPicker({
  characters,
  value,
  onChange,
  label,
  readOnly = false,
}: {
  characters: CharacterRow[]
  value: ID[]
  onChange: (next: ID[]) => void
  /** 表格里一行一个，光念「+ 选人物」不知道是哪一章 */
  label?: string
  /** 只读态：回退静态文本，不挂选择弹层 */
  readOnly?: boolean
}) {
  // 老行可能没有 characterIds（字段是后加的）：一律当空数组，别让一个格子崩掉整张表
  const picked = value ?? []
  const selected = characters.filter((c) => c.id != null && picked.includes(c.id))
  // 存着已删人物的 id：「选了 3 个只显示 2 个」必须自己说出来（B3 / C-P0-3）
  const danglingIds = picked.filter((id) => !characters.some((c) => c.id === id))

  if (readOnly) {
    return (
      <div
        aria-label={label}
        className="flex min-h-[30px] w-full items-center gap-1 rounded-md border border-line/60 bg-surface px-1.5 py-1 text-left text-small text-ink-soft/85"
      >
        {selected.length === 0 ? '未选' : selected.map((c) => c.name).join('、')}
        {danglingIds.length > 0 && (
          <span className="ml-1 text-warn-ink-soft" title="这些人已删：名单里只剩 id">
            （失效 {danglingIds.length}）
          </span>
        )}
      </div>
    )
  }

  const toggle = (id: ID) => {
    onChange(picked.includes(id) ? picked.filter((v) => v !== id) : [...picked, id])
  }

  return (
    <Popover
      align="left"
      panelRole="group"
      label="出场人物"
      panelClassName="max-h-56 w-52 overflow-auto p-1 thin-scroll"
      trigger={({ open, toggle: openUp }) => (
        <button
          type="button"
          onClick={openUp}
          aria-expanded={open}
          aria-label={label ? `${label}：${selected.length ? selected.map((c) => c.name).join('、') : '未选'}` : undefined}
          className={`flex min-h-[30px] w-full items-center gap-1 rounded-md border px-1.5 py-1 text-left text-small transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
            selected.length
              ? 'border-line bg-surface text-ink'
              : 'border-dashed border-line bg-surface text-ink-soft/85'
          } hover:border-ink-soft/40`}
        >
          {selected.length === 0 ? (
            <span>+ 选人物</span>
          ) : (
            <span className="flex flex-nowrap items-center gap-1 overflow-hidden">
              {selected.slice(0, 2).map((c) => (
                <span key={c.id} className="whitespace-nowrap rounded-md bg-paper-deep px-1 text-small text-ink-soft">
                  {c.name}
                </span>
              ))}
              {selected.length > 2 && (
                <span className="shrink-0 rounded-md bg-paper-deep px-1 text-small text-ink-soft">
                  +{selected.length - 2}
                </span>
              )}
              {danglingIds.length > 0 && (
                <span
                  className="shrink-0 rounded-md bg-warn-bg px-1 text-small text-warn-ink-soft"
                  title="名单里存着已删人物的 id：重选一次就清掉了"
                >
                  失效 {danglingIds.length}
                </span>
              )}
            </span>
          )}
        </button>
      )}
    >
      {() => (
        <>
          {characters.length === 0 && (
            <div className="px-2 py-1.5 text-small text-ink-soft">先去「人物谱系」建人物</div>
          )}
          {characters.map((c) => (
            <label
              key={c.id}
              className="hover-row flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-small"
            >
              <Checkbox
                size="sm"
                checked={c.id != null && picked.includes(c.id)}
                onChange={() => c.id != null && toggle(c.id)}
              />
              <span className="truncate">{c.name || '未命名'}</span>
              <span className="ml-auto shrink-0 text-small text-ink-soft/85">{c.role}</span>
            </label>
          ))}
        </>
      )}
    </Popover>
  )
}
