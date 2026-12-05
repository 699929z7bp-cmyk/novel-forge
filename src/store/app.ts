import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { DEFAULT_ALARMS, type AlarmConfig } from '../lib/rules'
import { DEFAULT_CHECKS, type CheckConfig } from '../lib/checks'
import { DEFAULT_OPS, type OpsConfig } from '../lib/ops'
import { DEFAULT_AI, type AiConfig } from '../lib/ai'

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
      ai: DEFAULT_AI,
      setAi: (patch) => set((s) => ({ ai: { ...s.ai, ...patch } })),
      lastExportAt: null,
      setLastExport: (t) => set({ lastExportAt: t }),
    }),
    { name: 'novel-forge-app' },
  ),
)
