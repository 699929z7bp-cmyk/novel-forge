import { useMemo, useState } from 'react'
import { Badge, Btn, PageHeader, Section } from '../components/ui'
import { RISK_TERMS, levelText, scan, verdict, type RiskLevel } from '../lib/compliance'
import { useApp } from '../store/app'

const TONE: Record<RiskLevel, 'danger' | 'warn' | 'muted'> = { high: 'danger', medium: 'warn', low: 'muted' }

/**
 * 合规自查：本机词表提醒，不替平台判案。
 * 命中展示前后文 + 「这是人物名 / 设定术语」的忽略动作，词库默认收起，
 * 页头与页尾都强调自查不替代平台审核。
 */
export function CompliancePage() {
  const { currentProjectId } = useApp()
  const [text, setText] = useState('')
  const [ignored, setIgnored] = useState<string[]>([])
  const [showTerms, setShowTerms] = useState(false)
  const hits = useMemo(() => scan(text).filter((h) => !ignored.includes(h.term)), [text, ignored])
  const ignoredHits = useMemo(() => scan(text).filter((h) => ignored.includes(h.term)), [text, ignored])
  const v = verdict(hits)
  const groups = useMemo(() => {
    const m = new Map<string, typeof RISK_TERMS>()
    for (const t of RISK_TERMS) {
      const list = m.get(t.category) ?? []
      list.push(t)
      m.set(t.category, list)
    }
    return [...m.entries()]
  }, [])

  return (
    <div className="space-y-4">
      <PageHeader
        step="◍"
        title="合规自查"
        desc="把选题名、简介、前三章贴进来，看看有没有词会被平台多问一句。命中不等于违规，机器只提醒，判断和申诉都在你。"
        actions={
          <Badge tone={v.level === 'none' ? 'muted' : v.level === 'high' ? 'danger' : v.level === 'medium' ? 'warn' : 'muted'}>
            {v.text}
          </Badge>
        }
      />

      <div className="rounded-xl border border-warn-line bg-warn-bg/60 px-4 py-3 text-small leading-relaxed text-warn-ink">
        这是本机词表的<strong>自查提醒</strong>，不是平台审核结果，也不构成合规保证。涉政、涉黄、涉暴的判定远比词表复杂；最终以目标平台的规则与人工审核为准，发布前请自己通读一遍。
      </div>

      <Section title="贴一段要发的东西" desc="不上传、不联网：全部在本机算，草稿不出这台电脑。">
        <textarea
          aria-label="要检测的文本"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={8}
          maxLength={4000}
          placeholder="例：《守夜人》——他能看见别人看不见的东西，直到那晚他看见了自己。"
          className="w-full resize-y rounded-lg border border-line bg-surface px-3 py-2 text-sm leading-relaxed text-ink outline-none focus:border-brand/45"
        />
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-small text-ink-soft/85">
          <span>{text.length} / 4000 字</span>
          <div className="flex gap-1.5">
            <Btn variant="ghost" className="h-7" onClick={() => setText('')} disabled={!text}>清空</Btn>
            {!currentProjectId && <span className="self-center">（未选项目，纯文本自查）</span>}
          </div>
        </div>
      </Section>

      {text.trim() && (
        <Section
          title="命中"
          desc={hits.length ? '按风险从高到低排，先看前三条。点「这是人物名/设定」可把这一词在本段里忽略。' : '这一段没有命中已知风险词'}
        >
          {hits.length === 0 && ignoredHits.length === 0 ? (
            <p className="text-small leading-relaxed text-ink-soft">
              没有命中不代表一定过审：涉政、涉黄、涉暴的判定远比词表复杂，发布前仍要自己读一遍。
            </p>
          ) : (
            <>
              <ul className="space-y-1.5">
                {hits.map((h) => (
                  <li key={h.term} className="rounded-lg border border-line/70 bg-paper/50 px-2.5 py-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={TONE[h.level]}>{levelText(h.level)}风险</Badge>
                      <span className="text-small font-medium text-ink">{h.term}</span>
                      <span className="text-small text-ink-soft/85">{h.category}</span>
                    </div>
                    {/* 前后文：让命中能判断是不是人物名、设定术语，而不是孤立一个词 */}
                    <p className="mt-1 rounded-md border border-line/60 bg-surface/70 px-2 py-1 text-small leading-relaxed text-ink-soft">
                      上下文：{h.excerpt}
                    </p>
                    <p className="mt-1 text-small leading-relaxed text-ink-soft">{h.advice}</p>
                    <div className="mt-1.5">
                      <button
                        type="button"
                        onClick={() => setIgnored((prev) => [...prev, h.term])}
                        className="min-h-7 rounded-md border border-line/70 px-2 py-1 text-small text-ink-soft transition-colors hover:border-brand/45 hover:text-brand"
                      >
                        这是人物名 / 设定术语，忽略
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {ignoredHits.length > 0 && (
                <div className="mt-3 border-t border-line/60 pt-2">
                  <div className="flex flex-wrap items-center gap-2 text-small text-ink-soft/85">
                    <span>已忽略 {ignoredHits.length} 词（本段内不再提示）：{ignoredHits.map((h) => h.term).join('、')}</span>
                    <Btn size="xs" variant="ghost" onClick={() => setIgnored([])}>恢复全部</Btn>
                  </div>
                </div>
              )}
            </>
          )}
        </Section>
      )}

      <Section
        title="词库"
        desc={`${RISK_TERMS.length} 条，按类目分组。词库由维护者统一维护；发现漏词请在反馈里写清原词和场景。`}
        actions={<Btn size="sm" variant="ghost" onClick={() => setShowTerms((v) => !v)}>{showTerms ? '收起词库' : '展开词库'}</Btn>}
      >
        {!showTerms ? (
          <p className="text-small leading-relaxed text-ink-soft/85">
            词库默认收起 —— 自查时先看你自己的命中，别被整张词表带偏。需要核对某个词属于哪一类时再展开。
          </p>
        ) : (
          <div className="grid gap-3 grid-cols-2">
            {groups.map(([cat, list]) => (
              <div key={cat} className="rounded-lg border border-line/70 bg-paper/50 px-2.5 py-2">
                <div className="text-small font-medium text-ink">{cat}</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {list.map((t) => (
                    <span
                      key={t.term}
                      className={`rounded px-1.5 py-0.5 text-small ${
                        t.level === 'high'
                          ? 'bg-danger-bg text-danger-ink'
                          : t.level === 'medium'
                            ? 'bg-warn-bg text-warn-ink-soft'
                            : 'bg-line/40 text-ink-soft'
                      }`}
                    >
                      {t.term}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>

      <div className="panel px-4 py-3 text-small leading-relaxed text-ink-soft">
        再说一次：自查只是本机提醒，<strong className="text-ink">不替代平台审核</strong>。命中可以忽略、可以忽略错，平台该卡还是会卡；发布前通读一遍，比任何词表都可靠。
      </div>
    </div>
  )
}
