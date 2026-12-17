import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { applyInstallMode, takeInstallMode } from './lib/installMode'
import { ErrorBoundary } from './components/ErrorBoundary'
import { watchSystemTheme } from './lib/theme'
import { installFlushHooks, registerFlusher } from './lib/flush'
import { flushOutbox, installOutboxHooks, pauseOutbox } from './lib/outbox'
import { installErrorRecorder } from './lib/errorLog'
import './index.css'

installFlushHooks()
// 关页前把最后 300ms 内攒的改动落进待推送队列，不然那几笔要等下次改动才带出去
installOutboxHooks()
// 最近错误留一份在本机：出问题时「关于 → 复制诊断信息」才有东西可给
installErrorRecorder()
registerFlusher(() => flushOutbox())

// 单文件离线版永远推不上云，就别攒待推队列了（越写越长，毫无用处）
if (__SINGLE_FILE__) pauseOutbox()

// 桌面-only 收口：旧版「移动端折叠记忆」已整段删除，启动时顺手清掉残留键
try {
  for (const k of Object.keys(localStorage)) {
    if (k.startsWith('nf:dir-fold:')) localStorage.removeItem(k)
  }
} catch {
  /* 隐私模式读不到也不影响页面 */
}

// 选了「跟随系统」时，系统换深浅要立刻跟上（没选 system 时监听器自己不做事）
watchSystemTheme()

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
})()

/**
 * 离线可用：生产构建才注册 Service Worker，开发环境跳过（避免缓存拖住 HMR）。
 * 桌面端（Tauri）不注册：资源本来就打在本地包里，SW 只会让更新后的界面被旧缓存挡住；
 * 早期版本若注册过，启动时顺手清掉。
 */
const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  if (inTauri) {
    void navigator.serviceWorker.getRegistrations().then((rs) => {
      for (const r of rs) void r.unregister()
    })
  } else {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
        // 注册失败不影响使用，只是没有离线缓存
      })
    })
  }
}

