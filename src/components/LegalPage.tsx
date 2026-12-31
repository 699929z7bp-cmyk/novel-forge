import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader } from './ui'

export interface LegalTocItem {
  id: string
  label: string
}

/**
 * 隐私政策 / 用户协议共用版式（#/privacy、#/terms）。
 *
 * - 统一标题、更新时间与正文行宽：正文限约 40 汉字/行，宽屏阅读不疲劳；
 * - 条款有稳定 id，配左侧 sticky 目录，长政策可引用到条；
 * - 隐私与条款互链：页头两侧与正文都能跳到对方；
 * - 打印时沿用壳层的 print 样式，无侧栏干扰。
 */
export function LegalPage({
  title,
  desc,
  updated,
  toc,
  crossLinks,
  children,
}: {
  title: string
  desc: string
  updated: string
  toc: LegalTocItem[]
  crossLinks?: { label: string; to: string }[]
  children: ReactNode
}) {
  const links = crossLinks ?? []
  const anchorList = (
    <ol className="space-y-1 text-small">
      {toc.map((t) => (
        <li key={t.id}>
          <a
            href={`#${t.id}`}
            className="rounded px-1.5 py-1 text-ink-soft transition-colors hover:bg-brand/8 hover:text-brand"
          >
            {t.label}
          </a>
        </li>
      ))}
    </ol>
  )
  const related = links.length > 0 && (
    <>
      <div className="mb-1.5 text-small font-semibold text-ink">相关法律</div>
      {links.map((c) => (
        <Link key={c.to} to={c.to} className="flex min-h-7 items-center rounded px-1.5 py-1 text-small text-brand hover:underline">
          {c.label} →
        </Link>
      ))}
    </>
  )

  return (
    <div className="space-y-4">
      <PageHeader title={title} desc={`${desc} 最近更新：${updated}。`} />

      <div className="grid grid-cols-[168px_minmax(0,1fr)] gap-6">
        {/* 左侧 sticky 目录 + 互链 */}
        <nav aria-label="条款目录">
          <div className="sticky top-4 rounded-lg border border-line bg-surface/60 p-3">
            <div className="mb-2 text-small font-semibold text-ink">本页条款</div>
            {anchorList}
            {related && <div className="mt-3 border-t border-line pt-3">{related}</div>}
          </div>
        </nav>

        <div className="min-w-0 space-y-4 [&_p]:max-w-3xl [&_ol]:max-w-3xl [&_ul]:max-w-3xl">
          {children}
        </div>
      </div>

      {/* 正文末尾互链：读完隐私看条款，读完条款看隐私 */}
      {links.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-4 text-small">
          <span className="text-ink-soft">相关法律：</span>
          {links.map((c) => (
            <Link key={c.to} to={c.to} className="text-brand hover:underline">
              {c.label} →
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
