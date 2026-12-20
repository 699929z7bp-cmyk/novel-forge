import { useEffect } from 'react'

const MAP: Record<string, string> = {
  Control: 'control',
  Shift: 'shift',
  Alt: 'alt',
  Meta: 'meta',
}

/**
 * 按住 Ctrl / Shift / Alt / ⌘ 时，页面上对应的键帽真的沉下去。
 *
 * 快捷键提示最大的问题是「看见了但摸不到」：要换页才想起 Ctrl+K。
 * 按住 Ctrl 的那一秒，全站的 Ctrl 键帽一起凹下去，视觉反馈和按键动作对上一次，
 * 比再写一行说明有用。只改 body 上的一个 data 属性，不碰 React 状态。
 */
export function KeyCaps() {
  useEffect(() => {
    const down = new Set<string>()
    const flush = () => {
      if (down.size) document.body.dataset.down = [...down].join(' ')
      else delete document.body.dataset.down
    }
    const onDown = (e: KeyboardEvent) => {
      const k = MAP[e.key]
      if (!k) return
      down.add(k)
      flush()
    }
    const onUp = (e: KeyboardEvent) => {
      const k = MAP[e.key]
      if (!k) return
      down.delete(k)
      flush()
    }
    // 切走窗口时 keyup 收不到，键帽会一直沉着 —— 失焦就全抬起来
    const clear = () => {
      down.clear()
      flush()
    }
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
      window.removeEventListener('blur', clear)
      clear()
    }
  }, [])
  return null
}
