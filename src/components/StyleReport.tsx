import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import type { ChapterRow } from '../db/types'
import { countWords } from '../lib/rules'
import { petPhrases, repeatSentences, sameOpeners } from '../lib/style'
import { Badge, Section } from './ui'

const clip = (s: string, n = 26) => (countWords(s) > n ? s.slice(0, n) + '…' : s)

const goChapter = (index: number, hit?: string) =>
  `/manuscript?index=${index}${hit ? `&hit=${encodeURIComponent(hit)}` : ''}`

/** 空列表时的一句话，各块不同，别让三块都显示「暂无数据」 */
function Empty({ children }: { children: string }) {
  return <p className="rounded-lg border border-dashed border-line px-2.5 py-3 text-[11px] leading-relaxed text-ink-soft/85">{children}</p>
}

/**
 * 文风体检：重复句 / 偏密的词 / 雷同段首。
 * 放在修订页而不是做成第五类校验 —— 这三样是「回头看」不是「必须改」，不该混进待处理计数。
 */
export function StyleReport({ chapters }: { chapters: ChapterRow[] }) {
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

  return (
    <Section
      title="文风体检"
      desc={`三样机器只会数、不会判：重复句、出现得偏密的词、连着几段同一个开头。全本 ${data.words.toLocaleString()} 字，数出来只是提醒你回头看一眼。`}
      actions={<Badge tone={clean ? 'brand' : 'neutral'}>{clean ? '没抓到明显重复' : data.reps.length + data.pets.length + data.opens.length + ' 项可看'}</Badge>}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-2 rounded-lg border border-line bg-paper/50 p-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] font-medium">重复句</span>
            <span className="text-[10px] tabular-nums text-ink-soft">{data.reps.length} 处</span>
          </div>
          {data.reps.length ? (
            <ol className="space-y-1.5">
              {data.reps.map((r) => (
                <li key={r.text} className="leading-relaxed">
                  <Link
                    to={goChapter(r.chapterIndex, r.text.slice(0, 20))}
                    className="block text-[11px] text-ink hover:text-brand"
                    title={`出现在第 ${r.chapters.join('、')} 章`}
                  >
                    「{clip(r.text)}」
                  </Link>
                  <div className="text-[10px] text-ink-soft/85">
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
            <span className="text-[11px] font-medium">偏密的词</span>
            <span className="text-[10px] tabular-nums text-ink-soft">每千字</span>
          </div>
          {data.pets.length ? (
            <ul className="flex flex-wrap gap-1.5">
              {data.pets.map((p) => (
                <li key={p.word}>
                  <Link
                    to={goChapter(p.chapterIndex, p.word)}
                    title={`第 ${p.chapterIndex} 章起反复出现，共 ${p.count} 次`}
                    className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5 text-[11px] text-ink transition-[color,background-color,border-color] hover:border-brand/40 hover:text-brand"
                  >
                    {p.word}
                    <span className="tabular-nums text-[10px] text-ink-soft">{p.per1000}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>同一串全本至少 3 次、且每千字两次以上才会列。</Empty>
          )}
          <p className="text-[10px] leading-relaxed text-ink-soft/85">
            数字是每千字出现次数。人名、地名反复出现通常正常，看的是有没有该换的说法。
          </p>
        </div>

        <div className="space-y-2 rounded-lg border border-line bg-paper/50 p-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] font-medium">雷同段首</span>
            <span className="text-[10px] tabular-nums text-ink-soft">{data.opens.length} 串</span>
          </div>
          {data.opens.length ? (
            <ol className="space-y-1.5">
              {data.opens.map((o) => (
                <li key={`${o.chapterIndex}-${o.opener}-${o.length}`}>
                  <Link
                    to={goChapter(o.chapterIndex, o.opener)}
                    className="block text-[11px] leading-relaxed text-ink hover:text-brand"
                  >
                    第 {o.chapterIndex} 章 · 连着 {o.length} 段都以「{o.opener}」开头
                  </Link>
                </li>
              ))}
            </ol>
          ) : (
            <Empty>没有连着三段用同两个字开头。</Empty>
          )}
          <p className="text-[10px] leading-relaxed text-ink-soft/85">只按段落前两字算，单句成段的不参与。</p>
        </div>
      </div>
    </Section>
  )
}
