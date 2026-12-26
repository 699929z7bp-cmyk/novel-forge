/**
 * 细纲页关键数字条（原 5 张卡片压成一行 4 组）。
 *
 * 为什么压：五张卡占 108px，四个数字里有两个是同一个百分比（覆盖率 / 达成目标），
 * 而它们把这一页最该在第一屏露脸的表格推到了 1.5 屏以下。压成一行后只保留
 * 「多少章 / 写了多少 / 该改几条」三件事，报警的明细在表格下方的折叠摘要里。
 */

const wan = (n: number) => (n >= 10000 ? `${(n / 10000).toFixed(1)} 万` : n.toLocaleString())

export function ChapterStats({
  count,
  doneCount,
  targetSum,
  targetAvg,
  coverPct,
  totalWords,
  reds,
  yellowCount,
}: {
  count: number
  doneCount: number
  targetSum: number
  targetAvg: number
  coverPct: number | null
  totalWords: number
  reds: number
  yellowCount: number
}) {
  return (
    <div className="panel flex flex-wrap items-baseline gap-x-7 gap-y-1.5 px-4 py-2.5 text-small">
      <span className="flex items-baseline gap-1.5">
        <span className="text-ink-soft">章节数</span>
        <span className="text-stat font-semibold tabular-nums text-ink">{count}</span>
        <span className="text-ink-soft/85">{doneCount ? `定稿 ${doneCount}` : '还没定稿'}</span>
      </span>

      <span className="flex items-baseline gap-1.5 border-l border-line/60 pl-7">
        <span className="text-ink-soft">目标字数</span>
        <span className="text-stat font-semibold tabular-nums text-ink">{targetSum ? wan(targetSum) : '—'}</span>
        <span className="text-ink-soft/85">{targetSum ? `章均 ${targetAvg.toLocaleString()} 字` : '还没填'}</span>
      </span>

      <span className="flex items-baseline gap-1.5 border-l border-line/60 pl-7">
        <span className="text-ink-soft">已写字数</span>
        <span className="text-stat font-semibold tabular-nums text-ink">{totalWords ? wan(totalWords) : '—'}</span>
        <span className="text-ink-soft/85">{coverPct != null ? `目标的 ${coverPct}%` : '目标未填'}</span>
      </span>

      <span className="flex items-baseline gap-1.5 border-l border-line/60 pl-7">
        <span className="text-ink-soft">报警</span>
        <span className={`text-stat font-semibold tabular-nums ${reds ? 'text-danger-ink' : 'text-ink-soft/60'}`}>{reds}</span>
        <span className="text-ink-soft/85">红</span>
        <span className={`text-stat font-semibold tabular-nums ${yellowCount ? 'text-warn-ink' : 'text-ink-soft/60'}`}>
          {yellowCount}
        </span>
        <span className="text-ink-soft/85">黄</span>
        {count === 0 && <span className="text-ink-soft/85">· 先建第一章</span>}
      </span>
    </div>
  )
}
