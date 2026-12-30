import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { db, now } from '../db/db'
import type { ContractMode, ContractRow } from '../db/types'
import { Badge, Btn, EmptyHint, Field, Input, PageHeader, Section, Select, Textarea } from '../components/ui'
import { ConfirmButton } from '../components/ConfirmButton'
import { contractTotals, daysUntil, expiryState, payByWords } from '../lib/contract'
import { useApp } from '../store/app'

const MODES: ContractMode[] = ['保底', '买断', '分成', '保底+分成']

const today = (): string => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const money = (n: number): string => '¥' + n.toLocaleString('zh-CN')

const expiryBadge = (date: string, remindDays = 60) => {
  const st = expiryState(date, today(), remindDays)
  const d = daysUntil(date, today())
  if (st === 'none') return <Badge tone="muted">未定期</Badge>
  if (st === 'expired') return <Badge tone="danger">已到期 {Math.abs(d!)} 天</Badge>
  if (st === 'soon') return <Badge tone="warn">{d} 天后到期</Badge>
  return <Badge tone="brand">还剩 {d} 天</Badge>
}

function ContractCard({ row, words }: { row: ContractRow; words: number }) {
  const [draft, setDraft] = useState<ContractRow>(row)
  const [saved, setSaved] = useState(false)
  const [showAttach, setShowAttach] = useState(false)
  const [showPay, setShowPay] = useState(false)
  const [attName, setAttName] = useState('')
  const [attSource, setAttSource] = useState<'local' | 'cloud'>('local')
  const [payDate, setPayDate] = useState(today())
  const [payAmount, setPayAmount] = useState('')
  const [payNote, setPayNote] = useState('')
  const patch = (p: Partial<ContractRow>) => setDraft((d) => ({ ...d, ...p }))

  const persist = async (next: ContractRow) => {
    await db.contracts.update(row.id!, { ...next, updatedAt: now() })
    setDraft(next)
    setSaved(true)
    window.setTimeout(() => setSaved(false), 1600)
  }
  const save = async () => {
    await persist({ ...draft, platform: draft.platform.trim(), note: draft.note.trim() })
  }

  const addAttachment = async () => {
    const name = attName.trim()
    if (!name) return
    await persist({ ...draft, attachments: [...(draft.attachments ?? []), { name, source: attSource }] })
    setAttName('')
  }
  const removeAttachment = async (i: number) => {
    await persist({ ...draft, attachments: (draft.attachments ?? []).filter((_, k) => k !== i) })
  }
  const addPayment = async () => {
    const amount = Math.max(0, Number(payAmount) || 0)
    if (amount <= 0) return
    await persist({ ...draft, payments: [...(draft.payments ?? []), { at: payDate, amount, note: payNote.trim() }] })
    setPayAmount('')
    setPayNote('')
  }
  const removePayment = async (i: number) => {
    await persist({ ...draft, payments: (draft.payments ?? []).filter((_, k) => k !== i) })
  }

  const pay = payByWords(words, draft.perThousand)
  const payments = draft.payments ?? []
  const paidTotal = payments.reduce((n, p) => n + p.amount, 0)
  const remind = draft.remindDays ?? 60
  /** 到期状态用 Badge 单列显示，不再埋在数字里；提醒天数可调 */
  const dLeft = daysUntil(draft.copyrightUntil, today())
  const dueBadge = expiryBadge(draft.copyrightUntil, remind)

  return (
    <Section
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span className="truncate">{draft.platform || '未填平台'}</span>
          <Badge tone="muted">{draft.mode}</Badge>
          {dueBadge}
        </span>
      }
      desc={`签约 ${draft.signedAt || '未填'} · 按已写 ${words.toLocaleString()} 字可结 ${money(pay)} · 已到账 ${money(paidTotal)}`}
      actions={
        <ConfirmButton
          onConfirm={() => db.contracts.delete(row.id!)}
          itemName={draft.platform || '这条合同'}
          title="删除合同记录（书本身不动）"
          className="text-small text-ink-soft/85 hover:text-danger-ink"
        >
          删除
        </ConfirmButton>
      }
    >
      <div className="grid gap-3 grid-cols-2">
        <Field label="平台 / 甲方">
          <Input value={draft.platform} onChange={(e) => patch({ platform: e.target.value })} placeholder="例如：番茄 / 起点 / 某影视公司" />
        </Field>
        <Field label="合同形式">
          <Select value={draft.mode} onChange={(e) => patch({ mode: e.target.value as ContractMode })}>
            {MODES.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </Select>
        </Field>
        <Field label="保底 / 买断金额（元）" hint="分成合同填 0">
          <Input
            type="number"
            min={0}
            value={draft.guarantee || ''}
            onChange={(e) => patch({ guarantee: Math.max(0, Number(e.target.value) || 0) })}
          />
        </Field>
        <Field label="千字稿费（元 / 千字）" hint="按已写字数结，不按目标字数">
          <Input
            type="number"
            min={0}
            value={draft.perThousand || ''}
            onChange={(e) => patch({ perThousand: Math.max(0, Number(e.target.value) || 0) })}
          />
        </Field>
        <Field label="分成比例（%）" hint="55 就是 55%，没有订阅数据时不估算收入">
          <Input
            type="number"
            min={0}
            max={100}
            value={draft.sharePercent || ''}
            onChange={(e) => patch({ sharePercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })}
          />
        </Field>
        <Field label="签约日期">
          <Input type="date" value={draft.signedAt} onChange={(e) => patch({ signedAt: e.target.value })} />
        </Field>
        <Field label="版权 / 授权到期" hint={`到期前 ${remind} 天提醒`}>
          <Input type="date" value={draft.copyrightUntil} onChange={(e) => patch({ copyrightUntil: e.target.value })} />
        </Field>
        <Field label="提前提醒天数" hint="到期前多少天开始标黄">
          <Input
            type="number"
            min={1}
            max={365}
            value={remind}
            onChange={(e) => patch({ remindDays: Math.min(365, Math.max(1, Number(e.target.value) || 60)) })}
          />
        </Field>
        {dLeft != null && (
          <div className="col-span-2">
            <div className="rounded-lg border border-line/70 bg-paper/50 px-3 py-2 text-small leading-relaxed text-ink-soft">
              到期提醒：{dueBadge}　·　{dLeft < 0 ? '已过期，续约或另签一条' : dLeft <= remind ? '进入提醒窗口，尽早联系平台' : '时间充裕，到期前再处理'}
            </div>
          </div>
        )}
        <Field label="备注" className="col-span-2">
          <Textarea grow rows={2} value={draft.note} onChange={(e) => patch({ note: e.target.value })} placeholder="结算方式、扣税、续约条件、编辑口头承诺…" />
        </Field>
      </div>

      {/* 附件：本机 / 云端状态分开登记；本体不进本机台账，只留落点说明 */}
      <div className="mt-4 border-t border-line/60 pt-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-small font-medium text-ink">附件</div>
          <Btn size="sm" variant="ghost" onClick={() => setShowAttach((v) => !v)}>
            {showAttach ? '收起' : '登记附件'}
          </Btn>
        </div>
        {(draft.attachments ?? []).length === 0 ? (
          <p className="mt-1 text-small text-ink-soft/85">合同扫描件 / PDF 放你本机或网盘，这里只记一个名字和位置，方便回查。</p>
        ) : (
          <ul className="mt-1.5 space-y-1">
            {(draft.attachments ?? []).map((a, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-line/70 bg-paper/50 px-2.5 py-1.5 text-small">
                <Badge tone={a.source === 'cloud' ? 'brand' : 'muted'}>{a.source === 'cloud' ? '云端' : '本机'}</Badge>
                <span className="min-w-0 flex-1 truncate text-ink">{a.name}</span>
                {a.note && <span className="text-ink-soft/85">{a.note}</span>}
                <button type="button" onClick={() => void removeAttachment(i)} className="min-h-7 text-ink-soft/85 hover:text-danger-ink">移除</button>
              </li>
            ))}
          </ul>
        )}
        {showAttach && (
          <div className="mt-2 flex flex-wrap items-end gap-2 rounded-lg border border-line/70 bg-paper/50 px-3 py-2.5">
            <Field label="文件名 / 位置" className="min-w-[200px] flex-1">
              <Input value={attName} onChange={(e) => setAttName(e.target.value)} placeholder="例：起点-买断合同-扫描件.pdf" />
            </Field>
            <Field label="存在哪">
              <Select value={attSource} onChange={(e) => setAttSource(e.target.value as 'local' | 'cloud')}>
                <option value="local">本机</option>
                <option value="cloud">云端网盘</option>
              </Select>
            </Field>
            <Btn size="sm" variant="primary" onClick={() => void addAttachment()} disabled={!attName.trim()}>登记</Btn>
          </div>
        )}
      </div>

      {/* 稿费流水：每笔到账挂在这条合同下，和保底 / 千字价对照 */}
      <div className="mt-3 border-t border-line/60 pt-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-small font-medium text-ink">稿费流水 · 已记 {money(paidTotal)}</div>
          <Btn size="sm" variant="ghost" onClick={() => setShowPay((v) => !v)}>
            {showPay ? '收起' : '记一笔到账'}
          </Btn>
        </div>
        {payments.length === 0 ? (
          <p className="mt-1 text-small text-ink-soft/85">还没记账。每次结算到账记一笔，就能看出这条合同实际结了多少。</p>
        ) : (
          <ul className="mt-1.5 space-y-1">
            {payments.map((p, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-line/70 bg-paper/50 px-2.5 py-1.5 text-small">
                <span className="tabular-nums text-ink-soft">{p.at}</span>
                <span className="font-medium tabular-nums text-ink">{money(p.amount)}</span>
                {p.note && <span className="min-w-0 flex-1 truncate text-ink-soft/85">{p.note}</span>}
                <button type="button" onClick={() => void removePayment(i)} className="min-h-7 ml-auto text-ink-soft/85 hover:text-danger-ink">移除</button>
              </li>
            ))}
          </ul>
        )}
        {showPay && (
          <div className="mt-2 flex flex-wrap items-end gap-2 rounded-lg border border-line/70 bg-paper/50 px-3 py-2.5">
            <Field label="到账日期">
              <Input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
            </Field>
            <Field label="金额（元）">
              <Input type="number" min={0} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder="0" className="w-28" />
            </Field>
            <Field label="备注（选填）" className="min-w-[160px] flex-1">
              <Input value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="例：8 月稿费，扣税后" />
            </Field>
            <Btn size="sm" variant="primary" onClick={() => void addPayment()} disabled={!payAmount || Number(payAmount) <= 0}>记一笔</Btn>
          </div>
        )}
      </div>

      <div className="mt-3 flex items-center gap-2">
        <Btn variant="primary" onClick={() => void save()}>
          {saved ? '已保存' : '保存这条'}
        </Btn>
        <span className="text-small text-ink-soft/85">改完不点保存不会自动存 —— 合同数字错一位就是钱。</span>
      </div>
    </Section>
  )
}

