import { useEffect, useRef, useState } from 'react'

/**
 * 行内草稿 + 防抖落库。
 * 外部数据变化时（dirty=false）会同步回来；正在打字时不会被覆盖。
 */
export function useDraft<T>(row: T | undefined, save: (patch: Partial<T>) => Promise<unknown>) {
  const [draft, setDraft] = useState<T | undefined>(row)
  const dirty = useRef(false)
  const pending = useRef<Partial<T>>({})
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (row && !dirty.current) setDraft(row)
  }, [row])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const patch = (p: Partial<T>) => {
    setDraft((d) => (d ? { ...d, ...p } : d))
    pending.current = { ...pending.current, ...p }
    dirty.current = true
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(async () => {
      const changes = pending.current
      pending.current = {}
      await save(changes)
      dirty.current = false
    }, 350)
  }

  return { draft, patch }
}
