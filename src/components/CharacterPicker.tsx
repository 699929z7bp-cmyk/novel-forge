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
}: {
  characters: CharacterRow[]
  value: ID[]
  onChange: (next: ID[]) => void
}) {
  // 老行可能没有 characterIds（字段是后加的）：一律当空数组，别让一个格子崩掉整张表
  const picked = value ?? []
  const selected = characters.filter((c) => c.id != null && picked.includes(c.id))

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
          className={`flex min-h-[30px] w-full items-center gap-1 rounded-md border px-1.5 py-1 text-left text-[11px] transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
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
                <span key={c.id} className="whitespace-nowrap rounded-md bg-paper-deep px-1 text-[10px] text-ink-soft">
                  {c.name}
                </span>
              ))}
              {selected.length > 2 && (
                <span className="shrink-0 rounded-md bg-paper-deep px-1 text-[10px] text-ink-soft">
                  +{selected.length - 2}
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
            <div className="px-2 py-1.5 text-[11px] text-ink-soft">先去「设定 → 人物」建人物</div>
          )}
          {characters.map((c) => (
            <label
              key={c.id}
              className="hover-row flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[11px]"
            >
              <Checkbox
                size="sm"
                checked={c.id != null && picked.includes(c.id)}
                onChange={() => c.id != null && toggle(c.id)}
              />
              <span className="truncate">{c.name || '未命名'}</span>
              <span className="ml-auto shrink-0 text-[10px] text-ink-soft/85">{c.role}</span>
            </label>
          ))}
        </>
      )}
    </Popover>
  )
}
