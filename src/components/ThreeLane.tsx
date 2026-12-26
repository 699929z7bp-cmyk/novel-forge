/**
 * 三线同屏（0.1.87）：卷 / 年表 / 伏笔摆在同一条章号轴上。
 *
 * 为什么是「一条轴三条泳道」而不是三张卡片各说各的：
 * 三份数据本来就在三页，谁也看不见谁；作者真正要横着看的是「这一卷里埋了几条、收了没有」。
 *
 * 排版上有两条硬规矩（都有 e2e 盯着）：
 *   1. **没章号的不上轴**，只在下面报数。给未知编一个坐标，比承认不知道更糟。
 *   2. **标签宁可省，不可叠**。年表节点挨得太近就只留圆点（悬停看名字），
 *      伏笔条上不写字 —— 图上写字是为了指路，两个标签压在一起就谁也读不出。
 */
import type { ChapterRow, ForeshadowRow, TimelineRow, VolumeRow } from '../db/types'
import {
  axisMax,
  axisTicks,
  clip,
  foreshadowOffAxis,
  foreshadowSpans,
  laneHeadline,
  pctOf,
  timelineOffAxis,
  timelinePins,
  volLedger,
  volumeBands,
  volumesOffAxis,
} from '../lib/threeLane'

interface Props {
  volumes: VolumeRow[]
  timeline: TimelineRow[]
  foreshadows: ForeshadowRow[]
  chapters: ChapterRow[]
  /** 当前写到的章号（有正文的最大章） */
  progress: number
}

const LANE_H = 'h-7'

