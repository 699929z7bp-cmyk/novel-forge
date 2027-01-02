import type { GateItem, TopicBoard, TopicEvidence as TopicEvidenceInput } from '../lib/topicBoard'
import { RISK_LIST, TOPIC_RULE, clusterScans, filledScans, scanFilled, topicGate } from '../lib/topicBoard'
import { Badge, Btn } from './ui'

/**
 * 市场证据：四条证据 + 扫榜 + 避雷。
 *
 * 设计原则：不给人打分，只数「做过几件事」。
 * 四条证据（扫榜 ≥ 3 条、对标 ≥ 2 本、卖点 ≥ 15 字、避雷 ≥ 1 条）全过才算这一关立住；
 * 每条都能点，点一下就跳到能把它补上的地方——避雷在本页，卖点在「核心卖点」，
 * 扫榜与对标在「市场调研」（扫榜只在这里报读数，录入归那页）。
 */
export function TopicEvidence({
  board,
  evidence,
  readOnly,
  onChange,
  onJump,
  bench,
}: {
  board: TopicBoard
  /** 对标本数与卖点字数：都来自已有页面，不在这里重复录入 */
  evidence: TopicEvidenceInput
  readOnly?: boolean
  onChange: (next: TopicBoard) => void
  onJump?: (key: GateItem['key']) => void
  /**
   * 对标台账的实数：几本、几本跟我同题材、字数中位多少。
   * 只作参照，不参与 topicGate（那条门槛只看本数，阈值不动）。
   */
  bench?: { count: number; same: number; medianWords: number; sampleEnough: boolean }
}) {
  const gate = topicGate(board, evidence)
  const scans = filledScans(board.scans)
  const clusters = clusterScans(board.scans).slice(0, 4)

  const toggleRisk = (risk: string) => {
    const has = board.risks.includes(risk)
    onChange({ ...board, risks: has ? board.risks.filter((r) => r !== risk) : [...board.risks, risk] })
  }

  return (
    <div className="space-y-4">
      {/* 四条证据：过了就是过了，没过就去补，不用先给自己打分 */}
      <div data-testid="topic-evidence" className="rounded-xl border border-line/70 bg-paper/40 px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-small font-medium text-ink">四条证据</span>
          <span className="flex items-center gap-2">
            <span data-testid="topic-verdict">
              {gate.ok ? <Badge tone="brand">证据齐</Badge> : <Badge tone="warn">差 {gate.total - gate.done} 项</Badge>}
            </span>
            <span data-testid="topic-total" className="text-small tabular-nums text-ink-soft/85">
              {gate.done}/{gate.total}
            </span>
          </span>
        </div>
        <ul aria-label="四条证据" className="mt-2 grid grid-cols-2 gap-1.5 cq-1col">
          {gate.items.map((it) => (
            <li key={it.key} className="min-w-0">
              <button
                type="button"
                data-testid={`ev-${it.key}`}
                aria-label={it.label}
                onClick={() => onJump?.(it.key)}
                disabled={!onJump}
                className={`min-h-7 flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-small transition-colors ${
                  it.ok
                    ? 'border-brand/35 bg-brand/[0.04] text-ink'
                    : 'border-line bg-surface text-ink hover:border-ink-soft/50'
                } disabled:cursor-default`}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <span aria-hidden="true" className={it.ok ? 'text-brand' : 'text-ink-soft/60'}>
                    {it.ok ? '✓' : '○'}
                  </span>
                  <span className="truncate">{it.name}</span>
                </span>
                <span className="shrink-0 tabular-nums text-ink-soft/85">
                  {it.has}/{it.need}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {bench && bench.count > 0 && (
          <p data-testid="topic-bench-line" className="mt-1.5 text-micro leading-relaxed text-ink-soft/85">
            对标 {bench.count} 本
            {bench.same > 0 ? ` · 同题材 ${bench.same} 本` : ''}
            {bench.medianWords > 0 ? ` · 字数中位 ${bench.medianWords} 万` : ''}
            {bench.sampleEnough ? '' : '（样本 < 10，只作参考）'}
          </p>
        )}
      </div>

      {/* 扫榜录入已搬到市场调研页：这里只报读数 + 给入口，数据仍是同一份 topicBoards.scans */}
      <div id="scan" className="scroll-mt-24 rounded-xl border border-line/70 bg-paper/40 px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-small font-medium text-ink">
            扫榜观察
            <span className="ml-1 text-small font-normal text-ink-soft/85">
              （≥ {TOPIC_RULE.scans} 条，在市场调研页录）
            </span>
          </span>
          <span className="flex items-center gap-2 text-micro text-ink-soft/85">
            <span data-testid="scan-count">
              已记 {scans} / {TOPIC_RULE.scans}
            </span>
            <Btn
              size="xs"
              variant={scans >= TOPIC_RULE.scans ? 'ghost' : 'outline'}
              onClick={() => onJump?.('scans')}
            >
              {scans >= TOPIC_RULE.scans ? '去改扫榜' : '去记 3 本'}
            </Btn>
          </span>
        </div>
        {board.scans.filter(scanFilled).length > 0 ? (
          <p className="mt-1.5 text-micro leading-relaxed text-ink-soft/85">
            已记：
            {board.scans
              .filter(scanFilled)
              .slice(0, 3)
              .map((s) => s.book)
              .join('、')}
            {board.scans.filter(scanFilled).length > 3 ? ' 等' : ''}
            {clusters.length > 0 ? ' · ' + clusters.map((c) => c.genre + ' ×' + c.count).join('、') : ''}
          </p>
        ) : (
          <p className="mt-1.5 text-micro leading-relaxed text-ink-soft/85">
            榜上那 3 本凭什么在榜上——书名、平台、爆款元素、节奏、开篇钩子，一并在市场调研页记。
          </p>
        )}
      </div>

      {/* 避雷：12 条，勾了就算「识别到」，不是「已解决」 */}
      <div id="risk" className="scroll-mt-24">
        <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-small font-medium text-ink">
            避雷识别
            <span className="ml-1 text-small font-normal text-ink-soft/85">（≥ {TOPIC_RULE.risks} 条）</span>
          </span>
          <span className="text-micro text-ink-soft/85">勾选 = 你看见了这个坑，不等于已经绕开</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {RISK_LIST.map((r) => {
            const on = board.risks.includes(r)
            return (
              <button
                key={r}
                type="button"
                disabled={readOnly}
                aria-pressed={on}
                onClick={() => toggleRisk(r)}
                className={`min-h-7 rounded-lg border px-2.5 py-1 text-small transition-colors ${
                  on
                    ? 'border-danger-line bg-danger-bg font-medium text-danger-ink-strong'
                    : 'border-line bg-surface text-ink-soft hover:border-ink-soft/60'
                } disabled:cursor-not-allowed disabled:opacity-60`}
              >
                {r}
              </button>
            )
          })}
        </div>
        {board.risks.length === 0 && (
          <p className="mt-1.5 text-micro text-ink-soft/85">还没勾。扫一眼这 12 条，勾上你担心的那几个。</p>
        )}
      </div>

    </div>
  )
}