export function ContractsPage() {
  const { currentProjectId: projectId } = useApp()
  const rows = useLiveQuery(
    () => (projectId ? db.contracts.where('projectId').equals(projectId).sortBy('createdAt') : Promise.resolve<ContractRow[]>([])),
    [projectId],
  )
  const words =
    useLiveQuery(
      async () => {
        if (!projectId) return 0
        const cs = await db.chapters.where('projectId').equals(projectId).toArray()
        return cs.reduce((n, c) => n + (c.content ?? '').replace(/\s/g, '').length, 0)
      },
      [projectId],
    ) ?? 0
  const [platform, setPlatform] = useState('')
  // 空态优先：没合同先给说明和按钮，不先摆一张空表要他填
  const [showForm, setShowForm] = useState(false)

  const add = async () => {
    if (!projectId) return
    const row: ContractRow = {
      projectId,
      platform: platform.trim(),
      mode: '保底',
      guarantee: 0,
      perThousand: 0,
      sharePercent: 0,
      signedAt: today(),
      copyrightUntil: '',
      note: '',
      remindDays: 60,
      attachments: [],
      payments: [],
      createdAt: now(),
      updatedAt: now(),
    }
    await db.contracts.add(row)
    setPlatform('')
  }

  if (!projectId) {
    return (
      <div className="space-y-4">
        <PageHeader step="¥" title="合同与稿费" desc="选一本书再进来：合同是跟书走的。" />
        <Section title="还没有当前项目">
          <EmptyHint>
            先去<Link to="/projects" className="mx-1 text-brand hover:underline">项目库</Link>选一本。
          </EmptyHint>
        </Section>
      </div>
    )
  }

  const totals = contractTotals(rows ?? [], today())

  return (
    <div className="space-y-4">
      <PageHeader
        step="¥"
        title="合同与稿费"
        desc="签约、保底、千字价、分成、版权到期、附件与到账，都记在这里。到期前会标黄，别等平台来提醒。"
        actions={<Badge tone="muted">本机台账 · 暂不同步</Badge>}
      />

      {(rows?.length ?? 0) > 0 && (
        <div className="grid gap-3 grid-cols-3">
          <div className="rounded-xl border border-line bg-surface px-3 py-2.5">
            <div className="text-small text-ink-soft/85">确定能拿（保底 / 买断）</div>
            <div className="mt-1 font-serif text-stat text-ink">{money(totals.guarantee)}</div>
          </div>
          <div className="rounded-xl border border-line bg-surface px-3 py-2.5">
            <div className="text-small text-ink-soft/85">千字价合计</div>
            <div className="mt-1 font-serif text-stat text-ink">
              {totals.byWords ? `${totals.byWords} 元/千字` : '未填'}
            </div>
          </div>
          <div className="rounded-xl border border-line bg-surface px-3 py-2.5">
            <div className="text-small text-ink-soft/85">最近一条版权到期</div>
            <div className="mt-1 font-serif text-stat text-ink">
              {totals.nearest ? totals.nearest.date : '未定期'}
            </div>
          </div>
        </div>
      )}

      {(rows?.length ?? 0) === 0 && !showForm && (
        <Section title="还没有合同记录">
          <EmptyHint>没签约就不用记。签了第一条之后，这里会自动算出保底总额和最近的到期日。</EmptyHint>
          <Btn variant="primary" onClick={() => setShowForm(true)} className="mt-3 h-9">
            + 新签一条
          </Btn>
        </Section>
      )}

      {((rows?.length ?? 0) > 0 || showForm) && <Section title="新签一条" desc="重新签约就再开一条，别改旧记录 —— 旧合同是当时的证据。">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="平台 / 甲方" className="min-w-[220px] flex-1">
            <Input value={platform} onChange={(e) => setPlatform(e.target.value)} placeholder="平台名或甲方公司" />
          </Field>
          <Btn variant="primary" onClick={() => void add()} className="h-9">
            加一条合同
          </Btn>
        </div>
      </Section>}

      {rows?.length ? rows.map((r) => <ContractCard key={r.id} row={r} words={words} />) : null}
    </div>
  )
}
