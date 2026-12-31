import type { GateItem, TopicBoard, TopicEvidence as TopicEvidenceInput, TopicScan } from '../lib/topicBoard'
import { RISK_LIST, TOPIC_RULE, clusterScans, emptyScan, filledScans, scanFilled, topicGate } from '../lib/topicBoard'
import { Badge, Btn } from './ui'

/**
 * 市场证据：四条证据 + 扫榜 + 避雷。
 *
 * 设计原则：不给人打分，只数「做过几件事」。
 * 四条证据（扫榜 ≥ 3 条、对标 ≥ 2 本、卖点 ≥ 15 字、避雷 ≥ 1 条）全过才算这一关立住；
 * 每条都能点，点一下就跳到能把它补上的地方——扫榜与避雷在本页，卖点在「核心卖点」，对标在「市场调研」。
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

  const setScan = (idx: number, key: keyof TopicScan, v: string) => {
    onChange({ ...board, scans: board.scans.map((s, i) => (i === idx ? { ...s, [key]: v } : s)) })
  }
  const addScan = () => onChange({ ...board, scans: [...board.scans, emptyScan()].slice(0, 60) })
  const removeScan = (idx: number) => onChange({ ...board, scans: board.scans.filter((_, i) => i !== idx) })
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
        <ul aria-label="四条证据" className="mt-2 grid grid-cols-2 gap-1.5">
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

      {/* 扫榜表：看到什么记什么，书名必填其余可后补 */}
      <div id="scan" className="scroll-mt-24">
        <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-small font-medium text-ink">
            扫榜观察
            <span className="ml-1 text-small font-normal text-ink-soft/85">（书名必填，≥ {TOPIC_RULE.scans} 条）</span>
          </span>
          <span className="flex items-center gap-2 text-micro text-ink-soft/85">
            <span data-testid="scan-count">
              已记 {scans} / {board.scans.length}
            </span>
            {!readOnly && (
              <Btn size="xs" variant="outline" onClick={addScan} disabled={board.scans.length >= 60}>
                加一条
              </Btn>
            )}
          </span>
        </div>
        {board.scans.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line px-3 py-3 text-center text-small text-ink-soft/85">
            去目标平台的榜上找 3 本同赛道的书，记下它们凭什么在榜上。
          </p>
        ) : (
          <div className="space-y-2">
            {board.scans.map((s, i) => (
              <div
                key={i}
                className={`rounded-lg border px-2.5 py-2 ${scanFilled(s) ? 'border-line/70 bg-surface' : 'border-dashed border-line bg-transparent'}`}
              >
                <div className="grid grid-cols-4 gap-1.5">
                  <input
                    value={s.book}
                    readOnly={readOnly}
                    aria-label={`扫榜第 ${i + 1} 条 书名`}
                    placeholder="书名 *"
                    onChange={(e) => setScan(i, 'book', e.target.value)}
                    className="col-span-4 h-7 rounded-md border border-line bg-paper/60 px-2 text-small text-ink outline-none focus:border-brand"
                  />
                  <input
                    value={s.platform}
                    readOnly={readOnly}
                    aria-label={`扫榜第 ${i + 1} 条 平台`}
                    placeholder="平台"
                    onChange={(e) => setScan(i, 'platform', e.target.value)}
                    className="h-7 rounded-md border border-line bg-paper/60 px-2 text-small text-ink outline-none focus:border-brand"
                  />
                  <input
                    value={s.genre}
                    readOnly={readOnly}
                    aria-label={`扫榜第 ${i + 1} 条 题材`}
                    placeholder="题材"
                    onChange={(e) => setScan(i, 'genre', e.target.value)}
                    className="h-7 rounded-md border border-line bg-paper/60 px-2 text-small text-ink outline-none focus:border-brand"
                  />
                  <input
                    value={s.point}
                    readOnly={readOnly}
                    aria-label={`扫榜第 ${i + 1} 条 爆款元素`}
                    placeholder="爆款元素"
                    onChange={(e) => setScan(i, 'point', e.target.value)}
                    className="h-7 rounded-md border border-line bg-paper/60 px-2 text-small text-ink outline-none focus:border-brand"
                  />
                  <input
                    value={s.pace}
                    readOnly={readOnly}
                    aria-label={`扫榜第 ${i + 1} 条 节奏`}
                    placeholder="节奏"
                    onChange={(e) => setScan(i, 'pace', e.target.value)}
                    className="h-7 rounded-md border border-line bg-paper/60 px-2 text-small text-ink outline-none focus:border-brand"
                  />
                  <input
                    value={s.hook}
                    readOnly={readOnly}
                    aria-label={`扫榜第 ${i + 1} 条 开篇钩子`}
                    placeholder="开篇钩子：第一段靠什么留住人"
                    onChange={(e) => setScan(i, 'hook', e.target.value)}
                    className="col-span-4 h-7 rounded-md border border-line bg-paper/60 px-2 text-small text-ink outline-none focus:border-brand"
                  />
                </div>
                {!readOnly && (
                  <div className="mt-1.5 flex justify-end">
                    <Btn size="xs" variant="ghost" onClick={() => removeScan(i)} aria-label={`删除第 ${i + 1} 条扫榜记录`}>
                      删除
                    </Btn>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {clusters.length > 0 && (
          <p className="mt-1.5 text-micro leading-relaxed text-ink-soft/85">
            你记的题材分布：{clusters.map((c) => `${c.genre} ×${c.count}`).join('、')}
            {clusters[0].count >= 3 ? ' —— 同一题材记到 3 本以上，说明这是你真正在看的赛道。' : ''}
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
        {board.risks.length === 0 && <p className="mt-1.5 text-micro text-ink-soft/85">一条都没勾，等于没做风险识别。</p>}
      </div>

      <p className="text-micro leading-relaxed text-ink-soft/85">
        卖点字数取上方「核心卖点」，对标本数取「市场调研」的对标表，扫榜与避雷在本页 —— 改任一处，四条证据立刻重算。
      </p>
    </div>
  )
}
