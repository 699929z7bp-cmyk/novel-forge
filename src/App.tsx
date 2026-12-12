import { Suspense, lazy, useEffect, useState } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { ToastHost } from './components/ToastHost'
import { FestivalOverlay } from './components/FestivalOverlay'
import { purgeExpiredTrash } from './lib/trash'
import { purgeExpiredProjects } from './lib/projects'
// 首屏那一个同步加载，其余按需加载：
// 以前 14 个页面一起解析，冷启动要先吃掉整包 JS 才画得出第一屏
import { readSettings } from './lib/sync'
import { startAutoSync } from './lib/autosync'
import { ensureDailyBackup } from './lib/localBackup'
import { db } from './db/db'

/** 页面都是具名导出，转成 lazy 要的 default */
const page = <K extends string>(name: K, load: () => Promise<Record<K, React.ComponentType>>) =>
  lazy(() => load().then((m) => ({ default: m[name] })))

const OverviewPage = page('OverviewPage', () => import('./pages/OverviewPage'))
const ProjectsPage = page('ProjectsPage', () => import('./pages/ProjectsPage'))
const SetupPage = page('SetupPage', () => import('./pages/SetupPage'))
const VerifyPage = page('VerifyPage', () => import('./pages/VerifyPage'))
const DirectionPage = page('DirectionPage', () => import('./pages/DirectionPage'))
const SettingPage = page('SettingPage', () => import('./pages/SettingPage'))
const OutlinePage = page('OutlinePage', () => import('./pages/OutlinePage'))
const CharacterPage = page('CharacterPage', () => import('./pages/CharacterPage'))
const ForeshadowPage = page('ForeshadowPage', () => import('./pages/ForeshadowPage'))
const TimelinePage = page('TimelinePage', () => import('./pages/TimelinePage'))
const MaterialsPage = page('MaterialsPage', () => import('./pages/MaterialsPage'))
const ChapterPlanPage = page('ChapterPlanPage', () => import('./pages/ChapterPlanPage'))
const ManuscriptPage = page('ManuscriptPage', () => import('./pages/ManuscriptPage'))
const RevisionPage = page('RevisionPage', () => import('./pages/RevisionPage'))
const OpsPage = page('OpsPage', () => import('./pages/OpsPage'))
const AiPage = page('AiPage', () => import('./pages/AiPage'))
const AuthPage = page('AuthPage', () => import('./pages/AuthPage'))
const SettingsPage = page('SettingsPage', () => import('./pages/SettingsPage'))
const UniversePage = page('UniversePage', () => import('./pages/UniversePage'))
const ContractsPage = page('ContractsPage', () => import('./pages/ContractsPage'))
const TeamPage = page('TeamPage', () => import('./pages/TeamPage'))
const LicensePage = page('LicensePage', () => import('./pages/LicensePage'))
const CompliancePage = page('CompliancePage', () => import('./pages/CompliancePage'))
const PrivacyPage = page('PrivacyPage', () => import('./pages/PrivacyPage'))
const TermsPage = page('TermsPage', () => import('./pages/TermsPage'))

/** 切页时短暂等待的占位：只在块下载的几十毫秒里出现，不做花活 */
function PageFallback() {
  return (
    <div className="mx-auto w-full max-w-5xl px-6 py-10" aria-busy="true" aria-live="polite">
      <div className="h-5 w-40 animate-pulse rounded bg-line/50" />
      <div className="mt-6 space-y-3">
        <div className="h-3 w-full animate-pulse rounded bg-line/35" />
        <div className="h-3 w-4/5 animate-pulse rounded bg-line/35" />
        <div className="h-3 w-2/3 animate-pulse rounded bg-line/35" />
      </div>
    </div>
  )
}

/**
 * 门：先看令牌，再看本机有没有书。
 * 有令牌 → 直接进；没令牌但有本机书 → 也放行（离线/云端不可用时仍能写自己已有的稿）。
 * 只有「没令牌 且 一本书都没有」才拉去登录页。
 */
function FirstRunGate({ children }: { children: React.ReactNode }) {
  const single = __SINGLE_FILE__
  const signed = !!readSettings()
  const [localBooks, setLocalBooks] = useState<number | null>(null)

  useEffect(() => {
    if (signed || single) return
    let alive = true
    db.projects
      .count()
      .then((n) => {
        if (alive) setLocalBooks(n)
      })
      .catch(() => {
        if (alive) setLocalBooks(0)
      })
    return () => {
      alive = false
    }
  }, [signed, single])

  if (single || signed) return <>{children}</>
  if (localBooks === null) return <PageFallback />
  if (localBooks === 0) return <Navigate to="/login" replace />
  return <>{children}</>
}


/** 工作台外壳：先过首次引导，再进正常布局 */
function Shell() {
  return (
    <FirstRunGate>
      <Layout />
    </FirstRunGate>
  )
}

export default function App() {
  useEffect(() => {
    // 启动时清一次 7 天前的回收站；失败也不影响使用
    void purgeExpiredTrash()
    void purgeExpiredProjects()
    // 每天第一份本机快照：出事了在设置页能往回找
    // 云端为准：一进来就把账号里的书拉全，之后改动自动推
    startAutoSync()
    void ensureDailyBackup()
  }, [])

  return (
    <HashRouter>
      <ToastHost />
      <FestivalOverlay />
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="login" element={<AuthPage />} />
          <Route path="privacy" element={<PrivacyPage />} />
          <Route path="terms" element={<TermsPage />} />
          <Route element={<Shell />}>
            <Route index element={<Navigate to="/overview" replace />} />
            <Route path="overview" element={<OverviewPage />} />
            <Route path="projects" element={<ProjectsPage />} />
            <Route path="setup" element={<SetupPage />} />
            <Route path="verify" element={<VerifyPage />} />
            <Route path="direction" element={<DirectionPage />} />
            <Route path="setting" element={<SettingPage />} />
            <Route path="outline" element={<OutlinePage />} />
            <Route path="chapters" element={<ChapterPlanPage />} />
            <Route path="characters" element={<CharacterPage />} />
            <Route path="foreshadows" element={<ForeshadowPage />} />
          <Route path="timeline" element={<TimelinePage />} />
          <Route path="materials" element={<MaterialsPage />} />
            <Route path="manuscript" element={<ManuscriptPage />} />
            <Route path="ops" element={<OpsPage />} />
            <Route path="revision" element={<RevisionPage />} />
            <Route path="ai" element={<AiPage />} />
            <Route path="settings" element={<SettingsPage />} />
        <Route path="universe" element={<UniversePage />} />
        <Route path="contracts" element={<ContractsPage />} />
        <Route path="team" element={<TeamPage />} />
        <Route path="license" element={<LicensePage />} />
        <Route path="compliance" element={<CompliancePage />} />
            <Route path="sync" element={<Navigate to="/settings?tab=sync" replace />} />
            <Route path="*" element={<Navigate to="/overview" replace />} />
          </Route>
        </Routes>
      </Suspense>
    </HashRouter>
  )
}
