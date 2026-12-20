import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { applyInstallMode, takeInstallMode } from './lib/installMode'
import { ErrorBoundary } from './components/ErrorBoundary'
import { applyDensity, applyViewMode, readDensity, readViewMode, watchSystemTheme } from './lib/theme'
import { installFlushHooks, registerFlusher } from './lib/flush'
import { flushOutbox, installOutboxHooks } from './lib/outbox'
import { installErrorRecorder } from './lib/errorLog'
import { ensureDailyDiskBackup } from './lib/diskBackup'
import './index.css'

installFlushHooks()
// 关页前把最后 300ms 内攒的改动落进待推送队列，不然那几笔要等下次改动才带出去
installOutboxHooks()
// 最近错误留一份在本机，便于异常时从备份恢复
installErrorRecorder()
registerFlusher(() => flushOutbox())

// 选了「跟随系统」时，系统换深浅要立刻跟上（没选 system 时监听器自己不做事）
watchSystemTheme()
// 校对 / 专注主题与布局密度：首屏脚本已先落一次，这里兜底，保证刷新后保持
applyViewMode(readViewMode())
applyDensity(readDensity())

// 安装态必须在第一帧之前定下来：自己双击安装包装的 → 落登录页；软件内更新的 → 回原处。
// 放在 render 之前，是为了不出现「先闪一下工作台再跳登录」。
void (async () => {
  applyInstallMode(await takeInstallMode())
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  )
  // 首屏画出来再落：每天一份磁盘备份，与 IndexedDB 主库物理隔离（桌面版专属）
  void ensureDailyDiskBackup()
})()

