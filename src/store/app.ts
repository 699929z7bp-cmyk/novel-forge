import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { DEFAULT_ALARMS, type AlarmConfig } from '../lib/rules'
import { DEFAULT_CHECKS, type CheckConfig } from '../lib/checks'
import { DEFAULT_OPS, type OpsConfig } from '../lib/ops'
import { DEFAULT_AI, type AiConfig } from '../lib/ai'
import {
  DEFAULT_PREF,
  HIDEABLE_CARDS,
  orderedKeys,
  reorderKeys,
  toggleHidden,
  type OverviewPref,
} from '../lib/overviewPref'
import { loadKey, readKey, writeKey } from '../lib/keyvault'

interface AppState {
  currentProjectId: number | null
  setCurrentProject: (id: number | null) => void
  alarms: AlarmConfig
  setAlarms: (patch: Partial<AlarmConfig>) => void
  resetAlarms: () => void
  checks: CheckConfig
  setChecks: (patch: Partial<CheckConfig>) => void
  ops: OpsConfig
  setOps: (patch: Partial<OpsConfig>) => void
  ai: AiConfig
  setAi: (patch: Partial<AiConfig>) => void
  /** 上次导出备份的时间戳，用来提醒「数据只在本机」 */
  lastExportAt: number | null
  setLastExport: (t: number | null) => void
  /** 总览首页偏好：密度与非核心卡片显隐 */
  pref: OverviewPref
  setPref: (patch: Partial<OverviewPref>) => void
  toggleCard: (key: string) => void
  /** 拖拽调整卡片顺序：把 dragKey 移到 overKey 之前 */
  moveCard: (dragKey: string, overKey: string) => void
}

export const useApp = create<AppState>()(
  persist(
    (set) => ({
      currentProjectId: null,
      setCurrentProject: (id) => set({ currentProjectId: id }),
      alarms: DEFAULT_ALARMS,
      setAlarms: (patch) => set((s) => ({ alarms: { ...s.alarms, ...patch } })),
      resetAlarms: () => set({ alarms: DEFAULT_ALARMS }),
      checks: DEFAULT_CHECKS,
      setChecks: (patch) => set((s) => ({ checks: { ...s.checks, ...patch } })),
      ops: DEFAULT_OPS,
      setOps: (patch) => set((s) => ({ ops: { ...s.ops, ...patch } })),
      // 密钥不进 localStorage：开局从会话存储捞，改的时候同步写回会话存储
      ai: { ...DEFAULT_AI, apiKey: readKey() },
      setAi: (patch) =>
        set((s) => {
          if (patch.apiKey !== undefined) writeKey(patch.apiKey)
          return { ai: { ...s.ai, ...patch } }
        }),
      lastExportAt: null,
      setLastExport: (t) => set({ lastExportAt: t }),
      pref: DEFAULT_PREF,
      setPref: (patch) => set((s) => ({ pref: { ...s.pref, ...patch } })),
      toggleCard: (key) =>
        set((s) => ({ pref: { ...s.pref, hidden: toggleHidden(s.pref.hidden, key) } })),
      moveCard: (dragKey, overKey) =>
        set((s) => {
          const ordered = orderedKeys(HIDEABLE_CARDS, s.pref.order)
          return { pref: { ...s.pref, order: reorderKeys(ordered, dragKey, overKey) } }
        }),
    }),
    {
      name: 'novel-forge-app',
      /** 其余设置照旧持久化，只有 API Key 剔出去 */
      partialize: (s) => ({ ...s, ai: { ...s.ai, apiKey: '' } }),
      merge: (persisted, current) => {
        const next = { ...current, ...(persisted as Partial<AppState>) }
        // 老配置可能缺字段：先用默认值兜底，免得某个页面读到 undefined 就整页崩
        return { ...next, ai: { ...DEFAULT_AI, ...next.ai, apiKey: readKey() }, pref: { ...DEFAULT_PREF, ...next.pref } }
      },
    },
  ),
)

/** 老版本把 Key 明文塞在 localStorage 里：升级后搬进会话存储，并把明文抹掉 */
try {
  const raw = localStorage.getItem('novel-forge-app')
  const legacy = raw ? (JSON.parse(raw)?.state?.ai?.apiKey as string | undefined) : undefined
  if (legacy) {
    writeKey(legacy)
    useApp.setState({ ai: { ...useApp.getState().ai, apiKey: legacy } })
  }
} catch {
  /* 旧数据坏了就算了，不影响启动 */
}

/**
 * 「记住在这台设备」存的是密文，要解一次才知道 Key 是什么，所以放到启动后异步补。
 * 解不开（换了浏览器 / 清了站点数据）就当没存过：界面会显示「需要重新填一次」，
 * 而不是拿一串乱码去请求接口然后报 401。
 */
void loadKey().then((k) => {
  if (!k) return
  const cur = useApp.getState().ai.apiKey
  if (cur === k) return
  useApp.setState({ ai: { ...useApp.getState().ai, apiKey: k } })
})

/** 给同步读取的地方留的口子：会话期间已经拿到就返回，不阻塞渲染 */
export { readKey }
