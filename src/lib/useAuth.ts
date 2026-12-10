import { useEffect, useState } from 'react'
import { lastUsername, readSettings } from './sync'

/** 登录态轻量订阅：token 被清掉或重新登录后，靠 nf:auth 事件刷新所有 useAuth 实例 */
export function useAuth() {
  const [, force] = useState(0)
  useEffect(() => {
    const on = () => force((n) => n + 1)
    window.addEventListener('nf:auth', on)
    return () => window.removeEventListener('nf:auth', on)
  }, [])
  const signed = !!readSettings()
  return { signed, who: lastUsername() }
}

/** 登录态变化后通知所有 useAuth 实例刷新（退出 / 重新登录后调一次） */
export function notifyAuthChanged() {
  window.dispatchEvent(new Event('nf:auth'))
}
