import { useEffect, useState } from 'react'
import { loadRole } from './permission'
import type { MemberRole } from '../db/types'

/**
 * 当前生效身份 = 本机自切 ∩ 服务端角色上限。
 *
 * 为什么不是直接 useState(loadRole)：服务端角色是异步拉下来的，
 * 拉到后会派发 nf:role；这里订阅它（以及跨窗口的 storage、切回窗口的 focus），
 * 让所有页面的写保护跟着变，而不是停在进页面那一刻的旧值。
 */
export function useRole(): MemberRole {
  const [role, setRole] = useState<MemberRole>(() => loadRole())
  useEffect(() => {
    const sync = () => setRole(loadRole())
    window.addEventListener('nf:role', sync)
    window.addEventListener('storage', sync)
    window.addEventListener('focus', sync)
    return () => {
      window.removeEventListener('nf:role', sync)
      window.removeEventListener('storage', sync)
      window.removeEventListener('focus', sync)
    }
  }, [])
  return role
}
