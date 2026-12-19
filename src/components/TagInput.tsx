import { useRef, useState } from 'react'
import { Badge } from './ui'
import { toast } from '../lib/toast'

/**
 * 标签输入。
 * 三个坑都在这儿收口：
 * 1. 中文输入法组词时按回车，不能把拼音当成标签提交（isComposing / 229）
 * 2. 单个标签要有长度上限，否则一篇 500 字的「标签」能把 Hero 撑到 300px 高
 * 3. 满额后不能静默拒绝，placeholder 也要继续告诉用户为什么加不进去
 */
export function TagInput({
  value,
  onChange,
  placeholder = '回车添加',
  suggestions = [],
  max,
  maxTagLength = 12,
  disabled = false,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
  'aria-labelledby': ariaLabelledBy,
}: {
  value: string[]
  onChange: (next: string[]) => void
  placeholder?: string
  suggestions?: readonly string[]
  max?: number
  /** 单个标签的最大字数，默认 12 */
  maxTagLength?: number
  /** 只读身份：不能加也不能删；仍然是可选中复制的一段文字 */
  disabled?: boolean
  /** 由 Field 注入：错误时让输入框本身带上 aria-invalid / aria-describedby */
  'aria-invalid'?: boolean
  'aria-describedby'?: string
  'aria-labelledby'?: string
}) {
  const [input, setInput] = useState('')
  const composing = useRef(false)
  const atMax = !!max && value.length >= max

  const commit = (raw: string) => {
    if (disabled) return
    // 中文逗号、顿号、分号都当分隔符：用户不会为了加标签先切英文输入法
    const parts = raw
      .split(/[,，、;；\n]/)
      .map((t) => t.trim().replace(/\s+/g, ' '))
      .filter(Boolean)
    if (!parts.length) return

    const next = [...value]
    let full = false
    let truncated = false
    let duplicate = false

    for (const part of parts) {
      const text = part.length > maxTagLength ? part.slice(0, maxTagLength) : part
      if (text.length < part.length) truncated = true
      if (next.includes(text)) {
        duplicate = true
        continue
      }
      if (max && next.length >= max) {
        full = true
        break
      }
      next.push(text)
    }

    if (next.length !== value.length) onChange(next)
    setInput('')

    if (full) toast(`最多 ${max} 个标签，先删一个再加`, 'info')
    else if (truncated) toast(`单个标签最多 ${maxTagLength} 字，已截断`, 'info')
    else if (duplicate && next.length === value.length) toast('这个标签已经有了', 'info')
  }

  const remove = (tag: string) => {
    if (disabled) return
    onChange(value.filter((t) => t !== tag))
  }

  const left = suggestions.filter((s) => !value.includes(s)).slice(0, 12)

  return (
    <div className="ctl rounded-lg px-2 py-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {value.map((tag) => (
          <span
            key={tag}
            className="inline-flex max-w-full items-center gap-1 rounded-md bg-brand/10 px-1.5 py-0.5 text-small font-medium text-brand"
          >
            <span className="truncate">{tag}</span>
            {!disabled && (
              <button
                type="button"
                onClick={() => remove(tag)}
                className="tap -my-1 -mr-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-brand/60 sm:h-6 sm:w-6 transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:bg-brand/10 hover:text-brand"
                aria-label={`删除 ${tag}`}
              >
                ×
              </button>
            )}
          </span>
        ))}
        <input
          value={input}
          onChange={(e) => {
            // 输入法结束后再敲字，onChange 的 isComposing 是 false：顺手把状态复位
            if (!(e.nativeEvent as InputEvent).isComposing) composing.current = false
            setInput(e.target.value)
          }}
          onCompositionStart={() => {
            composing.current = true
          }}
          onCompositionEnd={() => {
            composing.current = false
          }}
          onKeyDown={(e) => {
            // 组词中按回车是「选字」，不是「提交标签」；Safari 的 keyCode 是 229。
            // 这里只认事件本身，不认 ref：ref 一旦卡在 true，后面正常回车就全被吞了。
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            composing.current = false
            if (e.key === 'Enter' || e.key === ',' || e.key === '，') {
              e.preventDefault()
              commit(input)
            } else if (e.key === 'Backspace' && !input && value.length) {
              onChange(value.slice(0, -1))
            }
          }}
          onBlur={() => {
            if (!composing.current) commit(input)
          }}
          placeholder={disabled ? '' : atMax ? `最多 ${max} 个，先删一个` : value.length ? '继续添加…' : placeholder}
          aria-label={ariaLabelledBy ? undefined : '添加标签'}
          aria-labelledby={ariaLabelledBy}
          aria-invalid={ariaInvalid}
          aria-describedby={ariaDescribedBy}
          disabled={disabled}
          className="min-h-11 min-w-[80px] flex-1 border-0 bg-transparent py-2 text-small sm:min-h-0 sm:py-0.5 outline-none placeholder:text-ink-soft/85 disabled:cursor-default"
        />
      </div>
      {!disabled && left.length > 0 && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1 border-t border-line/70 pt-1.5">
          <span className="text-small text-ink-soft/85">常用</span>
          {left.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => commit(s)}
              className="tap active:bg-paper-deep inline-flex h-11 items-center rounded-md px-2 text-small text-ink-soft transition-[color,background-color,border-color,box-shadow,transform,opacity] hover-solid hover:text-ink sm:h-8"
            >
              {s}
            </button>
          ))}
        </div>
      )}
      {max && (
        <div className={`mt-1 text-right text-small ${atMax ? 'text-brand' : 'text-ink-soft/85'}`}>
          {value.length} / {max}
          {atMax ? ' · 已满' : ''}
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