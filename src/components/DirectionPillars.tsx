import type { DirectionProfile } from '../db/types'
import {
  PILLAR_DEFS,
  PILLAR_GATE_PCT,
  overallPct,
  pillarGate,
  pillarValues,
  pillarsOf,
} from '../lib/directionPillars'
import { Badge } from './ui'

/**
 * 五支柱定调面板。
 *
 * 17 个空位里有 4 个直接派生自方向页已有内容（一句话定位 / 作品类型 / 视角 / 哪里不一样），
 * 只显示不可编辑，并标明「来自哪」——不让人把同一件事填两遍。
 * 其余 13 个才是真需要补的：主题、简介、受众四项、视角规则、节奏、情绪三项、卖点清单、证据。
 */
export function DirectionPillars({
  dir,
  project,
  readOnly,
  onPatch,
}: {
  dir: Partial<DirectionProfile>
  project: { genreGroup?: string; subGenres?: string[] }
  readOnly?: boolean
  onPatch: (pillars: Record<string, string>) => void
}) {
  const values = pillarValues(dir, project)
  const list = pillarsOf(values)
  const pct = overallPct(list)
  const gate = pillarGate(list)

  const setValue = (key: string, v: string) => {
    onPatch({ ...(dir.pillars ?? {}), [key]: v })
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-line/70 bg-paper/40 px-3.5 py-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <div>
            <div className="text-label text-ink-soft/85">五支柱进度</div>
            <div className="flex items-baseline gap-1.5">
              <span data-testid="pillar-overall" className="font-mono text-stat font-semibold tabular-nums text-ink">
                {pct}%
              </span>
              <span className="text-small text-ink-soft/85">
                {list.reduce((a, p) => a + p.filled, 0)} / {list.reduce((a, p) => a + p.filledOf, 0)} 项
              </span>
            </div>
          </div>
          <div className="min-w-[220px] flex-1">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-line/60" role="presentation">
              <div
                className={`h-full rounded-full transition-[width] ${gate.ok ? 'bg-brand' : pct >= PILLAR_GATE_PCT ? 'bg-brand/60' : 'bg-warn-ink/60'}`}
                style={{ width: `${Math.min(100, pct)}%` }}
              />
            </div>
            <p data-testid="pillar-gate" className="mt-1.5 text-small leading-relaxed text-ink-soft">
              {gate.ok ? (
                <Badge tone="brand">五支柱达标：定调齐、整体过 {PILLAR_GATE_PCT}%</Badge>
              ) : (
                <>门槛：定调支柱必须齐，整体 ≥ {PILLAR_GATE_PCT}%。{gate.reasons.join('；')}</>
              )}
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {list.map((p) => {
          const def = PILLAR_DEFS.find((d) => d.key === p.key)!
          return (
            <div
              key={p.key}
              data-testid={`pillar-${p.key}`}
              className="rounded-xl border border-line/70 bg-surface px-3.5 py-3"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="flex items-baseline gap-1.5">
                  <span className="font-mono text-micro text-ink-soft/70">{p.no}</span>
                  <span className="text-small font-semibold text-ink">{p.label}</span>
                  <span className="text-micro text-ink-soft/80">{p.hint}</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    data-testid={`pillar-${p.key}-pct`}
                    className={`font-mono text-small tabular-nums ${p.pct === 100 ? 'text-brand' : p.pct >= 50 ? 'text-ink' : 'text-ink-soft/70'}`}
                  >
                    {p.pct}%
                  </span>
                  <span className="text-micro text-ink-soft/70">
                    {p.filled}/{p.filledOf}
                  </span>
                </span>
              </div>

              {p.missing.length ? (
                <p className="mt-1 text-micro leading-relaxed text-warn-ink">
                  缺：{p.missing.join(' / ')}
                </p>
              ) : (
                <p className="mt-1 text-micro leading-relaxed text-brand">这一支柱已齐</p>
              )}

              <div className="mt-2 space-y-2">
                {def.items.map((item) => {
                  const val = values[item.key] ?? ''
                  if (item.from) {
                    return (
                      <div key={item.key} className="rounded-lg bg-paper/50 px-2 py-1.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-micro text-ink-soft/85">{item.label}</span>
                          <span className="text-micro text-ink-soft/60">来自「{item.fromLabel}」</span>
                        </div>
                        <p className={`mt-0.5 text-small leading-relaxed ${val.trim() ? 'text-ink' : 'text-ink-soft/60'}`}>
                          {val.trim() || '（还没填，去上面那一节填）'}
                        </p>
                      </div>
                    )
                  }
                  return (
                    <label key={item.key} className="block">
                      <span className="mb-0.5 block text-micro text-ink-soft/85">
                        {item.label}
                        {val.trim() ? <span className="ml-1 text-brand">✓</span> : null}
                      </span>
                      {item.kind === 'lines' || item.kind === 'textarea' ? (
                        <textarea
                          value={val}
                          readOnly={readOnly}
                          rows={item.kind === 'lines' ? 3 : 2}
                          aria-label={`五支柱 ${p.label} ${item.label}`}
                          placeholder={item.hint}
                          onChange={(e) => setValue(item.key, e.target.value)}
                          className="w-full rounded-md border border-line bg-paper/60 px-2 py-1.5 text-small leading-relaxed text-ink outline-none focus:border-brand disabled:opacity-60"
                        />
                      ) : (
                        <input
                          value={val}
                          readOnly={readOnly}
                          aria-label={`五支柱 ${p.label} ${item.label}`}
                          placeholder={item.hint}
                          onChange={(e) => setValue(item.key, e.target.value)}
                          className="h-7 w-full rounded-md border border-line bg-paper/60 px-2 text-small text-ink outline-none focus:border-brand disabled:opacity-60"
                        />
                      )}
                    </label>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>

      <p className="text-micro leading-relaxed text-ink-soft/70">
        百分比全部由字段推导，没有一项是手填的；带「来自」的 4 项与方向 10 字段共用同一份数据，改一处两边都变。
      </p>
    </div>
  )
}
