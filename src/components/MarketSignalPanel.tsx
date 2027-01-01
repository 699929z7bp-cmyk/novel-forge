import { useEffect, useState } from 'react'
import { db, now } from '../db/db'
import type { BenchmarkRow, Project, SignalRow } from '../db/types'
import { Badge, Btn, Chip, Field, Input, Section } from './ui'
import { ConfirmButton } from './ConfirmButton'
import { InfoTip } from './InfoTip'
import { toast } from '../lib/toast'
import { LEVEL_TEXT, LEVEL_TONE, type Homogeneity, type Level, type SignalResult } from '../lib/verify'
import { SIGNAL_WINDOW, homoAdvice, signalNote, todayISO } from '../lib/marketSignal'

const DOT: Record<Level, string> = {
  na: 'bg-ink-soft/40',
  safe: 'bg-brand',
  warn: 'bg-warn-dot',
  danger: 'bg-danger-dot',
}

const SIGNAL_TONE: Record<SignalResult['tone'], 'brand' | 'warn' | 'danger' | 'neutral'> = {
  brand: 'brand',
  warn: 'warn',
  danger: 'danger',
  neutral: 'neutral',
}

const clamp = (n: number, max: number) => Math.min(max, Math.max(0, Math.round(n)))
const int = (s: string) => (Number.isFinite(Number(s)) ? Math.round(Number(s)) : 0)

/**
 * 同质化三灯 + 题材信号 + 分类榜采样。
 *
 * 三灯回答「我的书在读者眼里是不是和他们一样」，信号回答「这一档现在进得进不得」。
 * 两个结论都只吃台账与项目自己的字段：没有第三方的数据就不出数，而不是拿 0 假装。
 * 采样三项是判读的原料，联网时前两项能用当前榜单一次算出来。
 */
