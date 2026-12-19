import { useMemo, useState } from 'react'
import { Badge, Btn, PageHeader, Section } from '../components/ui'
import { RISK_TERMS, levelText, scan, verdict, type RiskLevel } from '../lib/compliance'
import { useApp } from '../store/app'

const TONE: Record<RiskLevel, 'danger' | 'warn' | 'muted'> = { high: 'danger', medium: 'warn', low: 'muted' }

export function CompliancePage() {
  const { currentProjectId } = useApp()
  const [text, setText] = useState('')
  const hits = useMemo(() => scan(text), [text])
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
        desc="把选题名、简介、前三章贴进来，先看会不会被卡。命中不等于违规，只是提醒你「这里平台可能会问」。"
        actions={
          <Badge tone={v.level === 'none' ? 'muted' : v.level === 'high' ? 'danger' : v.level === 'medium' ? 'warn' : 'muted'}>
            {v.text}
          </Badge>
        }
      />

      <Section title="贴一段要发的东西" desc="不上传、不联网：全部在本机算，草稿不出这台电脑。">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={8}
          maxLength={4000}
          placeholder="例：《守夜人》——他能看见别人看不见的东西，直到那晚他看见了自己。"
          className="w-full resize-y rounded-lg border border-line bg-surface px-3 py-2 text-sm leading-relaxed text-ink outline-none focus:border-brand/60"
        />
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-small text-ink-soft/85">
          <span>{text.length} / 4000 字</span>
          <div className="flex gap-1.5">
            <Btn variant="ghost" className="h-7" onClick={() => setText('')} disabled={!text}>
              清空
            </Btn>
            {!currentProjectId && <span className="self-center">（未选项目，纯文本自查）</span>}
          </div>
        </div>
      </Section>

      {text.trim() && (
        <Section title="命中" desc={hits.length ? '按风险从高到低排，先改前三条就够' : '这一段没有命中已知风险词'}>
          {hits.length === 0 ? (
            <p className="text-small leading-relaxed text-ink-soft">
              没有命中不代表一定过审：涉政、涉黄、涉暴的判定远比词表复杂，发布前仍要自己读一遍。
            </p>
          ) : (
            <ul className="space-y-1.5">
              {hits.map((h) => (
                <li key={h.term} className="rounded-lg border border-line/70 bg-paper/50 px-2.5 py-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={TONE[h.level]}>{levelText(h.level)}风险</Badge>
                    <span className="text-small font-medium text-ink">{h.term}</span>
                    <span className="text-small text-ink-soft/85">{h.category}</span>
                  </div>
                  <p className="mt-1 text-small leading-relaxed text-ink-soft">{h.advice}</p>
                  <p className="mt-0.5 text-small leading-relaxed text-ink-soft/70">原文：{h.excerpt}</p>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      <Section title="词库" desc={`${RISK_TERMS.length} 条，按类目分组。词库由维护者统一维护；发现漏词请在反馈里写清原词和场景。`}>
        <div className="grid gap-3 sm:grid-cols-2">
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
      </Section>
    </div>
  )
}