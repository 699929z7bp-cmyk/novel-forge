import { useMemo, useState } from 'react'
import type { CharacterRow, RelationRow } from '../db/types'
import { buildTimeline } from '../lib/relationTimeline'

/**
 * 关系演进（B11 / C-P2-5）：按章看关系长出来的节奏。
 *
 * 关系表只答「现在谁和谁是什么」，答不了「他们原来不是这样」。
 * 这里把每条关系钉在 `sinceChapter` 上：横轴是章，柱子高低是这一章新连了几条，下面按章列条目。
 *
 * 不猜：没标建立章的关系单独一桶「未标章」；章号超过现有章数的照原号列出并标「计划中」。
 */
export function RelationTimeline({
  characters,
  relations,
  chapterTotal,
}: {
  characters: CharacterRow[]
  relations: RelationRow[]
  chapterTotal: number
}) {
  const t = useMemo(() => buildTimeline(characters, relations, chapterTotal), [characters, relations, chapterTotal])
  const [pick, setPick] = useState<number | null | 'all'>('all')

  if (t.buckets.length === 0) {
    return (
      <p className="mt-2 rounded-lg border border-dashed border-line px-3 py-6 text-center text-small text-ink-soft">
        还没有关系可排：先去下面的关系区连一条，再回来看它长在哪一章。
      </p>
    )
  }

  /** 横轴：1..最大章号（超过 40 章只画有关系的那些，避免一条柱子一像素） */
  const axis = useMemo(() => {
    const max = Math.min(t.maxChapter, 40)
    const cols: number[] = []
    if (t.maxChapter <= 40) for (let i = 1; i <= max; i++) cols.push(i)
    else for (const ch of [...t.counts.keys()].sort((a, b) => a - b)) cols.push(ch)
    return cols
  }, [t])

  const shown = pick === 'all' ? t.buckets : t.buckets.filter((b) => b.chapter === pick)

  return (
    <div data-testid="nf-timeline">
      <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-small text-ink-soft">
        <span data-testid="nf-timeline-stat">
          已标建立章 <b className="font-medium text-ink">{t.marked}</b> 条 · 没标{' '}
          <b className="font-medium text-ink">{t.unmarked}</b> 条 · 覆盖到第{' '}
          <b className="font-medium text-ink">{t.maxChapter}</b> 章
          {chapterTotal > 0 && <span className="text-ink-soft/85">（这本书现在 {chapterTotal} 章）</span>}
        </span>
        {pick !== 'all' && (
          <button
            type="button"
            onClick={() => setPick('all')}
            className="min-h-7 rounded-md border border-line px-2 py-0.5 text-small text-ink-soft hover:text-ink"
          >
            看全部
          </button>
        )}
      </div>

      {/* 横轴：柱子高度 = 该章新连几条 */}
      {/* 0.5.6：60 章时 gap-1（4px）本身就要吃掉 236px，珠子只能挤到 6px。
          间距压到 1px、珠子随宽度真自适应，960 下 60 章每柱约 9px，仍能点中。 */}
      <div className="mt-2 flex items-end gap-px rounded-lg border border-line bg-surface px-2 pb-1 pt-2">
        {axis.map((ch) => {
          const n = t.counts.get(ch) ?? 0
          const on = pick === ch
          const h = n ? 8 + Math.round((n / t.busiest) * 42) : 4
          return (
            <button
              key={ch}
              type="button"
              data-testid={`nf-timeline-bar-${ch}`}
              aria-pressed={on}
              aria-label={`第 ${ch} 章：${n} 条新关系`}
              title={`第 ${ch} 章：${n} 条${n ? '' : '（这一章没有新关系）'}`}
              onClick={() => setPick(on ? 'all' : ch)}
              className="min-h-7 group flex min-w-0 max-w-[28px] flex-1 flex-col items-center justify-end gap-0.5"
            >
              <span
                className={`w-2.5 rounded-sm transition-colors ${
                  n === 0 ? 'bg-line/50' : on ? 'bg-brand' : 'bg-brand/45 group-hover:bg-brand/100'
                }`}
                style={{ height: h }}
              />
              <span
                className={`text-[9px] leading-none ${on ? 'text-brand' : 'text-ink-soft/60'}`}
                style={{ visibility: ch === 1 || ch % 5 === 0 || on ? 'visible' : 'hidden' }}
              >
                {ch}
              </span>
            </button>
          )
        })}
        {t.unmarked > 0 && (
          <button
            type="button"
            data-testid="nf-timeline-bar-none"
            aria-pressed={pick === null}
            onClick={() => setPick(pick === null ? 'all' : null)}
            className={`min-h-7 ml-1 shrink-0 rounded border px-1.5 py-0.5 text-micro ${
              pick === null ? 'border-warn-line-strong bg-warn-bg text-warn-ink-soft' : 'border-line text-ink-soft hover:text-ink'
            }`}
            title="这些关系没填建立章"
          >
            未标章 {t.unmarked}
          </button>
        )}
      </div>

      <div className="mt-2 space-y-2">
        {shown.map((b) => (
          <div key={String(b.chapter)} data-testid="nf-timeline-bucket" className="rounded-lg border border-line bg-surface/60 px-2.5 py-1.5">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-small font-medium text-ink">
                {b.chapter == null ? '未标建立章' : `第 ${b.chapter} 章`}
              </span>
              {b.planned && (
                <span className="rounded border border-line px-1 text-micro text-ink-soft" title="章号超出这本书现有章数">
                  计划中
                </span>
              )}
              <span className="text-micro text-ink-soft/85">{b.items.length} 条新关系</span>
            </div>
            <ul className="mt-1 space-y-0.5">
              {b.items.map((it) => (
                <li key={it.id} data-testid="nf-timeline-item" className="flex flex-wrap items-baseline gap-1.5 text-small">
                  <span className="text-ink">{it.fromName}</span>
                  <span className="text-ink-soft/60">—</span>
                  <span className="rounded border border-line px-1 text-micro text-ink-soft">{it.type}</span>
                  <span className="text-ink-soft/60">→</span>
                  <span className="text-ink">{it.toName}</span>
                  {it.note && <span className="truncate text-micro text-ink-soft/85">「{it.note}」</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <p className="mt-1.5 text-micro leading-relaxed text-ink-soft/85">
        柱子高低 = 这一章新连了几条关系；点一下只看那一章。同一对人可以在多章各有一条（先盟友后对立），图上按章分开算。
      </p>
    </div>
  )
}
