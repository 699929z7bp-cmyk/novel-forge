import { useState } from 'react'

/** 榜单动向：up 升 / down 降 / flat 持平 / new 新晋 / out 跌出榜单；'' 表示无历史不标 */
export type MoveKind = 'up' | 'down' | 'flat' | 'new' | 'out' | ''

/** 两次拉取的名次差：prev 为上次名次，next 为本次名次；无历史返回 null 不标 */
export function diffRank(prev: number | undefined, next: number | undefined): { kind: MoveKind; delta: number } | null {
  if (!next || prev == null) return null
  if (next < prev) return { kind: 'up', delta: prev - next }
  if (next > prev) return { kind: 'down', delta: next - prev }
  return { kind: 'flat', delta: 0 }
}

/**
 * 竖版封面小立牌。
 *
 * 榜书多数没有 cover_url，早先给每个都画一块 52×76 的「无图」灰块，一屏七行全是灰砖，
 * 纯噪声。现在没有图（或加载失败）就干脆不占图位，有图才出，尺寸也收到 32×44。
 */
export function CoverThumb({
  cover,
  title,
  size = 'md',
}: {
  cover?: string
  title?: string
  size?: 'md' | 'lg'
}) {
  const [broken, setBroken] = useState(false)
  if (!cover || broken) return null
  const box = size === 'lg' ? 'h-11 w-8' : 'h-10 w-7'
  return (
    <div className={`relative ${box} shrink-0 overflow-hidden rounded-[3px] border border-line/80 bg-paper-deep`} aria-hidden>
      <img
        src={cover}
        alt={title ? `《${title}》封面` : '书籍封面'}
        loading="lazy"
        onError={() => setBroken(true)}
        className="h-full w-full object-cover"
      />
    </div>
  )
}

/** 名次奖牌：第1鎏金、第2银、第3铜（圆形描边轻光晕），第4名起墨灰小字 #4 */
export function RankMedal({ rank }: { rank?: number }) {
  // 没名次写「未上榜」：以前这里和「持平」都用「—」，同一页两种意思撞在一起。
  if (!rank || rank <= 0)
    return (
      <span
        className="inline-block whitespace-nowrap text-micro leading-tight text-ink-soft/55"
        title="这份榜里现在没有它，或还没记录名次"
      >
        未上榜
      </span>
    )
  if (rank <= 3) {
    const medal =
      rank === 1
        ? 'bg-gradient-to-b from-amber-300 via-amber-400 to-amber-600 ring-warn-dot/70 shadow-[0_0_10px_rgba(217,160,40,0.35)]'
        : rank === 2
          ? 'bg-gradient-to-b from-slate-200 via-slate-300 to-slate-500 ring-slate-400/70 shadow-[0_0_8px_rgba(120,135,150,0.3)]'
          : 'bg-gradient-to-b from-amber-500/80 via-amber-600 to-amber-800 ring-warn-ink/60 shadow-[0_0_8px_rgba(150,95,40,0.3)]'
    return (
      <span
        className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-semibold text-white ring-2 ${medal}`}
        aria-label={`第 ${rank} 名`}
      >
        {rank}
      </span>
    )
  }
  return <span className="grid h-8 w-8 place-items-center text-sm tabular-nums text-ink-soft/85">#{rank}</span>
}

/** 动向徽标：↑朱砂红、↓黛青灰绿、—持平、NEW 朱印小方章；无动向不渲染 */
export function MovementBadge({ kind, delta }: { kind?: MoveKind; delta?: number }) {
  if (!kind) return null
  if (kind === 'new') {
    return (
      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[3px] bg-danger-solid text-[9px] font-bold tracking-wider text-white">
        NEW
      </span>
    )
  }
  if (kind === 'out') {
    return (
      <span className="inline-flex shrink-0 items-center rounded-[3px] border border-line bg-paper px-1 text-micro text-ink-soft/85" aria-label="已跌出榜单">
        已下榜
      </span>
    )
  }
  if (kind === 'flat') return <span className="text-sm text-ink-soft/60">—</span>
  const up = kind === 'up'
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-small font-semibold tabular-nums ${
        up ? 'text-danger-ink' : 'text-[#5b7a72]'
      }`}
      aria-label={up ? `上升 ${delta ?? ''} 位` : `下降 ${delta ?? ''} 位`}
    >
      {up ? '↑' : '↓'}
      {delta ? Math.abs(delta) : ''}
    </span>
  )
}
