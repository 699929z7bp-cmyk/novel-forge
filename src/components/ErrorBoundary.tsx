import { Component, type ErrorInfo, type ReactNode } from 'react'

import { Btn } from './ui'
import { noteError } from '../lib/errorLog'

interface State {
  error: Error | null
  info: string
}

/** 与 sync.ts 里同一个登录令牌 key：这里只判断本机是否记着登录态，不碰数据库与路由 */
const TOKEN_KEY = 'nf:sync-token'

function hasCloudSession(): boolean {
  try {
    return !!(localStorage.getItem(TOKEN_KEY) ?? sessionStorage.getItem(TOKEN_KEY))
  } catch {
    return false
  }
}

/**
 * 兜底页：任何渲染异常都不能变成白屏。
 * 这里刻意不依赖路由、store、数据库查询——出问题时就只剩「重新加载」这一件事。
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, info: '' }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidMount() {
    window.addEventListener('hashchange', this.resetOnRoute)
  }

  componentWillUnmount() {
    window.removeEventListener('hashchange', this.resetOnRoute)
  }

  /** 换一页就该重新试一次：不能因为细纲页崩了，把整站锁死在错误页上 */
  private resetOnRoute = () => {
    if (this.state.error) this.setState({ error: null, info: '' })
  }

  private retry = () => this.setState({ error: null, info: '' })

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.setState({ info: `${error.message}\n${(info.componentStack ?? '').slice(0, 800)}` })
    // 白屏是最该被记下来的一类：用户点「关于 → 复制诊断信息」时能带上它
    noteError(error, 'render')
    console.error('[novel-forge] 渲染异常', error, info)
  }

  render() {
    const { error, info } = this.state
    if (!error) return this.props.children

    const cloud = hasCloudSession()
    const hint = cloud
      ? '已登录的稿子在云端有副本，崩的只是这一页；刷新会从云端重新拉回。如果刷新后还是这一页，把下面的报错发我。'
      : '未登录时稿子只保存在这台设备的浏览器里，崩的只是这一页；先别急着清缓存，可从本机备份恢复。如果刷新后还是这一页，把下面的报错发我。'

    return (
      <div className="flex min-h-full items-start justify-center bg-paper px-4 py-16">
        <div className="w-full max-w-xl rounded-xl border border-line bg-surface p-6">
          <div className="text-sm font-semibold">这一页崩了，书没丢</div>
          <p className="mt-2 text-xs leading-relaxed text-ink-soft">{hint}</p>

          <div className="mt-4 flex flex-wrap gap-2">
            <Btn variant="primary" onClick={() => window.location.reload()}>
              重新加载
            </Btn>
            <Btn onClick={this.retry}>再试一次</Btn>
            <Btn variant="ghost" onClick={() => window.location.assign(window.location.pathname + '#/projects')}>
              回项目库
            </Btn>
          </div>

          <pre className="mt-4 max-h-56 overflow-auto whitespace-pre-wrap rounded-lg bg-paper-deep p-3 text-xs leading-relaxed text-ink-soft">
            {error.message}
            {info ? `\n${info}` : ''}
          </pre>
        </div>
      </div>
    )
  }
}