/**
 * 改动对照（U-8）：左旧右新，只列变了的字段。
 *
 * 为什么不做「整行并排」：设定行的字段有二十来个，两栏并排要左右滚动，
 * 真正要看的就是那两三行。所以只列 diff，且一行一字段，旧值灰、新值亮、清空的划掉。
 */
import type { DiffLine } from '../lib/settingDiff'

const KIND_NOTE: Record<DiffLine['kind'], string> = {
  added: '新填',
  removed: '清空',
  changed: '改动',
}

export function SettingHistoryDiff({ lines }: { lines: DiffLine[] }) {
  if (!lines.length) {
    return <p className="mt-1 text-small text-ink-soft/85">这一版没留下可对比的内容（可能是整条删除或恢复）。</p>
  }
  return (
    <div data-testid="nf-hist-diff" className="mt-1.5 overflow-hidden rounded-md border border-line/70">
      <div className="grid grid-cols-[64px_1fr_1fr] gap-x-2 border-b border-line/70 bg-paper/70 px-2 py-1 text-micro text-ink-soft/85">
        <span>字段</span>
        <span>改之前</span>
        <span>改之后</span>
      </div>
      {lines.map((l) => (
        <div
          key={l.key}
          data-testid="nf-hist-diff-row"
          data-diff-key={l.key}
          className="grid grid-cols-[64px_1fr_1fr] items-start gap-x-2 border-b border-line/40 px-2 py-1 text-small leading-relaxed last:border-b-0"
        >
          <span className="text-ink-soft">
            {l.label}
            <span className="ml-1 text-micro text-ink-soft/70">{KIND_NOTE[l.kind]}</span>
          </span>
          <span
            title={l.before || '（空）'}
            className={`min-w-0 break-words ${l.before ? 'text-ink-soft/85 line-through decoration-line' : 'text-ink-soft/60'}`}
          >
            {l.before || '（空）'}
          </span>
          <span title={l.after || '（空）'} className="min-w-0 break-words text-ink">
            {l.after || '（空）'}
          </span>
        </div>
      ))}
    </div>
  )
}
