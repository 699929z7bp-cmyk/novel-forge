/**
 * 细纲页统计卡组（5 张：章节数 / 目标字数 / 已写字数 / 红警 / 黄警）。
 * 从 ChapterPlanPage 拆出（P3-2）：只收标量，纯展示，页面算好口径传进来。
 */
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
  const cards = [
    {
      label: '章节数',
      value: count,
      hint: doneCount ? `定稿 ${doneCount}/${count}` : '还没定稿',
      tone: 'text-ink',
    },
    {
      label: '目标字数合计',
      value: targetSum.toLocaleString(),
      hint: targetSum
        ? `章均 ${targetAvg.toLocaleString()} 字${coverPct != null ? ` · 覆盖率 ${coverPct}%` : ''}`
        : '目标字数未填',
      tone: 'text-ink',
    },
    {
      label: '已写字数',
      value: totalWords.toLocaleString(),
      hint: `来自正文${coverPct != null ? ` · 达成目标 ${coverPct}%` : ''}`,
      tone: 'text-ink',
    },
    {
      label: '红色报警',
      value: reds,
      hint: reds ? '结构性风险，先改这里' : '没有硬伤',
      tone: reds ? 'text-danger-ink' : 'text-ink',
    },
    {
      label: '黄色提醒',
      value: yellowCount,
      hint: '看一眼就好，不必逐条改',
      tone: 'text-warn-ink-soft',
    },
  ]
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {cards.map((s) => (
        <div key={s.label} className="rounded-xl border border-line bg-surface px-4 py-3">
          <div className="text-small text-ink-soft">{s.label}</div>
          <div className={`mt-0.5 text-stat font-semibold tabular-nums ${s.tone}`}>{s.value}</div>
          <div className="mt-0.5 text-small text-ink-soft/85">{s.hint}</div>
        </div>
      ))}
    </div>
  )
}
