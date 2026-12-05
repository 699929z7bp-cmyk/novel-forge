import { useEffect, useState } from 'react'

/**
 * 断点判断用 JS，而不是 CSS 的 hidden：
 * 正文页有两套结构（桌面双栏 / 手机单栏），用 CSS 藏一套的话
 * 两个 Editor 会同时挂载、同时注册 flush、同时往同一章写——那是数据事故，不是样式问题。
 */
export function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(() =>
    typeof window === 'undefined' ? false : window.matchMedia(query).matches,
  )
  useEffect(() => {
    const mq = window.matchMedia(query)
    const onChange = () => setMatch(mq.matches)
    setMatch(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [query])
  return match
}

/** 桌面布局断点：和 Tailwind 里的 min-[880px] 保持一致 */
export const useWideLayout = () => useMediaQuery('(min-width: 880px)')
