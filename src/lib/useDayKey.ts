/**
 * 「今天是哪天」的响应式版本（跨零点联动，2026-12-20 补）。
 *
 * 背景：`todayStr()` 是调用时求值，`useLiveQuery` 的依赖里没有它，
 * 于是「今日字数」这类数字只在页面被别的 state 重渲时才可能刷新。
 * 正文页原来自己写了一个 1 分钟定时器（E-8），但顶栏 / 运营页没有，
 * 熬夜跨零点时正文底栏归零了、顶栏还挂着昨天的一大笔 —— 同一个数两个答案。
 *
 * 现在统一走这里：谁要显示「今日 X」，就把返回的 dayKey 放进 useLiveQuery 依赖。
 * 30 秒看一次足够（跨零点晚 30 秒归零不算问题），也别为它开更密的定时器。
 */
import { useEffect, useState } from 'react'
import { todayStr } from './ops'

export function useDayKey(interval = 30_000): string {
  const [day, setDay] = useState(() => todayStr())
  useEffect(() => {
    if (interval <= 0) return
    const t = window.setInterval(() => {
      const d = todayStr()
      // 只在真的跨天时换引用，否则每 30 秒白白重算一轮 useLiveQuery
      setDay((prev) => (prev === d ? prev : d))
    }, interval)
    return () => window.clearInterval(t)
  }, [interval])
  return day
}