import { useState } from 'react'
import type { CharacterRow, ID } from '../db/types'
import { useEscClose } from '../lib/useEscClose'

export function CharacterPicker({
  characters,
  value,
  onChange,
}: {
  characters: CharacterRow[]
  value: ID[]
  onChange: (next: ID[]) => void
}) {
  const [open, setOpen] = useState(false)
  useEscClose(open, () => setOpen(false))
  // 老行可能没有 characterIds（字段是后加的）：一律当空数组，别让一个格子崩掉整张表
  const picked = value ?? []
  const selected = characters.filter((c) => c.id != null && picked.includes(c.id))

  const toggle = (id: ID) => {
    onChange(picked.includes(id) ? picked.filter((v) => v !== id) : [...picked, id])
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`flex min-h-[30px] w-full items-center gap-1 rounded-md border px-1.5 py-1 text-left text-[11px] transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
          selected.length ? 'border-line bg-surface text-ink' : 'border-dashed border-line bg-surface text-ink-soft/85'
        } hover:border-ink-soft/40`}
      >
        {selected.length === 0 ? (
          <span>+ 选人物</span>
        ) : (
          <span className="flex flex-wrap gap-1">
            {selected.map((c) => (
              <span key={c.id} className="rounded-md bg-paper-deep px-1 text-[10px] text-ink-soft">
                {c.name}
              </span>
            ))}
          </span>
        )}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-full z-20 mt-1 max-h-56 w-52 overflow-auto rounded-lg border border-line bg-surface p-1 shadow-lg thin-scroll">
            {characters.length === 0 && (
              <div className="px-2 py-1.5 text-[11px] text-ink-soft">先去「设定 → 人物」建人物</div>
            )}
            {characters.map((c) => (
              <label
                key={c.id}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[11px] hover-row"
              >
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 accent-[#0f6b62]"
                  checked={c.id != null && value.includes(c.id)}
                  onChange={() => c.id != null && toggle(c.id)}
                />
                <span className="truncate">{c.name || '未命名'}</span>
                <span className="ml-auto shrink-0 text-[10px] text-ink-soft/85">{c.role}</span>
              </label>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
