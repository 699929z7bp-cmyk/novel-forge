import { create } from 'zustand'

export type ToastTone = 'ok' | 'error' | 'info'
/** 轻提示上的一个动作按钮：撤销、重试这类「刚刚那一下还能反悔」的操作 */
export type ToastAction = { label: string; run: () => void }
export type ToastItem = { id: number; msg: string; tone: ToastTone; action?: ToastAction }

let seq = 0

/**
 * 全站轻提示：不打断操作，几秒后自己消失。
 * 不用 alert 的理由：alert 会冻住渲染进程，一次只能弹一条，
 * 导入这种连着三步的流程根本排不开。
 */
type ToastState = {
  items: ToastItem[]
  push: (msg: string, tone?: ToastTone, action?: ToastAction) => void
  dismiss: (id: number) => void
}

export const useToast = create<ToastState>((set) => ({
  items: [],
  push: (msg, tone = 'info', action) => {
    const id = ++seq
    // 最多同时挂 3 条，再多顶掉最早的，免得糊满屏幕
    set((s) => ({ items: [...s.items.slice(-2), { id, msg, tone, action }] }))
    // 带动作的留 6 秒：人要先看清、再决定点不点，2.6 秒根本来不及反悔
    const ttl = action ? 6000 : tone === 'error' ? 4200 : 2600
    window.setTimeout(() => set((s) => ({ items: s.items.filter((i) => i.id !== id) })), ttl)
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
}))

/** 给组件外（catch、lib）直接调 */
export const toast = (msg: string, tone?: ToastTone, action?: ToastAction) => useToast.getState().push(msg, tone, action)