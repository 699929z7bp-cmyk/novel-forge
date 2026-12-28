import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { ChapterRow } from '../db/types'
import { countWords } from '../lib/rules'
import { measureStyle, styleNotes } from '../lib/directionBrief'
import { petPhrases, repeatSentences, sameOpeners } from '../lib/style'
import { Badge, Section } from './ui'

const clip = (s: string, n = 26) => (countWords(s) > n ? s.slice(0, n) + '…' : s)

const goChapter = (index: number, hit?: string) =>
  `/manuscript?index=${index}${hit ? `&hit=${encodeURIComponent(hit)}` : ''}`

/** 空列表时的一句话，各块不同，别让三块都显示「暂无数据」 */
function Empty({ children }: { children: string }) {
  return <p className="rounded-lg border border-dashed border-line px-2.5 py-3 text-small leading-relaxed text-ink-soft/85">{children}</p>
}

const adoptedKey = (projectId: number) => `nf:style-adopted-${projectId}`
function readAdopted(projectId: number): string[] {
  try {
    const raw = localStorage.getItem(adoptedKey(projectId))
    return raw ? (JSON.parse(raw) as string[]) : []
  } catch {
    return []
  }
}

/**
 * 文风体检（重复句 / 偏密的词 / 雷同段首）与文风对照（方向页选的 vs 实际写的）合成一张卡。
 * 两件事问的是同一个问题 —— 写出来的句子像不像你要的样子；分成两张卡只让人多滚一次。
 * 体检不进待处理计数：这三样是「回头看一眼」，不是「必须改」。
 */
