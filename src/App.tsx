import { useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { ToastHost } from './components/ToastHost'
import { purgeExpiredTrash } from './lib/trash'
import { ProjectsPage } from './pages/ProjectsPage'
import { OverviewPage } from './pages/OverviewPage'
import { SetupPage } from './pages/SetupPage'
import { VerifyPage } from './pages/VerifyPage'
import { DirectionPage } from './pages/DirectionPage'
import { SettingPage } from './pages/SettingPage'
import { OutlinePage } from './pages/OutlinePage'
import { CharacterPage } from './pages/CharacterPage'
import { ForeshadowPage } from './pages/ForeshadowPage'
import { ChapterPlanPage } from './pages/ChapterPlanPage'
import { ManuscriptPage } from './pages/ManuscriptPage'
import { RevisionPage } from './pages/RevisionPage'
import { OpsPage } from './pages/OpsPage'
import { AiPage } from './pages/AiPage'

export default function App() {
  useEffect(() => {
    // 启动时清一次 7 天前的回收站；失败也不影响使用
    void purgeExpiredTrash()
  }, [])

  return (
    <HashRouter>
      <ToastHost />
      <Routes>
        <Route element={<Layout />}>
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
          <Route path="*" element={<Navigate to="/overview" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  )
}
