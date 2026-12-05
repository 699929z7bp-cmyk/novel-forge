import { create } from 'zustand'

export type ToastTone = 'ok' | 'error' | 'info'
export type ToastItem = { id: number; msg: string; tone: ToastTone }

let seq = 0

/**
 * 全站轻提示：不打断操作，几秒后自己消失。
 * 不用 alert 的理由：alert 会冻住渲染进程，一次只能弹一条，
 * 导入这种连着三步的流程根本排不开。
 */
type ToastState = {
  items: ToastItem[]
  push: (msg: string, tone?: ToastTone) => void
  dismiss: (id: number) => void
}

export const useToast = create<ToastState>((set) => ({
  items: [],
  push: (msg, tone = 'info') => {
    const id = ++seq
    // 最多同时挂 3 条，再多顶掉最早的，免得糊满屏幕
    set((s) => ({ items: [...s.items.slice(-2), { id, msg, tone }] }))
    window.setTimeout(
      () => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
      // 报错留得久一点，够看清是哪一步坏了
      tone === 'error' ? 4200 : 2600,
    )
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
}))

/** 给组件外（catch、lib）直接调 */
export const toast = (msg: string, tone?: ToastTone) => useToast.getState().push(msg, tone)