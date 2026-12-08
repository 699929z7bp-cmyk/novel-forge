import { Suspense, lazy, useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { ToastHost } from './components/ToastHost'
import { purgeExpiredTrash } from './lib/trash'
// 首屏那一个同步加载，其余按需加载：
// 以前 14 个页面一起解析，冷启动要先吃掉整包 JS 才画得出第一屏
import { OverviewPage } from './pages/OverviewPage'
import { readSettings } from './lib/sync'
import { startAutoSync } from './lib/autosync'

/** 页面都是具名导出，转成 lazy 要的 default */
const page = <K extends string>(name: K, load: () => Promise<Record<K, React.ComponentType>>) =>
  lazy(() => load().then((m) => ({ default: m[name] })))

const ProjectsPage = page('ProjectsPage', () => import('./pages/ProjectsPage'))
const SetupPage = page('SetupPage', () => import('./pages/SetupPage'))
const VerifyPage = page('VerifyPage', () => import('./pages/VerifyPage'))
const DirectionPage = page('DirectionPage', () => import('./pages/DirectionPage'))
const SettingPage = page('SettingPage', () => import('./pages/SettingPage'))
const OutlinePage = page('OutlinePage', () => import('./pages/OutlinePage'))
const CharacterPage = page('CharacterPage', () => import('./pages/CharacterPage'))
const ForeshadowPage = page('ForeshadowPage', () => import('./pages/ForeshadowPage'))
const ChapterPlanPage = page('ChapterPlanPage', () => import('./pages/ChapterPlanPage'))
const ManuscriptPage = page('ManuscriptPage', () => import('./pages/ManuscriptPage'))
const RevisionPage = page('RevisionPage', () => import('./pages/RevisionPage'))
const OpsPage = page('OpsPage', () => import('./pages/OpsPage'))
const AiPage = page('AiPage', () => import('./pages/AiPage'))
const AuthPage = page('AuthPage', () => import('./pages/AuthPage'))
const SettingsPage = page('SettingsPage', () => import('./pages/SettingsPage'))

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
 * 门：没有账号就进不去。
 * 「先不登录，只在本机写」那条旁路已经拆掉 —— 装完点开就是登录页，注册登录后才到主界面。
 * 判断只看令牌在不在，不看本机有没有书，所以老用户也得先登录一次。
 */
function FirstRunGate() {
  const signed = !!readSettings()
  if (!signed) return <Navigate to="/login" replace />
  return null
}


/** 工作台外壳：先过首次引导，再进正常布局 */
function Shell() {
  return (
    <>
      <FirstRunGate />
      <Layout />
    </>
  )
}

export default function App() {
  useEffect(() => {
    // 启动时清一次 7 天前的回收站；失败也不影响使用
    void purgeExpiredTrash()
    // 云端为准：一进来就把账号里的书拉全，之后改动自动推
    startAutoSync()
  }, [])

  return (
    <HashRouter>
      <ToastHost />
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="login" element={<AuthPage />} />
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
            <Route path="manuscript" element={<ManuscriptPage />} />
            <Route path="ops" element={<OpsPage />} />
            <Route path="revision" element={<RevisionPage />} />
            <Route path="ai" element={<AiPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="sync" element={<Navigate to="/settings?tab=sync" replace />} />
            <Route path="*" element={<Navigate to="/overview" replace />} />
          </Route>
        </Routes>
      </Suspense>
    </HashRouter>
  )
}