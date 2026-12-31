import type { ReactNode } from 'react'
import { Badge } from './ui'
import { InfoTip } from './InfoTip'
import { LEVEL_TEXT, LEVEL_TONE, type BenchmarkStats, type Homogeneity, type SignalResult } from '../lib/verify'

const SIGNAL_TONE: Record<SignalResult['tone'], 'brand' | 'warn' | 'danger' | 'neutral'> = {
  brand: 'brand',
  warn: 'warn',
  danger: 'danger',
  neutral: 'neutral',
}

const N = ({ children }: { children: ReactNode }) => (
  <b className="font-medium tabular-nums text-ink">{children}</b>
)

/**
 * 结论条：台账上方一行，回答「这一类现在什么样、我这几本是什么水平」。
 *
 * 只吃台账里已有的数，不联网、不调模型：
 * 本数 / 字数中位数 / 断更几本 / 首订中位数 / 第 10 名 / 够不够全职线。
 * 两处必须诚实的地方：没采到首订写「未采到」而不是 0；样本不到 10 本不下结论。
 */
export function MarketVerdictBar({
  stats,
  signal,
  homo,
}: {
  stats: BenchmarkStats
  signal: SignalResult
  homo: Homogeneity
}) {
  const dead = Math.round(stats.deadRate * stats.count)
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line/70 bg-paper/60 px-4 py-2.5 text-small leading-relaxed">
      <span className="flex items-center gap-2">
        <Badge tone={SIGNAL_TONE[signal.tone]}>{signal.label}</Badge>
        <span className="text-micro text-ink-soft/85">题材信号</span>
      </span>

      <span className="text-ink-soft">
        对标 <N>{stats.count}</N> 本
        {!stats.sampleEnough && stats.count > 0 && (
          <span className="ml-1.5 text-micro text-ink-soft/85">样本不到 10 本，中位数只作参考</span>
        )}
      </span>

      <span className="text-ink-soft">
        字数中位 <N>{stats.medianWords > 0 ? `${stats.medianWords} 万` : '—'}</N>
      </span>

      <span className="text-ink-soft">
        断更 <N>{dead}</N> / {stats.count}
      </span>

      <span className="text-ink-soft">
        首订中位{' '}
        {stats.hasFirstOrder ? (
          <N>{stats.medianFirstOrder}</N>
        ) : (
          <span className="text-ink-soft/85" title="平台不公开首订；行内「补录」填几本就有了">
            未采到（行内「补录」）
          </span>
        )}
      </span>

      {stats.sampleEnough && stats.tenthFirstOrder > 0 && (
        <span className="text-ink-soft">
          第 10 名 <N>{stats.tenthFirstOrder}</N>
        </span>
      )}

      {stats.hasFirstOrder && stats.sampleEnough && (
        <Badge tone={stats.fullTimeSafe ? 'brand' : 'warn'}>
          {stats.fullTimeSafe ? '够全职线（≥300）' : '未到全职线（<300）'}
        </Badge>
      )}

      <span className="ml-auto flex items-center gap-1.5 text-ink-soft">
        同质化 <Badge tone={LEVEL_TONE[homo.worst]}>{LEVEL_TEXT[homo.worst]}</Badge>
        <InfoTip
          label="这些数怎么算的"
          hint={
            <>
              <p>本数、字数中位数、断更只算你收进台账的对标书，不算你正在写的正文。</p>
              <p>首订 / 评分 / 日均 / 开篇都是人工记录，平台不公开。全 0 的意思是「没采到」，不是「首订低」。</p>
              <p>中位数与「第 10 名」要 10 本以上才成立；不到 10 本，这几个数只作参考，软件不下结论。</p>
              <p>首订中位数 ≥ 300 才判「够全职线」，同样要样本 ≥ 10 本。</p>
              <p>同质化三灯看三件事：标签重合几个、几本被你标了卖点撞车、几本开篇和你完全同字。取最差那一档。</p>
            </>
          }
        />
      </span>
    </div>
  )
}
