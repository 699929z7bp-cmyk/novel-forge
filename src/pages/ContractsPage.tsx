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

const expiryBadge = (date: string) => {
  const st = expiryState(date, today())
  const d = daysUntil(date, today())
  if (st === 'none') return <Badge tone="muted">未定期</Badge>
  if (st === 'expired') return <Badge tone="danger">已到期 {Math.abs(d!)} 天</Badge>
  if (st === 'soon') return <Badge tone="warn">{d} 天后到期</Badge>
  return <Badge tone="brand">还剩 {d} 天</Badge>
}

function ContractCard({ row, words }: { row: ContractRow; words: number }) {
  const [draft, setDraft] = useState<ContractRow>(row)
  const [saved, setSaved] = useState(false)
  const patch = (p: Partial<ContractRow>) => setDraft((d) => ({ ...d, ...p }))

  const save = async () => {
    await db.contracts.update(row.id!, { ...draft, platform: draft.platform.trim(), note: draft.note.trim(), updatedAt: now() })
    setSaved(true)
    window.setTimeout(() => setSaved(false), 1600)
  }

  const pay = payByWords(words, draft.perThousand)

  return (
    <Section
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span className="truncate">{draft.platform || '未填平台'}</span>
          <Badge tone="muted">{draft.mode}</Badge>
          {expiryBadge(draft.copyrightUntil)}
        </span>
      }
      desc={`签约 ${draft.signedAt || '未填'} · 按已写 ${words.toLocaleString()} 字可结 ${money(pay)}`}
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
      <div className="grid gap-3 sm:grid-cols-2">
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
        <Field label="版权 / 授权到期" hint="到期前 60 天会标黄">
          <Input type="date" value={draft.copyrightUntil} onChange={(e) => patch({ copyrightUntil: e.target.value })} />
        </Field>
        <Field label="备注" className="sm:col-span-2">
          <Textarea grow rows={2} value={draft.note} onChange={(e) => patch({ note: e.target.value })} placeholder="结算方式、扣税、续约条件、编辑口头承诺…" />
        </Field>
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
      createdAt: now(),
      updatedAt: now(),
    }
    await db.contracts.add(row)
    setPlatform('')
  }

  if (!projectId) {
    return (
      <div className="space-y-4">
        <PageHeader step="◫" title="合同与稿费" desc="选一本书再进来：合同是跟书走的。" />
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
        step="◫"
        title="合同与稿费"
        desc="签约、保底、千字价、分成、版权到期，都记在这里。到期前 60 天会标黄，别等平台来提醒。"
        actions={<Badge tone="muted">本机台账 · 暂不同步</Badge>}
      />

      {(rows?.length ?? 0) > 0 && (
        <div className="grid gap-3 sm:grid-cols-3">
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

      <Section title="新签一条" desc="重新签约就再开一条，别改旧记录 —— 旧合同是当时的证据。">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="平台 / 甲方" className="min-w-[220px] flex-1">
            <Input value={platform} onChange={(e) => setPlatform(e.target.value)} placeholder="平台名或甲方公司" />
          </Field>
          <Btn variant="primary" onClick={() => void add()} className="h-9">
            加一条合同
          </Btn>
        </div>
      </Section>

      {(rows?.length ?? 0) === 0 ? (
        <Section title="还没有合同记录">
          <EmptyHint>没签约就不用记。签了第一条之后，这里会自动算出保底总额和最近的到期日。</EmptyHint>
        </Section>
      ) : (
        rows!.map((r) => <ContractCard key={r.id} row={r} words={words} />)
      )}
    </div>
  )
}