export function StylePanel({
  chapters,
  style,
  line,
  projectId,
}: {
  chapters: ChapterRow[]
  style?: string
  line?: string
  projectId: number
}) {
  const [tab, setTab] = useState<'report' | 'compare'>('report')

  const data = useMemo(() => {
    const withText = chapters.filter((c) => c.content.trim())
    return {
      words: withText.reduce((n, c) => n + countWords(c.content), 0),
      reps: repeatSentences(withText, 8, 5),
      pets: petPhrases(withText, 8),
      opens: sameOpeners(withText, 3, 5),
    }
  }, [chapters])
  const clean = data.reps.length === 0 && data.pets.length === 0 && data.opens.length === 0
  const found = data.reps.length + data.pets.length + data.opens.length

  const m = useMemo(() => measureStyle(chapters), [chapters])
  const notes = useMemo(() => (style ? styleNotes(style, m) : []), [style, m])
  const [adopted, setAdopted] = useState<string[]>(() => readAdopted(projectId))
  useEffect(() => setAdopted(readAdopted(projectId)), [projectId])
  const toggleAdopt = (key: string) => {
    setAdopted((prev) => {
      const next = prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]
      localStorage.setItem(adoptedKey(projectId), JSON.stringify(next))
      return next
    })
  }
  const pct = (x: number) => `${Math.round(x * 100)}%`

  return (
    <Section
      title="文风"
      desc="机器只数不判：重复句、偏密的词、雷同段首；顺带看看方向页定的文风，跟实际写出来的句子对不对得上。"
      actions={
        <div className="flex items-center gap-1">
          {(
            [
              ['report', '体检'],
              ['compare', '对照'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              aria-pressed={tab === k}
              className={`rounded-md px-2 py-0.5 text-small transition-colors ${
                tab === k ? 'bg-paper-deep font-medium text-ink' : 'text-ink-soft/85 hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      }
    >
      {tab === 'report' ? (
        <>
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <span className="text-small text-ink-soft">全本 {data.words.toLocaleString()} 字 · 数出来只是提醒回头看一眼</span>
            <Badge tone={clean ? 'brand' : 'neutral'}>{clean ? '没抓到明显重复' : `${found} 项可看`}</Badge>
          </div>
          <div className="grid gap-3 grid-cols-3">
            <div className="space-y-2 rounded-lg border border-line bg-paper/50 p-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-small font-medium">重复句</span>
                <span className="text-small tabular-nums text-ink-soft">{data.reps.length} 处</span>
              </div>
              {data.reps.length ? (
                <ol className="space-y-1.5">
                  {data.reps.map((r) => (
                    <li key={r.text} className="leading-relaxed">
                      <Link
                        to={goChapter(r.chapterIndex, r.text.slice(0, 20))}
                        className="block text-small text-ink hover:text-brand"
                        title={`出现在第 ${r.chapters.join('、')} 章`}
                      >
                        「{clip(r.text)}」
                      </Link>
                      <div className="text-small text-ink-soft/85">
                        ×{r.count} · 第 {r.chapters.join('、')} 章
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <Empty>没有两句以上完全一样的长句（按 ≥8 字算）。</Empty>
              )}
            </div>

            <div className="space-y-2 rounded-lg border border-line bg-paper/50 p-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-small font-medium">偏密的词</span>
                <span className="text-small tabular-nums text-ink-soft">每千字</span>
              </div>
              {data.pets.length ? (
                <ul className="flex flex-wrap gap-1.5">
                  {data.pets.map((p) => (
                    <li key={p.word}>
                      <Link
                        to={goChapter(p.chapterIndex, p.word)}
                        title={`第 ${p.chapterIndex} 章起反复出现，共 ${p.count} 次`}
                        className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5 text-small text-ink transition-[color,background-color,border-color] hover:border-brand/45 hover:text-brand"
                      >
                        {p.word}
                        <span className="tabular-nums text-small text-ink-soft">{p.per1000}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>同一串全本至少 3 次、且每千字两次以上才会列。</Empty>
              )}
              <p className="text-small leading-relaxed text-ink-soft/85">
                数字是每千字出现次数。人名、地名反复出现通常正常，看的是有没有该换的说法。
              </p>
            </div>

            <div className="space-y-2 rounded-lg border border-line bg-paper/50 p-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-small font-medium">雷同段首</span>
                <span className="text-small tabular-nums text-ink-soft">{data.opens.length} 串</span>
              </div>
              {data.opens.length ? (
                <ol className="space-y-1.5">
                  {data.opens.map((o) => (
                    <li key={`${o.chapterIndex}-${o.opener}-${o.length}`}>
                      <Link
                        to={goChapter(o.chapterIndex, o.opener)}
                        className="block text-small leading-relaxed text-ink hover:text-brand"
                      >
                        第 {o.chapterIndex} 章 · 连着 {o.length} 段都以「{o.opener}」开头
                      </Link>
                    </li>
                  ))}
                </ol>
              ) : (
                <Empty>没有连着三段用同两个字开头。</Empty>
              )}
              <p className="text-small leading-relaxed text-ink-soft/85">只按段落前两字算，单句成段的不参与。</p>
            </div>
          </div>
        </>
      ) : !style ? (
        <p className="text-small leading-relaxed text-ink-soft">
          方向页还没定文风，没得对照。
          <Link to="/direction" className="ml-1 font-medium text-brand underline">
            去②方向定一个
          </Link>
        </p>
      ) : m.words < 500 ? (
        <p className="text-small leading-relaxed text-ink-soft">
          已写 {m.words} 字，样本太少（低于 500 字），量句长没有意义。先写够一章再看。
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-small tabular-nums text-ink-soft">
            <span>
              方向选的是 <b className="text-ink">{style}</b>
            </span>
            <span>平均句长 {m.avgSentence} 字</span>
            <span>长句（≥35 字）{pct(m.longShare)}</span>
            <span>短句（≤10 字）{pct(m.shortShare)}</span>
            <span>平均段长 {m.avgPara} 字</span>
            <span>
              {m.chapters} 章 · {m.words.toLocaleString()} 字
            </span>
          </div>
          {notes.length === 0 ? (
            <p className="mt-2 text-small leading-relaxed text-success-ink">和「{style}」对得上：没有需要提醒的地方。</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {notes.map((n) => {
                const on = adopted.includes(n.key)
                return (
                  <li
                    key={n.key}
                    className={`rounded-lg border px-3 py-2 text-small leading-relaxed ${
                      on ? 'border-success-line bg-success-bg/50 text-success-ink' : 'border-warn-line bg-warn-bg text-warn-ink'
                    }`}
                  >
                    <p>{n.text}</p>
                    <p className="mt-0.5 text-micro opacity-75">{n.evidence}</p>
                    <div className="mt-1.5 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleAdopt(n.key)}
                        aria-pressed={on}
                        className="inline-flex h-6 items-center rounded-md border border-line bg-paper/70 px-2 text-small text-ink-soft transition-colors hover:border-brand hover:text-brand"
                      >
                        {on ? '✓ 已采纳' : '采纳这条'}
                      </button>
                      {on && <span className="text-small text-ink-soft/85">已记下，按这个方向调整正文</span>}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          {line && <p className="mt-2 text-micro text-ink-soft/85">方向：{line}</p>}
        </>
      )}
    </Section>
  )
}