export function MarketSignalPanel({
  projectId,
  project,
  rows,
  homo,
  signal,
  latest,
  canEdit,
  onGoNet,
}: {
  projectId: number
  project: Project
  /** 台账全部行（不受筛选影响）：结论按全量算，不跟着筛选跳 */
  rows: BenchmarkRow[]
  homo: Homogeneity
  signal: SignalResult
  latest: SignalRow | null
  canEdit: boolean
  onGoNet: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState(() => ({
    same: latest?.sameGenreInTop50 ? String(latest.sameGenreInTop50) : '',
    avg: latest?.topAvgWords ? String(latest.topAvgWords) : '',
    new90: latest?.newInRank90d ? String(latest.newInRank90d) : '',
  }))

  // 采样在别处被改写（联网面板一键算、换设备同步过来）后，这里跟着换
  useEffect(() => {
    setDraft({
      same: latest?.sameGenreInTop50 ? String(latest.sameGenreInTop50) : '',
      avg: latest?.topAvgWords ? String(latest.topAvgWords) : '',
      new90: latest?.newInRank90d ? String(latest.newInRank90d) : '',
    })
  }, [latest?.id, latest?.updatedAt, latest?.sameGenreInTop50, latest?.topAvgWords, latest?.newInRank90d])

  // 分母只算「标过的本数」：台账 20 本里只标过 2 本，写「1 本 / 20 本」等于把没标的算成不撞车
  const pitchRest = Math.max(0, rows.length - homo.pitchSample)
  const openingRest = Math.max(0, rows.length - homo.openingSample)
  const pitchNote =
    pitchRest > 0 ? `另有 ${pitchRest} 本没标` : homo.pitchClash > 0 ? '被你标了卖点撞车' : '没一本标撞车'
  const openingNote =
    openingRest > 0
      ? `另有 ${openingRest} 本没写开篇`
      : homo.openingCount > 0
        ? '开篇和你完全同字'
        : '没有一本开篇和你同字'

  const lights: { key: string; name: string; level: Level; metric: string; note: string }[] = [
    {
      key: 'tag',
      name: '标签重合',
      level: homo.tagLevel,
      metric: homo.tagSample
        ? `平均 ${homo.tagAvg} 个 / 共 ${(project.tags ?? []).length} 个`
        : '无可比标签',
      note: homo.tagSample ? `${homo.tagSample} 本带标签的对标` : '先给对标书补题材标签',
    },
    {
      key: 'pitch',
      name: '卖点撞车',
      level: homo.pitchLevel,
      metric: homo.pitchSample ? `${homo.pitchClash} 本 / ${homo.pitchSample} 本` : '还没标过',
      note: pitchNote,
    },
    {
      key: 'open',
      name: '开篇撞车',
      level: homo.openingLevel,
      metric: project.opening
        ? homo.openingSample
          ? `${homo.openingCount} 本 / ${homo.openingSample} 本`
          : '还没标过'
        : '未填开篇',
      note: project.opening ? openingNote : '项目没填开篇，无从比',
    },
  ]

  const save = async () => {
    if (!canEdit) {
      toast('当前身份只能看调研数据，不能写采样', 'error')
      return
    }
    const v = {
      sameGenreInTop50: clamp(int(draft.same), SIGNAL_WINDOW),
      topAvgWords: clamp(int(draft.avg), 2000),
      newInRank90d: clamp(int(draft.new90), 999),
    }
    if (!v.sameGenreInTop50 && !v.topAvgWords && !v.newInRank90d) {
      toast('三项都是 0，存下来也判不了；至少填一项', 'error')
      return
    }
    // 超范围要说话：静默夹取会让作者以为自己的数原样进了库
    const clipped: string[] = []
    if (v.sameGenreInTop50 !== int(draft.same)) clipped.push(`同题材前 50 本数超出 0–${SIGNAL_WINDOW}，按边界记`)
    if (v.topAvgWords !== int(draft.avg)) clipped.push('头部平均字数超出 0–2000，按边界记')
    if (v.newInRank90d !== int(draft.new90)) clipped.push('近 90 天新书数超出 0–999，按边界记')
    setBusy(true)
    const ts = now()
    try {
      await db.signals.add({
        projectId,
        sampleDate: todayISO(),
        ...v,
        note: signalNote(v),
        createdAt: ts,
        updatedAt: ts,
      })
      toast(
        clipped.length
          ? `采样已记下（${clipped.join('；')}）`
          : '采样已记下，题材信号跟着更新',
        'ok',
      )
    } catch {
      toast('保存失败，请重试', 'error')
    } finally {
      setBusy(false)
    }
  }

  const clear = async () => {
    if (!canEdit) return
    setBusy(true)
    try {
      await db.signals.where('projectId').equals(projectId).delete()
      toast('已清空采样，信号回到「数据不足」', 'ok')
    } catch {
      toast('清空失败，请重试', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section
      title="同质化与题材信号"
      desc="三个灯看你「像不像他们」，一个信号看「现在进不进」；只用台账里的数，不联网。"
      actions={<Badge tone={SIGNAL_TONE[signal.tone]}>{signal.label}</Badge>}
    >
      <div className="space-y-2">
        {lights.map((l) => (
          <div
            key={l.key}
            className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-line/60 bg-paper/50 px-3 py-2"
          >
            <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[l.level]}`} aria-hidden />
            <span className="w-[5.5em] shrink-0 text-small text-ink-soft">{l.name}</span>
            <span className="text-small font-medium text-ink">{l.metric}</span>
            <Badge tone={LEVEL_TONE[l.level]}>{LEVEL_TEXT[l.level]}</Badge>
            <span className="ml-auto text-micro text-ink-soft/80">{l.note}</span>
          </div>
        ))}
      </div>

      <p className="mt-2 text-small leading-relaxed text-ink-soft">
        <span className="font-medium text-ink">同质化 {LEVEL_TEXT[homo.worst]}：</span>
        {homoAdvice(homo.worst)}
      </p>

      <div className="mt-3 rounded-lg border border-line/60 bg-paper/50 px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={SIGNAL_TONE[signal.tone]}>{signal.label}</Badge>
          {/* 采样说明挂在 title 上：下面的 reasons 已经把三项念出来了，不再重复一遍长句 */}
          <span className="text-micro text-ink-soft/85" title={latest?.note || undefined}>
            {latest ? `采样于 ${latest.sampleDate}` : '还没采样'}
          </span>
        </div>
        <p className="mt-1 text-small leading-relaxed text-ink-soft">{signal.advice}</p>
        {signal.reasons.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {signal.reasons.map((r) => (
              <Chip key={r}>{r}</Chip>
            ))}
          </div>
        )}
      </div>

      <div className="mt-3 rounded-lg border border-line/60 bg-paper/50 px-3 py-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-small font-medium text-ink">分类榜采样</span>
          <span className="text-micro text-ink-soft/85">按前 {SIGNAL_WINDOW} 名口径；三项至少填一项</span>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2">
          <Field label="同题材前 50 本数" hint="0–50">
            <Input
              inputMode="numeric"
              value={draft.same}
              placeholder="如 12"
              onChange={(e) => setDraft((d) => ({ ...d, same: e.target.value }))}
              className="h-8 w-full"
            />
          </Field>
          <Field label="头部平均字数（万）" hint="前 50 的平均">
            <Input
              inputMode="numeric"
              value={draft.avg}
              placeholder="如 120"
              onChange={(e) => setDraft((d) => ({ ...d, avg: e.target.value }))}
              className="h-8 w-full"
            />
          </Field>
          <Field label="近 90 天新书数" hint="只能手填">
            <Input
              inputMode="numeric"
              value={draft.new90}
              placeholder="如 4"
              onChange={(e) => setDraft((d) => ({ ...d, new90: e.target.value }))}
              className="h-8 w-full"
            />
          </Field>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {canEdit ? (
            <>
              <Btn size="sm" variant="primary" onClick={() => void save()} disabled={busy}>
                保存采样
              </Btn>
              {/* 删的是这个项目的全部采样史，一次点掉没有回头路：二次确认由 ConfirmButton 承担 */}
              {latest && (
                <ConfirmButton
                  onConfirm={() => void clear()}
                  confirmText="确认清空"
                  detail="清掉本项目全部分类榜采样，信号回到「数据不足」，不能撤销"
                  className="inline-flex h-8 items-center whitespace-nowrap rounded-md px-2 text-small text-ink-soft transition-colors hover:bg-danger-bg hover:text-danger-ink"
                >
                  清空采样
                </ConfirmButton>
              )}
              <Btn size="sm" variant="ghost" onClick={onGoNet} title="到「添加对标 → 联网榜单」按当前榜单算前两项">
                去联网榜单算前两项
              </Btn>
            </>
          ) : (
            <span className="text-small text-ink-soft/85">当前身份只读，采样不能改。</span>
          )}
        </div>
      </div>

      <p className="mt-3 flex items-start gap-1.5 text-micro leading-relaxed text-ink-soft/85">
        <InfoTip
          align="left"
          label="采样的口径"
          hint={
            <>
              <p>三项全 0 判「数据不足」，不是「蓝海」：没人写和没采到是两件事，判成蓝海会让人以为捡到机会。</p>
              <p>「同题材」按你的题材标签和对标书标签求交；项目还没写标签时，同题材本数记 0。</p>
              <p>近 90 天新书数榜单接口拿不到上架时间，只能自己手填。</p>
              <p>采一份就够，换天再采会多一条记录；判读只取最新那份。</p>
            </>
          }
        />
        <span>采样三项全 0 时判「数据不足」；蓝海要看到「前 50 几乎没有」，不是「没填数」。</span>
      </p>
    </Section>
  )
}
