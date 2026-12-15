import { useCallback, useEffect, useRef, useState } from 'react'
import { registerFlusher } from '../lib/flush'

/**
 * 行内草稿 + 防抖落库。
 * 外部数据变化时（dirty=false）会同步回来；正在打字时不会被覆盖。
 *
 * 关键点：卸载时不能只 clearTimeout。用户填完最后一个字立刻点「下一步」，
 * 350ms 的防抖还没到，组件已经没了，那一笔就永远丢了。所以卸载前必须主动 flush。
 */
export type DraftStatus = 'idle' | 'saving' | 'saved' | 'error'

export function useDraft<T>(row: T | undefined, save: (patch: Partial<T>) => Promise<unknown>) {
  const [draft, setDraft] = useState<T | undefined>(row)
  const [status, setStatus] = useState<DraftStatus>('idle')
  const [error, setError] = useState('')
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null)
  const dirty = useRef(false)
  const pending = useRef<Partial<T>>({})
  const timer = useRef<number | undefined>(undefined)
  const saveRef = useRef(save)

  // save 通常是行内箭头函数，每次渲染都换引用；用 ref 保证 flush 拿到最新的那个
  useEffect(() => {
    saveRef.current = save
  })

  useEffect(() => {
    if (row && !dirty.current) setDraft(row)
  }, [row])

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current)
    const changes = pending.current
    if (!Object.keys(changes).length) return
    pending.current = {}
    setStatus('saving')
    try {
      await saveRef.current(changes)
      dirty.current = false
      setError('')
      setStatus('saved')
      setLastSavedAt(Date.now())
    } catch (err) {
      // 失败就把改动放回队列，下一次输入或关页时会再试，不能悄无声息地吞掉
      pending.current = { ...changes, ...pending.current }
      setStatus('error')
      setError(err instanceof Error ? err.message : '保存失败')
      throw err
    }
  }, [])

  useEffect(() => {
    const off = registerFlusher(() => flush().catch(() => {}))
    return () => {
      off()
      void flush().catch(() => {})
    }
  }, [flush])

  const patch = (p: Partial<T>) => {
    setDraft((d) => (d ? { ...d, ...p } : d))
    pending.current = { ...pending.current, ...p }
    dirty.current = true
    setStatus((s) => (s === 'saved' ? 'idle' : s))
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      void flush().catch(() => {})
    }, 350)
  }

  /** 给 UI 的“重试”：错误已经写进 status，这里只负责再推一次 */
  const retry = useCallback(() => {
    void flush().catch(() => {})
  }, [flush])

  return { draft, patch, flush, status, error, lastSavedAt, retry }
}