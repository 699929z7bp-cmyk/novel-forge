import type { TopicBoard, TopicEvidence, TopicScan } from '../lib/topicBoard'
import {
  ADMIT_SCORE,
  RING_DEFS,
  RISK_LIST,
  TOPIC_RULE,
  clamp25,
  clusterScans,
  emptyScan,
  filledScans,
  gapToAdmit,
  ringTotal,
  scanFilled,
  topicGate,
} from '../lib/topicBoard'
import { Badge, Btn } from './ui'

/**
 * 四环评分 + 扫榜 + 避雷 + 准入判定。
 *
 * 设计原则（也是和墨稿桌面版不同的地方）：分数不手填结论，只填「你能拿出多少证据」；
 * 五项准入判定全在一处算，页头徽章、右栏、导出都读同一份 topicGate 结果。
 */
export function TopicRings({
  board,
  evidence,
  readOnly,
  onChange,
}: {
  board: TopicBoard
  /** 对标本数与卖点字数：都来自已有页面，不在这里重复录入 */
  evidence: TopicEvidence
  readOnly?: boolean
  onChange: (next: TopicBoard) => void
}) {
  const total = ringTotal(board.rings)
  const gate = topicGate(board, evidence)
  const scans = filledScans(board.scans)
  const clusters = clusterScans(board.scans).slice(0, 4)

  const setRing = (key: keyof TopicBoard['rings'], v: number) => {
    onChange({ ...board, rings: { ...board.rings, [key]: clamp25(v) } })
  }

  const setScan = (idx: number, key: keyof TopicScan, v: string) => {
    const next = board.scans.map((s, i) => (i === idx ? { ...s, [key]: v } : s))
    onChange({ ...board, scans: next })
  }

  const addScan = () => onChange({ ...board, scans: [...board.scans, emptyScan()].slice(0, 60) })
  const removeScan = (idx: number) => onChange({ ...board, scans: board.scans.filter((_, i) => i !== idx) })

  const toggleRisk = (risk: string) => {
    const has = board.risks.includes(risk)
    onChange({ ...board, risks: has ? board.risks.filter((r) => r !== risk) : [...board.risks, risk] })
  }

  return (
    <div className="space-y-5">
      {/* 总分行：一眼看到「够不够 80」 */}
      <div className="flex flex-wrap items-end gap-x-5 gap-y-2 rounded-xl border border-line/70 bg-paper/40 px-3.5 py-3">
        <div>
          <div className="text-label text-ink-soft/85">四环总分</div>
          <div className="flex items-baseline gap-1.5">
            <span data-testid="topic-total" className="font-mono text-stat font-semibold tabular-nums text-ink">
              {total}
            </span>
            <span className="text-small text-ink-soft/85">/ 100</span>
          </div>
        </div>
        <div className="flex-1 min-w-[180px]">
          <div className="mb-1 flex items-center gap-2 text-small">
            <span data-testid="topic-verdict">
              {gate.ok ? (
                <Badge tone="brand">准入：可以进②定调</Badge>
              ) : total < ADMIT_SCORE ? (
                <Badge tone="warn">还差 {gapToAdmit(total)} 分</Badge>
              ) : (
                <Badge tone="warn">分数够了，证据还差 {gate.total - gate.done} 项</Badge>
              )}
            </span>
            <span className="text-ink-soft/85">
              准入线 {ADMIT_SCORE} 分 · 五项证据 {gate.done}/{gate.total}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-line/60" role="presentation">
            <div
              className={`h-full rounded-full transition-[width] ${total >= ADMIT_SCORE ? 'bg-brand' : 'bg-warn-ink/60'}`}
              style={{ width: `${Math.min(100, total)}%` }}
            />
          </div>
        </div>
      </div>

      {/* 四环：滑块 + 每环满分标准 */}
      <div className="grid gap-3 sm:grid-cols-2">
        {RING_DEFS.map((r) => {
          const v = board.rings[r.key]
          return (
            <div key={r.key} className="rounded-xl border border-line/70 bg-surface px-3 py-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="flex items-baseline gap-1.5 text-small font-medium text-ink">
                  <span className="font-mono text-micro text-ink-soft/70">{r.no}</span>
                  {r.label}
                </span>
                <span className="font-mono text-small tabular-nums text-ink-soft">
                  <b className={v >= 20 ? 'text-brand' : v >= 12 ? 'text-ink' : 'text-ink-soft/70'}>{v}</b> / 25
                </span>
              </div>
              <p className="mt-0.5 text-micro leading-relaxed text-ink-soft/85">{r.hint}</p>
              <input
                type="range"
                min={0}
                max={25}
                step={1}
                value={v}
                disabled={readOnly}
                aria-label={`${r.label} 评分`}
                aria-valuetext={`${v} 分，满分 25`}
                onChange={(e) => setRing(r.key, Number(e.target.value))}
                style={{ accentColor: 'var(--color-brand)' }}
                className="mt-2 h-1.5 w-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
              />
              <p className="mt-1 text-micro leading-relaxed text-ink-soft/70">25 分 = {r.full}</p>
            </div>
          )
        })}
      </div>

      {/* 准入判定：五项逐条，缺哪项一眼看见 */}
      <div className="rounded-xl border border-line/70 bg-paper/40 px-3.5 py-3">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-small font-medium text-ink">准入判定</span>
          <span className="text-micro text-ink-soft/85">五项全过才解锁②定调；分数不是评分游戏，每项都要有证据</span>
        </div>
        <ul className="grid gap-1 sm:grid-cols-2" aria-label="准入五项">
          {gate.items.map((it) => (
            <li key={it.key} className="flex items-start gap-1.5 text-small leading-relaxed">
              <span aria-hidden="true" className={it.ok ? 'text-brand' : 'text-ink-soft/45'}>
                {it.ok ? '✓' : '○'}
              </span>
              <span className={it.ok ? 'text-ink-soft/85' : 'text-ink'}>
                {it.label}
                <span className="sr-only">{it.ok ? '，已满足' : '，未满足'}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>

      {/* 扫榜表：看到什么记什么，书名必填其余可后补 */}
      <div>
        <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-small font-medium text-ink">
            扫榜观察<span className="ml-1 text-small font-normal text-ink-soft/85">（≥ {TOPIC_RULE.scans} 条，书名必填）</span>
          </span>
          <span className="flex items-center gap-2 text-micro text-ink-soft/85">
            <span>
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
          <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-small text-ink-soft/80">
            还没有扫榜记录。去目标平台的榜上找 3 本同赛道的书，记下它们凭什么在榜上。
          </p>
        ) : (
          <div className="space-y-2">
            {board.scans.map((s, i) => (
              <div
                key={i}
                className={`rounded-lg border px-2.5 py-2 ${scanFilled(s) ? 'border-line/70 bg-surface' : 'border-dashed border-line bg-transparent'}`}
              >
                <div className="grid gap-1.5 sm:grid-cols-6">
                  <input
                    value={s.book}
                    readOnly={readOnly}
                    aria-label={`扫榜第 ${i + 1} 条 书名`}
                    placeholder="书名 *"
                    onChange={(e) => setScan(i, 'book', e.target.value)}
                    className="h-7 rounded-md border border-line bg-paper/60 px-2 text-small text-ink outline-none focus:border-brand sm:col-span-2"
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
                </div>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <input
                    value={s.hook}
                    readOnly={readOnly}
                    aria-label={`扫榜第 ${i + 1} 条 开篇钩子`}
                    placeholder="开篇钩子：第一段靠什么留住人"
                    onChange={(e) => setScan(i, 'hook', e.target.value)}
                    className="h-7 flex-1 rounded-md border border-line bg-paper/60 px-2 text-small text-ink outline-none focus:border-brand"
                  />
                  {!readOnly && (
                    <Btn size="xs" variant="ghost" onClick={() => removeScan(i)} aria-label={`删除第 ${i + 1} 条扫榜记录`}>
                      删除
                    </Btn>
                  )}
                </div>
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
      <div>
        <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-small font-medium text-ink">
            避雷识别<span className="ml-1 text-small font-normal text-ink-soft/85">（≥ {TOPIC_RULE.risks} 条）</span>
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
                className={`tap rounded-lg border px-2.5 py-1 text-small transition-colors ${
                  on
                    ? 'border-danger-line bg-danger-bg font-medium text-danger-ink-strong'
                    : 'border-line bg-surface text-ink-soft hover:border-ink-soft/40'
                } disabled:cursor-not-allowed disabled:opacity-60`}
              >
                {r}
              </button>
            )
          })}
        </div>
        {board.risks.length === 0 && <p className="mt-1.5 text-micro text-ink-soft/85">一条都没勾，等于没做风险识别。</p>}
      </div>

      <p className="text-micro leading-relaxed text-ink-soft/70">
        卖点 {evidence.pitchLen} 字、对标 {evidence.benchmarkCount} 本、扫榜 {scans} 条 —— 这三项分别来自「核心卖点」「对标」「本页」，改任一处这里的准入判定会立刻重算。
      </p>
    </div>
  )
}
