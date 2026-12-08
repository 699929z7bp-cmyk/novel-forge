import { Component, type ErrorInfo, type ReactNode } from 'react'

import { Btn } from './ui'

interface State {
  error: Error | null
  info: string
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
    console.error('[novel-forge] 渲染异常', error, info)
  }


  render() {
    const { error, info } = this.state
    if (!error) return this.props.children

    return (
      <div className="flex min-h-full items-start justify-center bg-paper px-4 py-16">
        <div className="w-full max-w-xl rounded-xl border border-line bg-surface p-6">
          <div className="text-sm font-semibold">这一页崩了，书没丢</div>
          <p className="mt-2 text-xs leading-relaxed text-ink-soft">
            写下的内容都已经自动存到云端账号里，崩的只是这一页。刷新一下就从云端重新拉回来。
            如果刷新后还是这个页面，把下面的报错发我。
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            <Btn variant="primary" onClick={() => window.location.reload()}>
              重新加载
            </Btn>
            <Btn onClick={this.retry}>再试一次</Btn>
            <Btn variant="ghost" onClick={() => window.location.assign(window.location.pathname + '#/projects')}>
              回项目库
            </Btn>
          </div>

          <pre className="mt-4 max-h-56 overflow-auto whitespace-pre-wrap rounded-lg bg-paper-deep p-3 text-[10px] leading-relaxed text-ink-soft">
            {error.message}
            {info ? `\n${info}` : ''}
          </pre>
        </div>
      </div>
    )
  }
}
