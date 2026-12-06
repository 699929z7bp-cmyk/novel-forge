import { Component, type ErrorInfo, type ReactNode } from 'react'
import { exportBackup } from '../lib/backup'
import { Btn } from './ui'

interface State {
  error: Error | null
  info: string
  exporting: boolean
  exported: boolean
}

/**
 * 兜底页：任何渲染异常都不能变成白屏。
 * 这里刻意不依赖路由、store、数据库查询——出问题时就只剩「导出数据」和「刷新」两件事。
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, info: '', exporting: false, exported: false }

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
    if (this.state.error) this.setState({ error: null, info: '', exported: false })
  }

  private retry = () => this.setState({ error: null, info: '', exported: false })

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.setState({ info: `${error.message}\n${(info.componentStack ?? '').slice(0, 800)}` })
    console.error('[novel-forge] 渲染异常', error, info)
  }

  private doExport = async () => {
    this.setState({ exporting: true })
    try {
      await exportBackup()
      this.setState({ exported: true })
    } catch {
      this.setState({ exported: false })
    } finally {
      this.setState({ exporting: false })
    }
  }

  render() {
    const { error, info, exporting, exported } = this.state
    if (!error) return this.props.children

    return (
      <div className="flex min-h-full items-start justify-center bg-paper px-4 py-16">
        <div className="w-full max-w-xl rounded-xl border border-line bg-surface p-6">
          <div className="text-sm font-semibold">页面出错了，但数据还在</div>
          <p className="mt-2 text-xs leading-relaxed text-ink-soft">
            数据存在本机浏览器里，页面崩了不等于数据丢了。先导出备份，再刷新。
            如果刷新后还是这个页面，把下面的报错发我。
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            <Btn variant="primary" onClick={this.doExport} disabled={exporting}>
              {exporting ? '导出中…' : exported ? '已导出，再导一次' : '先导出备份'}
            </Btn>
            <Btn onClick={this.retry}>再试一次</Btn>
            <Btn onClick={() => window.location.reload()}>刷新页面</Btn>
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
