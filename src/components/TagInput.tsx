import { useState } from 'react'
import { Badge } from './ui'

export function TagInput({
  value,
  onChange,
  placeholder = '回车添加',
  suggestions = [],
  max,
}: {
  value: string[]
  onChange: (next: string[]) => void
  placeholder?: string
  suggestions?: readonly string[]
  max?: number
}) {
  const [input, setInput] = useState('')

  const commit = (raw: string) => {
    const text = raw.trim()
    if (!text) return
    if (value.includes(text)) return
    if (max && value.length >= max) return
    onChange([...value, text])
    setInput('')
  }

  const remove = (tag: string) => onChange(value.filter((t) => t !== tag))

  const left = suggestions.filter((s) => !value.includes(s)).slice(0, 12)

  return (
    <div className="rounded-lg border border-line bg-surface px-2 py-1.5 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/10">
      <div className="flex flex-wrap items-center gap-1.5">
        {value.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded-md bg-brand/10 px-1.5 py-0.5 text-[11px] font-medium text-brand"
          >
            {tag}
            <button
              type="button"
              onClick={() => remove(tag)}
              className="text-brand/60 transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:text-brand"
              aria-label={`删除 ${tag}`}
            >
              ×
            </button>
          </span>
        ))}
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault()
              commit(input)
            } else if (e.key === 'Backspace' && !input && value.length) {
              onChange(value.slice(0, -1))
            }
          }}
          onBlur={() => commit(input)}
          placeholder={value.length ? '' : placeholder}
          className="min-w-[80px] flex-1 border-0 bg-transparent py-0.5 text-xs outline-none placeholder:text-ink-soft/85"
        />
      </div>
      {left.length > 0 && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1 border-t border-line/70 pt-1.5">
          <span className="text-[10px] text-ink-soft/85">常用</span>
          {left.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => commit(s)}
              className="tap active:bg-paper-deep inline-flex h-6 items-center rounded-md px-1.5 text-[10px] text-ink-soft transition-[color,background-color,border-color,box-shadow,transform,opacity] hover-solid hover:text-ink"
            >
              {s}
            </button>
          ))}
        </div>
      )}
      {max && (
        <div className="mt-1 text-right text-[10px] text-ink-soft/85">
          {value.length} / {max}
        </div>
      )}
    </div>
  )
}

export function TagPreview({ value }: { value: string[] }) {
  if (!value.length) return <span className="text-ink-soft/85">—</span>
  return (
    <span className="flex flex-wrap gap-1">
      {value.map((t) => (
        <Badge key={t}>{t}</Badge>
      ))}
    </span>
  )
}