export function ThreeLane({ volumes, timeline, foreshadows, chapters, progress }: Props) {
  const input = { volumes, timeline, foreshadows, chapters }
  const max = axisMax(input)
  const bands = volumeBands(volumes, max)
  const pins = timelinePins(timeline, max)
  const spans = foreshadowSpans(foreshadows, progress, max)
  const ledger = volLedger(input)
  const offVol = volumesOffAxis(volumes)
  const offPin = timelineOffAxis(timeline)
  const offFs = foreshadowOffAxis(foreshadows)
  const head = laneHeadline(ledger)

  const empty = bands.length === 0 && pins.length === 0 && spans.length === 0
  if (empty) {
    return (
      <div className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-small leading-relaxed text-ink-soft">
        三条线一条都没标章号 —— 给卷填起始章 / 结束章，年表节点和伏笔挂上章号，这里就会出现一张横向对照图。
      </div>
    )
  }

  /** 刻度：只取 10 的整数倍（C7），两端必在 */
  const ticks = axisTicks(max)

  /** 年表点：与前一个点的间距 ≥8% 才写字，否则只留点 —— 挤在一起的字等于没字 */
  const pinLabels = pins.map((p, i) => {
    const prev = i > 0 ? pins[i - 1].left : -100
    return Math.abs(p.left - prev) >= 8
  })

  /** 伏笔最多画 8 行（一行 13px，再多这一节就要滚起来了）；多出来的明说还剩几条 */
  const FS_ROWS = 8
  const fsRows = spans.slice(0, FS_ROWS)
  const fsRest = spans.length - fsRows.length

  return (
    <div className="space-y-2.5">
      <p className="text-small leading-relaxed text-ink/85" data-testid="nf-lane-head">
        {head}
      </p>

      <div className="rounded-xl border border-line/70 bg-paper/40 px-3 pb-2.5 pt-1.5">
        {/* 刻度 */}
        <div className="relative mb-1 h-4 text-small tabular-nums text-ink-soft/85" data-testid="nf-lane-axis">
          {ticks.map((n, i) => (
            <span
              key={n}
              className={`absolute ${i === 0 ? '' : i === ticks.length - 1 ? '-translate-x-full' : '-translate-x-1/2'}`}
              style={{ left: `${pctOf(n, max)}%` }}
            >
              {n}
            </span>
          ))}
        </div>

        {/* 泳道 1 · 卷 */}
        <div className="flex items-center gap-2">
          <span className="w-11 shrink-0 text-small text-ink-soft">卷</span>
          <div className={`relative ${LANE_H} min-w-0 flex-1`} data-testid="nf-lane-vol">
            {bands.map((b) => (
              <div
                key={b.id}
                className="absolute inset-y-0 flex items-center overflow-hidden rounded-md border border-brand/45 bg-brand/[0.12] px-1.5 text-small text-ink"
                style={{ left: `${b.left}%`, width: `${b.width}%` }}
                title={`${b.label} · 第 ${b.from}–${b.to} 章${b.hint ? ` · ${b.hint}` : ''}`}
                data-testid="nf-lane-vol-band"
              >
                {/* 卷多时只写卷号：12 段每段 90px，「卷1·青蚨入局」一定被截成「卷1·青蚨…」，
                    半个卷名比没有更难看；全名在 title 与下面的每卷账里 */}
                <span className="truncate">{bands.length > 8 ? `卷 ${b.index}` : b.label}</span>
              </div>
            ))}
          </div>
        </div>

        {/* 泳道 2 · 年表：标签排在点上方、但**留在泳道内**（上一版放到泳道外，压到卷带上去了） */}
        <div className="mt-1 flex items-end gap-2">
          <span className="w-11 shrink-0 pb-0.5 text-small text-ink-soft">年表</span>
          <div className="relative h-10 min-w-0 flex-1" data-testid="nf-lane-pin">
            {/* 基线画在点心上（9px），否则点悬在线外，看着像两行 */}
            <span className="absolute inset-x-0 bottom-[9px] h-px bg-line" aria-hidden />
            {pins.map((p, i) => (
              <div
                key={p.id}
                className="absolute bottom-1"
                style={{ left: `${p.left}%` }}
                data-flashback={p.flashback ? '1' : '0'}
              >
                <span
                  className={`block h-2.5 w-2.5 -translate-x-1/2 rounded-full ring-2 ring-paper ${
                    p.flashback ? 'bg-warn-dot' : 'bg-brand'
                  }`}
                  title={`${p.label} · 第 ${p.ch} 章${p.hint ? ` · ${p.hint}` : ''}${p.flashback ? '（倒叙披露）' : ''}`}
                />
                {pinLabels[i] && (
                  <span className="absolute bottom-full left-1/2 mb-0.5 -translate-x-1/2 whitespace-nowrap text-small leading-none text-ink-soft">
                    {clip(p.label, 8)}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* 泳道 3 · 伏笔：一条一行。
            挤在同一行时 8 条区间会糊成一条灰带，跨度全看不见 —— 分行是这张图唯一能读出跨度的办法 */}
        {/* 里面全是 absolute，不显式给高度就会塌成 0 —— 伏笔会直接画到下面的账表上 */}
        <div className="mt-2 flex items-start gap-2">
          <span className="w-11 shrink-0 pt-0.5 text-small text-ink-soft">伏笔</span>
          <div
            className="relative min-w-0 flex-1"
            data-testid="nf-lane-fs"
            style={{ height: `${Math.max(16, fsRows.length * 13 + (fsRest > 0 ? 18 : 0))}px` }}
          >
            {fsRows.length === 0 ? (
              <div className="h-3.5 text-small leading-none text-ink-soft/85">没有两头都标了章的伏笔</div>
            ) : (
              fsRows.map((s, i) => (
                <div
                  key={s.id}
                  data-state={s.state}
                  className={`absolute rounded-full ${
                    s.state === 'late' ? 'bg-warn-dot' : s.state === 'resolved' ? 'bg-brand/45' : 'bg-ink-soft/60'
                  }`}
                  style={{ left: `${s.left}%`, width: `${s.width}%`, top: `${i * 13}px`, height: '7px' }}
                  title={`${s.hint || s.label} · 第 ${s.from} 章埋 → 第 ${s.to} 章${s.toIsActual ? '实际回收' : '计划回收'}${
                    s.state === 'late' ? '（已逾期）' : ''
                  }`}
                />
              ))
            )}
            {fsRest > 0 && (
              <div
                className="absolute text-small leading-none text-ink-soft/85"
                style={{ top: `${fsRows.length * 13 + 2}px` }}
              >
                另外 {fsRest} 条画不下（去伏笔簿看）
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 每卷一笔账（C6）：默认折叠 —— 12 卷一进来 12 行账，把「这张图想让你看什么」又冲淡一次。
          删掉「1–30 章」区间列：位置就在上面的卷带上，文案里再写一遍是第三处编码。
          改成定宽网格，埋 / 收 / 欠 / 年表四列上下对齐，才能一眼扫出哪一卷账不平。 */}
      {ledger.length > 0 && (
        <details data-testid="nf-lane-ledger">
          <summary className="cursor-pointer text-small leading-relaxed text-ink-soft/85 hover:text-ink">
            每卷一笔账 · {ledger.length} 卷（埋 {ledger.reduce((a, v) => a + v.setups, 0)} · 本卷收{' '}
            {ledger.reduce((a, v) => a + v.echoes, 0)}）
          </summary>
          <div className="mt-1 inline-grid grid-cols-[7rem_3.5rem_4.5rem_7rem_3.5rem] items-baseline gap-x-2 pl-4 text-small leading-relaxed">
            {ledger.map((v) => (
              <div key={v.id} className="contents">
                <span className="truncate font-medium text-ink">{v.label}</span>
                <span className="text-right tabular-nums text-ink-soft/85">埋 {v.setups}</span>
                <span className="text-right tabular-nums text-ink-soft/85">收 {v.echoes}</span>
                <span className="tabular-nums">
                  {v.carried > 0 ? (
                    <span className="rounded bg-warn-bg px-1 text-warn-ink">欠 {v.carried} 到后面收</span>
                  ) : null}
                </span>
                <span className="text-right tabular-nums text-ink-soft/85">{v.pins > 0 ? `年表 ${v.pins}` : ''}</span>
              </div>
            ))}
          </div>
        </details>
      )}
      {/* 轴外的：只报数，不猜位置 */}
      {(offVol > 0 || offPin > 0 || offFs.noPlant > 0 || offFs.noEnd > 0) && (
        <p className="text-small leading-relaxed text-ink-soft/85" data-testid="nf-lane-off">
          摆不上轴（没章号就不编位置）·{' '}
          {[
            offVol > 0 ? `${offVol} 卷没标章范围` : '',
            offPin > 0 ? `${offPin} 个年表节点没挂披露章` : '',
            offFs.noPlant > 0 ? `${offFs.noPlant} 条伏笔没记埋设章` : '',
            offFs.noEnd > 0 ? `${offFs.noEnd} 条伏笔没定回收章` : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
    </div>
  )
}


