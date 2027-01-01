import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from '../lib/toast'
import { SettingFixDialog } from '../components/SettingFixDialog'
import { SettingReverseDialog } from '../components/SettingReverseDialog'
import { UniverseImportDialog } from '../components/UniverseImportDialog'
import { db, emptyPowerSystem, now } from '../db/db'
import type { PowerSystem, SettingRefRow } from '../db/types'
import { SettingWorkbench, type QuickExtra, type SettingExportApi, type WorkbenchConfig } from '../components/SettingWorkbench'
import { RequireProject } from '../components/RequireProject'
import { GoldenCostAi, WorldContentAi } from '../components/SettingAssist'
import { DirectionRuler } from '../components/DirectionRuler'
import { SettingBibleMenu } from '../components/SettingBibleMenu'
import { PageSkeleton, Badge, Btn, Field, Input, PageHeader, ProgressBar, Section, Textarea } from '../components/ui'
import { ConfirmButton } from '../components/ConfirmButton'
import { useApp } from '../store/app'
import { TERM_TYPES } from '../lib/options'
import { CORE_DIMS } from '../lib/settingStatus'
import { factionTypesFor, hiddenGroupKeys, hiddenTabNote, settingTabsFor, tabLabelOf, worldDimsFor } from '../lib/genreProfile'
import { useGenreProfile } from '../lib/useGenreProfile'
import { FactionGraph } from '../components/FactionGraph'
import { clampVolume } from '../lib/volume'
import { legacyTermHint, termTypeOptions } from '../lib/termTypes'
import { can, ROLE_HINT } from '../lib/permission'
import { historyOf, recordHistory, type HistoryEntry } from '../lib/settingHistory'
import { hasNumericValue, numericLabel } from '../lib/numericValue'
import { migrateFactionRelationIds } from '../lib/factionRelations'
import { useRole } from '../lib/useRole'
import { SETTING_TITLE_KEY, fieldsOf, requiredKeysOf } from '../lib/settingFields'
import { outOfAudit } from '../lib/settingLifecycle'
import { DEFAULT_CHECKS, runChecks, type Issue } from '../lib/checks'
import { bookHistory, type ChangeLogRow } from '../lib/settingChangeLog'
import { diffLabel } from '../lib/settingDiff'
import { Dialog } from '../components/Dialog'

import { EMPTY_FACTS, groupOf, settingStatus } from '../lib/settingStatus'
import { summarizeSave, useSaveStatus, clearSaveState, markSaveError, markSaved, markSaving } from '../lib/saveStatus'
import { clearErrors, noteError, recentErrors } from '../lib/errorLog'
import { ensureSettingRefs, summarize, type RefSourceTable, type RefSummary } from '../lib/settingIndex'
import { planConstraintDrafts } from '../lib/settingAiContext'
import { AUDIT_LABEL, AUDIT_ORDER, auditCounts, auditSettings, type AuditItem, type AuditKind } from '../lib/settingAudit'
import {
  daysLeftAt,
  listSettingTrash,
  purgeExpiredSettingTrash,
  purgeSetting,
  restoreSetting,
  settingTableLabel,
} from '../lib/trash'
import { TABS, tabUnit } from '../lib/settingTabs'
import { factionMembers } from '../lib/factionMatch'
import { exportCard, tierLadder } from '../lib/export/card'

/**
 * 设定页（B2 结构重做）。
 *
 * 七栏：世界观 / 势力 / 金手指 / 力量体系 / 名词表 / 约束词典 / 数值表。
 * 「人物」不再是设定页的一个 tab —— 人物有自己的一页（谱系 / 小传 / 关系图），
 * 在这里再开一个只读入口，等于同一件事三个地方说三遍。
 *
 * 布局：分区条横排在上、工作台两栏在下，一条版式走到底（窗口最小 960，不换骨架）。
 */
type Tab = (typeof TABS)[number]

/** 备查 / 废弃的设定不算「家底」：它们是有意不写进正文的，混进完成度只会把分数抬高 */
const liveOnly = <T extends { lifecycle?: '在用' | '备查' | '废弃' }>(rows: T[]): T[] =>
  rows.filter((r) => !outOfAudit(r))

const HEALTH_KEY = 'nf:setting-health-open'
/** 自检默认也收起：它是「诊断」，不是「工作区」。默认展开时它一个人吃掉一屏多 */
const AUDIT_KEY = 'nf:setting-audit-open'

/** 新建行的排序号取 max+1：用 rows.length+1 在删过条目之后会撞号 */
const nextOrder = (rows: { order?: number }[]): number =>
  rows.reduce((m, r) => Math.max(m, r.order ?? 0), 0) + 1

/** 列表第二行：只取正文第一句（到句号 / 问号 / 叹号 / 换行），超长再截 */
function firstSentence(text: string, max = 80): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (!flat) return ''
  const m = flat.match(/^[^。！？!?\n]{1,120}[。！？!?]?/)
  const out = (m?.[0] ?? flat).trim()
  return out.length > max ? `${out.slice(0, max)}…` : out
}

/* ---------------- 力量体系 ---------------- */

/**
 * 力量体系的历史记录。
 *
 * 这张表的主键是 projectId、没有 id，而 recordHistory 要 rowId ——
 * 这里把 projectId 当 rowId 用：存快照时补一个 id 字段，回滚时再摘掉，
 * 库里的行结构保持原样（PowerSystem 仍然没有 id）。
 */
const recordPowerHistory = (before: PowerSystem, after: PowerSystem): Promise<void> =>
  recordHistory(
    'powerSystems',
    { ...before, id: before.projectId } as unknown as Record<string, unknown>,
    { ...after, id: after.projectId } as unknown as Record<string, unknown>,
    '修改',
  )

/** 历史里只显示字段 key，翻成人话 */
const POWER_FIELD_LABEL: Record<string, string> = {
  tiers: '等级表',
  advance: '晋级条件',
  jumpRule: '越级规则',
  ceiling: '天花板',
  relation: '与金手指的关系',
}

/** 等级表每行一个 uid：上下移时拿它当 key。用下标当 key，React 会把「第 3 行」的输入框状态
 *  连同光标一起留在原位，看起来像「移完之后字跑到了别人那行」 */
const newTierUid = () => `t${Math.random().toString(36).slice(2, 10)}`
const withTierUid = (p: PowerSystem): PowerSystem => ({
  ...p,
  tiers: (p.tiers ?? []).map((t) => (t.uid ? t : { ...t, uid: newTierUid() })),
})

function PowerEditor({ projectId, readOnly }: { projectId: number; readOnly: boolean }) {
  const row = useLiveQuery(() => db.powerSystems.get(projectId), [projectId])
  const [draft, setDraft] = useState<PowerSystem | null>(null)
  const dirty = useRef(false)
  const pending = useRef<Partial<PowerSystem>>({})
  const timer = useRef<number | undefined>(undefined)
  const flush = useRef<() => Promise<void>>(async () => {})
  const warned = useRef(false)

  /** 查过一次没有 = 这本书真的没写，而不是还在读 */
  const [looked, setLooked] = useState(false)
  useEffect(() => {
    let on = true
    // 只读身份连「补一条空记录」都不做：写入是作者的动作，不是打开页面的副作用
    db.powerSystems.get(projectId).then((r) => {
      if (!on) return
      setLooked(true)
      if (!r && !readOnly) void db.powerSystems.put(emptyPowerSystem(projectId))
    })
    return () => {
      on = false
    }
  }, [projectId, readOnly])

  useEffect(() => {
    if (row && !dirty.current) setDraft(withTierUid(row))
  }, [row])

  const commit = async () => {
    window.clearTimeout(timer.current)
    const changes = { ...pending.current }
    if (Object.keys(changes).length === 0) return
    if (readOnly) {
      pending.current = {}
      return
    }
    pending.current = {}
    try {
      // 先取旧行：历史要「改之前整行长什么样」，光有 diff 回滚时会写出半条
      const prev = await db.powerSystems.get(projectId)
      await db.powerSystems.update(projectId, { ...changes, updatedAt: now() })
      warned.current = false
      if (prev) void recordPowerHistory(prev, { ...prev, ...changes, updatedAt: now() })
      markSaved('powerSystems', projectId)
      if (Object.keys(pending.current).length === 0) dirty.current = false
    } catch (err) {
      pending.current = { ...changes, ...pending.current }
      markSaveError('powerSystems', projectId)
      noteError(err, 'setting-save:powerSystems')
      if (!warned.current) {
        warned.current = true
        toast('力量体系没存进本机，改动还在', 'error', {
          label: '重试',
          run: () => {
            warned.current = false
            void flush.current()
          },
        })
      }
    }
  }
  flush.current = commit

  useEffect(() => {
    const flushNow = () => void flush.current()
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', flushNow)
    window.addEventListener('beforeunload', flushNow)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', flushNow)
      window.removeEventListener('beforeunload', flushNow)
      window.clearTimeout(timer.current)
      flushNow()
      window.setTimeout(() => clearSaveState('powerSystems', projectId), 1000)
    }
  }, [])

  const patch = (p: Partial<PowerSystem>) => {
    if (readOnly) return
    setDraft((d) => (d ? { ...d, ...p } : d))
    pending.current = { ...pending.current, ...p }
    dirty.current = true
    markSaving('powerSystems', projectId)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void flush.current(), 350)
  }

  /** 历史：只在「库里这一行变了」时重读，改一次读一次 */
  const rowTick = row?.updatedAt ?? 0
  const [hist, setHist] = useState<HistoryEntry[]>([])
  useEffect(() => {
    let on = true
    void historyOf('powerSystems', projectId).then((h) => {
      if (on) setHist(h)
    })
    return () => {
      on = false
    }
  }, [projectId, rowTick])

  /** 回到某一版：先记一版「回滚」，再写回去（回滚本身也能再回滚） */
  const restoreTierVersion = async (entry: HistoryEntry) => {
    if (readOnly) return
    const target = { ...entry.before } as Record<string, unknown>
    delete target.id
    const cur = await db.powerSystems.get(projectId)
    if (cur) await recordPowerHistory(cur, { ...(target as unknown as PowerSystem) })
    await db.powerSystems.put({ ...(target as unknown as PowerSystem), projectId, updatedAt: now() })
    dirty.current = false
    pending.current = {}
    toast('已回到这一版', 'ok')
  }

  /** 上移 / 下移一级：只换位置，其它字段原样带走 */
  const moveTier = (i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= tiers.length) return
    const next = [...tiers]
    const [it] = next.splice(i, 1)
    next.splice(j, 0, it)
    patch({ tiers: next })
  }

  const volCount = useLiveQuery(() => db.volumes.where('projectId').equals(projectId).count(), [projectId])

  if (!draft) {
    if (looked && readOnly)
      return (
        <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-small leading-relaxed text-ink-soft">
          这本书还没写力量体系。
          <br />
          只读身份不能新建 —— 让作者加一次，你就能在这里看到等级表。
        </div>
      )
    return <PageSkeleton main="h-48" rows={2} />
  }
  const tiers = draft.tiers
  const ro = readOnly ? { disabled: true } : {}

  return (
    <div className="space-y-3">
      <Section
        title="等级表"
        desc="每一级写清名称 + 标志性能力 + 晋级条件 + 第几卷解锁。写不出来的等级，正文里一定写乱。"
        actions={
          !readOnly && (
            <Btn onClick={() => patch({ tiers: [...tiers, { uid: newTierUid(), name: '', mark: '', condition: '' }] })}>
              + 加一级
            </Btn>
          )
        }
      >
        {tiers.length === 0 ? (
          <div className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-small text-ink-soft">
            还没有等级。从最低一级开始加。
          </div>
        ) : (
          <div className="space-y-2">
            {tiers.map((t, i) => (
              <div
                key={t.uid ?? i}
                data-tier-row
                className="grid grid-cols-[28px_minmax(0,1fr)_56px_auto] items-start gap-2 rounded-lg border border-line p-2"
              >
                <div className="col-start-1 row-start-1 text-center text-small tabular-nums text-ink-soft/85">{i + 1}</div>
                <Input
                  placeholder="等级名，如：值守人"
                  value={t.name}
                  aria-label={`第 ${i + 1} 级名称`}
                  className="col-start-2 row-start-1"
                  onChange={(e) => {
                    const next = tiers.map((x, j) => (j === i ? { ...x, name: e.target.value } : x))
                    patch({ tiers: next })
                  }}
                  {...ro}
                />
                {/* 能力与条件放在第二行两列：详情最窄约 390px，六列一行挤不开 */}
                <div className="col-span-4 col-start-1 row-start-2 grid grid-cols-2 gap-2">
                <label className="block min-w-0">
                  <span className="mb-1 block text-micro text-ink-soft/85">标志性能力</span>
                  <Input
                    placeholder="这一级能做什么"
                    value={t.mark}
                    aria-label={`第 ${i + 1} 级标志性能力`}
                    onChange={(e) => {
                      const next = tiers.map((x, j) => (j === i ? { ...x, mark: e.target.value } : x))
                      patch({ tiers: next })
                    }}
                    {...ro}
                  />
                </label>
                <label className="block min-w-0">
                  <span className="mb-1 block text-micro text-ink-soft/85">晋级条件</span>
                  <Input
                    placeholder="怎么升到这一级"
                    value={t.condition}
                    aria-label={`第 ${i + 1} 级晋级条件`}
                    onChange={(e) => {
                      const next = tiers.map((x, j) => (j === i ? { ...x, condition: e.target.value } : x))
                      patch({ tiers: next })
                    }}
                    {...ro}
                  />
                </label>
                </div>
                <Input
                  className="col-start-3 row-start-1"
                  type="number"
                  min={1}
                  step={1}
                  placeholder="卷"
                  aria-label={`第 ${i + 1} 级解锁卷次`}
                  value={t.revealVolume == null ? '' : String(t.revealVolume)}
                  onChange={(e) => {
                    const v = e.target.value === '' ? null : clampVolume(e.target.value)
                    const next = tiers.map((x, j) => (j === i ? { ...x, revealVolume: v } : x))
                    patch({ tiers: next })
                  }}
                  {...ro}
                />
                <div className="col-start-4 row-start-1 flex items-center justify-end gap-1">
                {!readOnly && (
                  <>
                  <button
                    type="button"
                    disabled={i === 0}
                    onClick={() => moveTier(i, -1)}
                    aria-label={`上移第 ${i + 1} 级`}
                    title="上移一级"
                    className="inline-flex h-8 w-6 items-center justify-center rounded-md border border-line text-small text-ink-soft enabled:hover:bg-paper disabled:opacity-35"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={i === tiers.length - 1}
                    onClick={() => moveTier(i, 1)}
                    aria-label={`下移第 ${i + 1} 级`}
                    title="下移一级"
                    className="inline-flex h-8 w-6 items-center justify-center rounded-md border border-line text-small text-ink-soft enabled:hover:bg-paper disabled:opacity-35"
                  >
                    ↓
                  </button>
                  <ConfirmButton
                    onConfirm={() => patch({ tiers: tiers.filter((_, j) => j !== i) })}
                    title={`删除第 ${i + 1} 级${volCount ? `；计划 ${volCount} 卷，删等级会让后段没有级差` : ''}`}
                    confirmText="确认删"
                    className="inline-flex h-8 items-center rounded-md px-2 text-small text-ink-soft/85 hover:bg-danger-bg hover:text-danger-ink "
                    confirmClassName="inline-flex h-8 items-center rounded-md bg-danger-bg px-2 text-small font-medium text-danger-ink hover:bg-danger-bg-strong "
                  >
                    删
                  </ConfirmButton>
                  </>
                )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>

      {tiers.length > 0 && volCount != null && volCount > 0 && tiers.length < volCount && (
        <p className="rounded-lg border border-warn-line bg-warn-bg px-3 py-2 text-small leading-relaxed text-warn-ink">
          计划 {volCount} 卷，等级表只有 {tiers.length} 级 —— 每卷至少要有一次看得见的级差，否则升级感会在中段消失。补到 {volCount} 级以上，或者减一卷。
        </p>
      )}

      <Section title="体系规则" desc="这四项决定「会不会写到 30 万字就无敌」。">
        <div className="grid gap-4 grid-cols-2">
          <Field label="晋级条件" hint="需要什么：资源 / 顿悟 / 战斗 / 仪式">
            <Textarea rows={2} value={draft.advance} onChange={(e) => patch({ advance: e.target.value })} {...ro} />
          </Field>
          <Field label="越级规则" hint="能不能越级打赢，代价是什么">
            <Textarea rows={2} value={draft.jumpRule} onChange={(e) => patch({ jumpRule: e.target.value })} {...ro} />
          </Field>
          <Field label="天花板" hint="最高级是什么，谁达到过">
            <Textarea rows={2} value={draft.ceiling} onChange={(e) => patch({ ceiling: e.target.value })} {...ro} />
          </Field>
          <Field label="与金手指的关系" hint="在体系内加速，还是体系外的规则漏洞？这句会被设定自检和 AI 上下文读走">
            <Textarea rows={2} value={draft.relation} onChange={(e) => patch({ relation: e.target.value })} {...ro} />
          </Field>
        </div>
      </Section>

      <Section
        title="改动历史"
        desc="力量体系以前没有历史：改错一级只能凭记忆重敲。现在每落一次库留一版，留最近 20 版。"
        actions={<span className="tabular-nums text-small text-ink-soft">{hist.length} 版</span>}
      >
        {hist.length === 0 ? (
          <p className="text-small leading-relaxed text-ink-soft/85">
            还没有改动。改一次等级或规则，这里就会出现一版。
          </p>
        ) : (
          <ul className="space-y-1.5">
            {hist.slice(0, 8).map((h) => (
              <li
                key={h.id}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-line px-2.5 py-1.5 text-small"
              >
                <span className="tabular-nums text-ink-soft/85">
                  {new Date(h.at).toLocaleString('zh-CN', { hour12: false })}
                </span>
                <span className="text-ink-soft/85">{h.actor}</span>
                <span className="text-ink-soft">
                  {h.action} {h.fields.map((f) => POWER_FIELD_LABEL[f] ?? f).join('、') || '—'}
                </span>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => void restoreTierVersion(h)}
                    className="min-h-7 ml-auto text-brand hover:underline"
                  >
                    回到这一版
                  </button>
                )}
              </li>
            ))}
            {hist.length > 8 && (
              <li className="text-small text-ink-soft/85">只列最近 8 版，共 {hist.length} 版。</li>
            )}
          </ul>
        )}
      </Section>
    </div>
  )
}


/* ---------------- 体检 ---------------- */

function HealthTile({
  label,
  value,
  total,
  note,
  onJump,
}: {
  label: string
  value: number
  total: number
  note: string
  onJump: () => void
}) {
  const ok = total > 0 && value >= total
  return (
    <button
      type="button"
      onClick={onJump}
      className={`min-h-7 rounded-xl border px-3 py-2.5 text-left transition-[border-color,background-color] ${
        ok ? 'border-brand/45 bg-brand/[0.04]' : 'border-line bg-surface hover:border-ink-soft/60'
      }`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-small text-ink-soft">{label}</span>
        <span className={`font-serif text-stat leading-none ${ok ? 'text-brand' : 'text-ink'}`}>
          {value}
          <span className="text-small text-ink-soft">/{total}</span>
        </span>
      </div>
      <ProgressBar value={value} max={total} tone={ok ? 'brand' : 'warn'} className="mt-1.5" />
      <div className="mt-1.5 text-small leading-relaxed text-ink-soft">{note}</div>
    </button>
  )
}

/**
 * 诊断行（L-01）。
 *
 * 以前体检 / 自检 / 正文对不上是三张 Section 卡：每张自带 16px 上内边距 + 22px 标题 + 10px 下内边距
 * + 空 body 的 20px 下内边距，折叠着也要 72px，三张就是 360px。1280×840 下工作区被顶到 y=502，
 * 960×620 下整块跑到屏外（y=657，一行设定都看不见）。
 *
 * 现在三行并进一张卡：一行 32px，标题在左、计数与按钮跟在后面、展开的内容在下一行铺满宽度。
 * 语义仍是 <section>（含标题与自己的「展开」按钮），e2e 的「设定自检」定位与折叠记忆都不变。
 */
function DiagRow({
  title,
  open,
  actions,
  children,
  className,
}: {
  title: string
  open: boolean
  actions: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5 ${className ?? ''}`}>
      <h2 className="flex shrink-0 items-center gap-1.5 text-h3 font-semibold text-ink">
        <span aria-hidden className="h-3 w-[3px] shrink-0 rounded-full bg-brand" />
        {title}
      </h2>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-small text-ink-soft">{actions}</div>
      {open && <div className="w-full pt-1.5">{children}</div>}
    </section>
  )
}

function SettingInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  // 栏目与维度都跟着本书题材走：言情没有「金手指 / 力量体系」，都市日常没有「历史」维度。
  // 被收起来的栏目只是不渲染，库里条目照旧；换回题材就回来。
  const profile = useGenreProfile()
  const tabs = settingTabsFor(profile)
  const dims = worldDimsFor(profile)
  // 卷一预建的只算核心维度（地理 / 规则 / 经济 / 历史）里本书该有的：都市不建「历史」，玄幻不多建「日常质感」
  const seedDims = CORE_DIMS.filter((d) => dims.includes(d))
  // 体检卡片也得叫对名：都市这一栏叫「组织与公司」，不能只改栏目条不改体检
  const gLabel = tabLabelOf(profile, '金手指')
  const fLabel = tabLabelOf(profile, '势力')
  const pLabel = tabLabelOf(profile, '力量体系')
  const CN_NUM = ['零', '一', '二', '三', '四', '五', '六']
  const tab: Tab = (tabs.find((x) => x.id === params.get('tab'))?.id ?? tabs[0].id) as Tab
  const filter = params.get('filter') ?? 'all'
  const q = params.get('q') ?? ''
  const urlId = Number(params.get('id')) || null
  const t = now()
  const role = useRole()
  const readOnly = !can(role, 'edit')
  const saveMap = useSaveStatus((s) => s.map)
  const save = summarizeSave(saveMap)
  const [trashOpen, setTrashOpen] = useState(false)
  const [errOpen, setErrOpen] = useState(false)
  // 默认收起：45 条名词 + 12 章时，展开的体检把工作台顶到 y=1319（一屏 840 看不见）。
  // 展开过的人记成 '1'，下次进来仍是展开的 —— 不跟人的习惯对着干。
  const [healthOpen, setHealthOpen] = useState(() => localStorage.getItem(HEALTH_KEY) === '1')
  const [auditOpen, setAuditOpen] = useState(() => localStorage.getItem(AUDIT_KEY) === '1')
  /** 数值 / 境界与正文对不上的扫描结果：只按需跑（整本正文读一遍不进首屏） */
  const [scan, setScan] = useState<{ at: number; items: Issue[] } | null>(null)
  const [scanning, setScanning] = useState(false)
  // 默认收起：体检 / 自检都收着，这一块若常开，960 首屏的 tablist 会被顶到 y=631（门槛 600）。
  // 扫描时自动展开（点了要有东西看），平时只留一行摘要。
  const [scanOpen, setScanOpen] = useState(false)
  /** 全书改动流水（P1-5） */
  const [logOpen, setLogOpen] = useState(false)
  const [logRows, setLogRows] = useState<ChangeLogRow[] | null>(null)

  /** 老深链 / 老书签：?tab=人物 直接送到人物谱系，不给 404 也不留空 tab */
  useEffect(() => {
    if (params.get('tab') === '人物') navigate('/characters', { replace: true })
  }, [params, navigate])

  /** 回收站 7 天到期清理：不阻塞首屏 */
  useEffect(() => {
    void purgeExpiredSettingTrash()
  }, [])

  const pick = (x: Tab, nextFilter?: string) => {
    setParams(nextFilter && nextFilter !== 'all' ? { tab: x, filter: nextFilter } : { tab: x }, { replace: true })
  }

  const toggleHealth = () => {
    setHealthOpen((v) => {
      localStorage.setItem(HEALTH_KEY, v ? '0' : '1')
      return !v
    })
  }

  const toggleAudit = () => {
    setAuditOpen((v) => {
      localStorage.setItem(AUDIT_KEY, v ? '0' : '1')
      return !v
    })
  }

  /** 七个设定子库 + 人物：判断要读全量，count 说不清「缺哪一维、缺哪个功能位」 */
  const lists = useLiveQuery(async () => {
    const [world, gfs, chars, facs, terms, cons, nums] = await Promise.all([
      db.worldDims.where('projectId').equals(projectId).toArray(),
      db.goldenFingers.where('projectId').equals(projectId).toArray(),
      db.characters.where('projectId').equals(projectId).toArray(),
      db.factions.where('projectId').equals(projectId).toArray(),
      db.terms.where('projectId').equals(projectId).toArray(),
      db.constraints.where('projectId').equals(projectId).toArray(),
      db.numericFacts.where('projectId').equals(projectId).toArray(),
    ])
    const ps = await db.powerSystems.get(projectId)
    const vols = await db.volumes.where('projectId').equals(projectId).count()
    const chs = await db.chapters.where('projectId').equals(projectId).count()
    return { world, gfs, chars, facs, terms, cons, nums, tiers: ps?.tiers ?? [], relation: ps?.relation ?? '', vols, chs }
  }, [projectId])

  const counts = useMemo(
    () =>
      ({
        // 世界观按维度计数：同一维度多出一行（导入 / 旧迁移留下的）不该显示成「6 维」
        世界观: lists ? new Set(lists.world.map((w) => String(w.dimension ?? ''))).size : 0,
        势力: lists?.facs.length ?? 0,
        金手指: lists?.gfs.length ?? 0,
        力量体系: lists?.tiers.length ?? 0,
        名词表: lists?.terms.length ?? 0,
        约束词典: lists?.cons.length ?? 0,
        数值表: lists?.nums.length ?? 0,
      }) as Record<Tab, number>,
    [lists],
  )

  // 关系 id 锚：老数据、导入的书进来先补一次（幂等，不产生历史噪音）
  useEffect(() => {
    if (!projectId) return
    void migrateFactionRelationIds(projectId).catch(() => {})
  }, [projectId])

  const status = useMemo(
    () =>
      settingStatus(
        lists
          ? {
              world: liveOnly(lists.world),
              factions: liveOnly(lists.facs),
              goldenFingers: liveOnly(lists.gfs),
              characters: lists.chars,
              tiers: lists.tiers,
              terms: liveOnly(lists.terms),
              constraints: liveOnly(lists.cons),
              numerics: liveOnly(lists.nums),
            }
          : EMPTY_FACTS,
        { dims, hideGroups: hiddenGroupKeys(profile) },
      ),
    [lists, profile, dims],
  )
  const worldGroup = groupOf(status, 'world')
  const charGroup = groupOf(status, 'characters')
  const gfGroup = groupOf(status, 'goldenFingers')
  const factionGroup = groupOf(status, 'factions')
  const restGroups = status.groups.filter(
    (g) => !['world', 'characters', 'goldenFingers', 'factions'].includes(g.key),
  )

  const byVol = new Map<number, string[]>()
  const pushVol = (v: number | null | undefined, name: string) => {
    if (v == null) return
    byVol.set(v, [...(byVol.get(v) ?? []), name])
  }
  for (const w of lists?.world ?? []) pushVol(w.revealVolume, w.dimension)
  for (const g of lists?.gfs ?? []) pushVol(g.revealVolume, g.name || '未命名金手指')
  for (const f of lists?.facs ?? []) pushVol(f.revealVolume, f.name || '未命名势力')
  const volKeys = [...byVol.keys()].sort((a, b) => a - b)

  const trashRows = useLiveQuery(
    () => (trashOpen ? listSettingTrash(projectId) : Promise.resolve([])),
    [trashOpen, projectId],
  )

  /* ---------------- 引用索引（B3-1 / B3-2） ---------------- */

  /**
   * `refTick` 不是给界面用的，是给「索引建好了没」留一个能触发重算的计数器：
   * 重建是异步的，`settingRefs` 表写完才会 update live query，
   * 没有这个 tick，第一次进页面会先看到「全部 0 引」再跳成真实数字。
   */
  const [refTick, setRefTick] = useState(0)

  useEffect(() => {
    if (!lists) return
    let on = true
    void ensureSettingRefs(projectId).then(() => {
      if (on) setRefTick((v) => v + 1)
    })
    return () => {
      on = false
    }
  }, [projectId, lists])

  // 在正文页写了字，回到设定页（window focus）时索引可能已经脏了
  useEffect(() => {
    const onFocus = () => {
      void ensureSettingRefs(projectId).then(() => setRefTick((v) => v + 1))
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [projectId])

  const refRows = useLiveQuery(
    () => db.settingRefs.where('projectId').equals(projectId).toArray(),
    [projectId, refTick],
  )

  /** 每一栏：id → 引用概况。列表的「引N」、详情章号、自检都吃这一份 */
  const refMaps = useMemo(() => {
    const byKey = new Map<string, SettingRefRow[]>()
    for (const r of refRows ?? []) {
      const k = `${r.sourceTable}|${r.sourceId}`
      const list = byKey.get(k)
      if (list) list.push(r)
      else byKey.set(k, [r])
    }
    const out = new Map<RefSourceTable, Map<number, RefSummary>>()
    for (const [k, list] of byKey) {
      const [table, id] = k.split('|')
      const t = table as RefSourceTable
      const m = out.get(t) ?? new Map<number, RefSummary>()
      m.set(Number(id), summarize(list))
      out.set(t, m)
    }
    return out
  }, [refRows])

  const refsReady = refTick > 0 && refRows != null

  /** 「未引用」集合：索引没建好时返回 undefined，宁可不显示也不误伤整栏 */
  const unusedSets = useMemo(() => {
    const pick = (table: RefSourceTable, rows: { id?: number; name: string }[] | undefined) => {
      if (!refsReady) return undefined
      const m = refMaps.get(table)
      const s = new Set<number>()
      for (const r of rows ?? []) if (r.id != null && !m?.has(r.id)) s.add(r.id)
      return s
    }
    return {
      terms: pick('terms', lists?.terms),
      factions: pick('factions', lists?.facs),
      goldenFingers: pick('goldenFingers', lists?.gfs),
      numerics: pick('numericFacts', lists?.nums),
    }
  }, [refMaps, refsReady, lists])

  /* ---------------- 设定自检（B3-3 / B3-5） ---------------- */

  const audit = useMemo(() => {
    if (!lists) return []
    return auditSettings({
      terms: liveOnly(lists.terms),
      factions: liveOnly(lists.facs),
      goldenFingers: liveOnly(lists.gfs),
      characters: lists.chars,
      numerics: liveOnly(lists.nums),
      world: liveOnly(lists.world),
      constraints: liveOnly(lists.cons),
      volumeCount: lists.vols,
      tiers: lists.tiers,
      powerRelation: lists.relation,
      chapterCount: lists.chs,
      refs: refsReady
        ? {
            terms: refMaps.get('terms') ?? new Map(),
            factions: refMaps.get('factions') ?? new Map(),
            goldenFingers: refMaps.get('goldenFingers') ?? new Map(),
            // 数值表也建了引用索引：不传就等于永远不报「这个数登记了没用过」
            numerics: refMaps.get('numericFacts') ?? new Map(),
          }
        : {},
    })
  }, [lists, refMaps, refsReady])

  const auditByKind = useMemo(() => {
    const m = new Map<AuditKind, AuditItem[]>()
    for (const it of audit) {
      const list = m.get(it.kind)
      if (list) list.push(it)
      else m.set(it.kind, [it])
    }
    return m
  }, [audit])
  const auditN = useMemo(() => auditCounts(audit), [audit])
  const [fixOpen, setFixOpen] = useState(false)
  /** 从正文反推设定（第 11 批 #16）：只出候选，勾选后才写名词表 */
  const [reverseOpen, setReverseOpen] = useState(false)
  const [libOpen, setLibOpen] = useState(false)
  /** D-08：导出只留页头一个入口 —— 工作台把「当前几条 / 选中几条 / 怎么导」上报到这里 */
  const [exportApi, setExportApi] = useState<SettingExportApi | null>(null)
  const [auditKind, setAuditKind] = useState<AuditKind | 'all'>('all')
  /** 自检列表分页：长列表不再硬截断在前 20 条 */
  const [auditPage, setAuditPage] = useState(0)
  /** 自检的轻重不能只靠颜色（色弱读不出红与黄）：聚合行与明细行都把字写出来 */
  const LEVEL_TEXT: Record<string, string> = { red: '严重', yellow: '建议' }
  const AUDIT_PAGE_SIZE = 20
  const chooseAuditKind = (k: AuditKind | 'all') => {
    setAuditKind(k)
    setAuditPage(0)
  }
  const auditList = auditKind === 'all' ? audit : auditByKind.get(auditKind) ?? []
  const auditPageCount = Math.max(1, Math.ceil(auditList.length / AUDIT_PAGE_SIZE))
  const auditPageSafe = Math.min(auditPage, auditPageCount - 1)
  const auditPageRows = auditList.slice(auditPageSafe * AUDIT_PAGE_SIZE, (auditPageSafe + 1) * AUDIT_PAGE_SIZE)

  /**
   * 体检卡与卷一清单的「未标释放卷 N 条」都跳这里。
   * 不能跳世界观栏：那一栏根本没有 no-volume 快筛，点下去只是切了个栏，
   * 作者以为「3 条」就是全部，其实名词表和等级表里的还没看到。
   */
  const showUnmarkedAudit = () => {
    if (!auditOpen) toggleAudit()
    chooseAuditKind('volume')
  }

  /** 自检条目点进去：落在对应栏，并把这一条选中 */
  const jumpToAudit = (it: AuditItem) => {
    if (it.tab === '人物谱系') {
      // 带 focus：人物页会把「功能位」那一块顶上来，而不是让人自己往下找
      navigate('/characters?focus=roles', { replace: false })
      return
    }
    const p = new URLSearchParams()
    if (it.tab !== '世界观') p.set('tab', it.tab)
    if (it.kind === 'unused') p.set('filter', 'unused')
    // 力量体系不是行表（等级是数组），没有可选的 id，跳过去就够
    if (it.tab !== '力量体系') p.set('id', String(it.id))
    setParams(p, { replace: true })
  }

  /** 当前栏的引用概况，透给列表和详情 */
  const tabRefs = useMemo(() => {
    if (!refsReady) return {}
    switch (tab) {
      case '名词表':
        return { refs: refMaps.get('terms'), unused: unusedSets.terms }
      case '势力':
        return { refs: refMaps.get('factions'), unused: unusedSets.factions }
      case '金手指':
        return { refs: refMaps.get('goldenFingers'), unused: unusedSets.goldenFingers }
      case '数值表':
        return { refs: refMaps.get('numericFacts'), unused: unusedSets.numerics }
      default:
        return {}
    }
  }, [refsReady, refMaps, unusedSets, tab])

  /** 详情里点章号 → 回正文并高亮这个词（B3-4） */
  const openChapter = (chapterIndex: number, term: string) => {
    navigate(`/manuscript?index=${chapterIndex}&hit=${encodeURIComponent(term)}`)
  }

  /**
   * 扫一遍正文（P0-1）。
   *
   * 判定不在这里重写：直接吃 lib/checks 里那一套（数值容差 / 单位同义 / 境界跨度 /
   * 越级没写代价），只滤出 numeric 与 tier 两类 —— 于是「设定页说 3 处、正文页说 3 处」，
   * 永远不会出现两套口径各说各话。只读本机正文，不改稿。
   */
  const scanContent = async () => {
    if (scanning) return
    setScanning(true)
    setScanOpen(true)
    try {
      const [chapters, characters, constraints, numericFacts, ps] = await Promise.all([
        db.chapters.where('projectId').equals(projectId).toArray(),
        db.characters.where('projectId').equals(projectId).toArray(),
        db.constraints.where('projectId').equals(projectId).toArray(),
        db.numericFacts.where('projectId').equals(projectId).toArray(),
        db.powerSystems.get(projectId),
      ])
      const items = runChecks({
        chapters,
        characters,
        constraints: constraints.filter((c) => !outOfAudit(c)),
        numericFacts: numericFacts.filter((n) => !outOfAudit(n)),
        config: DEFAULT_CHECKS,
        tiers: ps?.tiers,
        jumpRule: ps?.jumpRule,
      }).filter((i) => i.type === 'numeric' || i.type === 'tier')
      setScan({ at: Date.now(), items })
    } catch (err) {
      noteError(err, 'setting-content-scan')
      toast('扫不动：正文读不出来，稍后再试', 'error')
    } finally {
      setScanning(false)
    }
  }

  const openChangeLog = () => {
    setLogOpen(true)
    setLogRows(null)
    void bookHistory(projectId)
      .then(setLogRows)
      .catch((err) => {
        noteError(err, 'setting-change-log')
        setLogRows([])
      })
  }

  /**
   * 空态一键建维度。
   *
   * 建几条 = 体检判几条：地基体检只看 CORE_DIMS（地理 / 历史 / 规则 / 经济）。
   * 以前这里按 WORLD_DIMENSIONS 建五条（多一条「日常质感」），于是作者点了
   * 「按五个维度一次建好」，体检却报「0/4，缺：地理、历史、规则、经济」——
   * 看起来像建错了，其实只是两处口径不一致。「日常质感」仍然能在维度下拉里选，
   * 但它不是卷一的硬要求，不预建。
   */
  const seedWorld = async () => {
    const t0 = now()
    // 只建本书该有的维度：都市没有「历史」，建一条空行就是给体检挖一个永远填不满的坑
    await db.worldDims.bulkAdd(
      seedDims.map((d, i) => ({
        projectId,
        dimension: d,
        content: '',
        revealVolume: null,
        lifecycle: '在用',
        order: i + 1,
        createdAt: t0,
        updatedAt: t0,
      })),
    )
    toast(`地基 ${seedDims.length} 维建好了，逐条填内容 —— 体检按「填了内容的维度」算，建了空行不算`)
  }

  /**
   * 从金手指六问里抽约束（B3-6）。
   *
   * 和旧实现的差别：旧版把整句直接建成条目、关键词留空 —— 那种条目永远不进校验，
   * 只是把「约束词典」填成一堆死行。现在**抽不出禁区词就不建**，并说清为什么。
   */
  const extractConstraints = async () => {
    const [gfs, terms, facs, cons] = await Promise.all([
      db.goldenFingers.where('projectId').equals(projectId).toArray(),
      db.terms.where('projectId').equals(projectId).toArray(),
      db.factions.where('projectId').equals(projectId).toArray(),
      db.constraints.where('projectId').equals(projectId).toArray(),
    ])
    const exists = new Set(cons.map((r) => r.label))
    const drafts = planConstraintDrafts(gfs, {
      terms: terms.map((x) => x.name).filter(Boolean),
      factions: facs.map((x) => x.name).filter(Boolean),
    }).filter((d) => !exists.has(d.label))
    if (!drafts.length) {
      toast(
        gfs.length
          ? '没抽出能直接生效的约束：句子里没有能当禁区词的实体名 / 时间词，手动加一条更快'
          : '还没有金手指六问，约束无从抽起',
      )
      return
    }
    await db.constraints.bulkAdd(
      drafts.map((d) => ({
        projectId,
        label: d.label,
        abilityKeyword: d.abilityKeyword,
        forbidKeyword: d.forbidKeyword,
        note: `从金手指「${d.abilityKeyword}」抽出，关键词已填好，可直接改`,
        enabled: true,
        createdAt: t,
        updatedAt: t,
      })),
    )
    toast(`抽出 ${drafts.length} 条可直接生效的约束（能力词=金手指名，禁区词已认）`)
  }

  const removedTrash = async (id: number) => {
    await purgeSetting(id)
    toast('已彻底删除，不能再恢复')
  }

  const tabRef = useRef<HTMLDivElement>(null)

  const writeUrl = (s: { quick: string; q: string; id: number | null }) => {
    const p = new URLSearchParams()
    if (tab !== '世界观') p.set('tab', tab)
    if (s.quick && s.quick !== 'all') p.set('filter', s.quick)
    if (s.q) p.set('q', s.q)
    if (s.id != null) p.set('id', String(s.id))
    setParams(p, { replace: true })
  }

  const termUsed = lists?.terms.map((x) => x.type) ?? []
  const typeOptions = termTypeOptions(termUsed)
  /** 盟友 / 敌对的候选：只从势力表里选，关系图才连得出来 */
  const factionNames = (lists?.facs ?? []).map((f) => (f.name ?? '').trim()).filter(Boolean)

  const termExtras: QuickExtra[] = [
    {
      key: 'legacy',
      label: '旧类型',
      test: (r) => {
        const v = String(r.type ?? '')
        return v !== '' && !(TERM_TYPES as readonly string[]).includes(v)
      },
    },
    { key: 'unreleased', label: '未标卷', test: (r) => r.revealVolume == null },
  ]

  const config = useMemo<WorkbenchConfig<never> | null>(() => {
    if (!lists) return null
    const BUILDERS: Record<string, () => WorkbenchConfig<never>> = {
      '世界观': () => ({
        table: db.worldDims,
        fields: fieldsOf('世界观', { worldDims: lists.world.map((w) => w.dimension), worldBaseDims: dims }),
        titleKey: SETTING_TITLE_KEY['世界观'],
        addLabel: '加一个维度',
        rows: lists.world,
        requiredKeys: requiredKeysOf('世界观'),
        // 列表第二行只放「内容的第一句」：整段 80 个字在列表行里读不完，也不是列表该干的活
        summary: (r: Record<string, unknown>) => firstSentence(String(r.content ?? '')),
        badge: (r: Record<string, unknown>) => (
          <Badge tone={r.revealVolume == null ? 'muted' : 'brand'}>
            {r.revealVolume == null ? '未释放' : `卷${r.revealVolume}`}
          </Badge>
        ),
        validateField: (key: string, value: unknown, row: Record<string, unknown>) => {
          if (key !== 'dimension') return null
          const v = String(value ?? '').trim()
          if (!v) return null
          const dup = lists.world.find((w) => w.id !== row.id && (w.dimension ?? '').trim() === v)
          return dup ? `「${v}」这一维已经有了 —— 去改那一条，别建第二条` : null
        },
        makeDefault: (rows: never[]) => {
          const used = new Set(lists.world.map((w) => (w.dimension ?? '').trim()))
          const free = dims.find((d) => !used.has(d)) ?? dims[0] ?? '地理'
          return {
            projectId,
            dimension: free,
            content: '',
            revealVolume: null,
            lifecycle: '在用',
            order: nextOrder(rows as unknown as { order?: number }[]),
            createdAt: t,
            updatedAt: t,
          }
        },
        // 空态只说「这里是什么」，一句为止，别写成说明书（P1-B8）
        empty: '维度：' + dims.join(' / ') + '。',
        hint: '失败点：设定写得比正文还多，但读者在卷一一个都没看到。势力不在这里写 —— 去「势力」栏。',
        detailTop: !readOnly ? <WorldContentAi projectId={projectId} /> : undefined,
      }) as unknown as WorkbenchConfig<never>,
      '势力': () => ({
        table: db.factions,
        fields: fieldsOf('势力', { factionNames, factionTypes: factionTypesFor(profile) }),
        titleKey: SETTING_TITLE_KEY['势力'],
        addLabel: '加一个势力',
        rows: lists.facs,
        requiredKeys: requiredKeysOf('势力'),
        summary: (r: Record<string, unknown>) =>
          String(r.ideology || r.stance || '').replace(/\s+/g, ' ').slice(0, 80),
        badge: (r: Record<string, unknown>) => <Badge>{String(r.type || '其他')}</Badge>,
        typeFilter: { key: 'type', label: '类型', options: factionTypesFor(profile) },
        validateField: (key: string, value: unknown, row: Record<string, unknown>) => {
          if (key !== 'name') return null
          const v = String(value ?? '').trim()
          if (!v) return null
          const dup = lists.facs.find((f) => f.id !== row.id && (f.name ?? '').trim() === v)
          return dup ? `「${v}」已经在势力表里了 —— 改那一条，别建重名` : null
        },
        // 成员不再是手填字段：从人物档案的「所属阵营」反查
        detailAside: (r: Record<string, unknown>) => {
          const name = String(r.name ?? '').trim()
          if (!name) return null
          // B2 / C-P0-2：先认 factionId，再认名字。只比名字会让「青云 宗 / 青云宗」这种手打差异整片漏掉
          const members = factionMembers(lists.chars, { id: r.id == null ? undefined : Number(r.id), name })
          return (
            <div className="rounded-lg border border-line/70 bg-paper/40 px-2.5 py-2 text-small leading-relaxed">
              <div className="mb-1 font-medium text-ink-soft">成员（从人物档案反查）</div>
              {members.length ? (
                <div className="flex flex-wrap gap-1">
                  {members.map((c) => (
                    <Link
                      key={c.id}
                      to="/characters"
                      className="rounded border border-line px-1.5 py-0.5 text-ink-soft hover:border-brand/45 hover:text-brand"
                    >
                      {c.name}
                      <span className="ml-1 text-ink-soft/85">{c.role || '未定功能位'}</span>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="space-y-1 text-ink-soft/85">
                  <p>还没有人挂在这个势力下。</p>
                  <p>
                    去人物档案的「阵营」下拉里选「{name}」—— 选一次，两处都显示，id 也一起写上。
                    如果确定有人写了这个名字却没出现在这里，多半是历史手打数据（多了空格或错字），在人物卡里重选一次即可。
                  </p>
                </div>
              )}
            </div>
          )
        },
        makeDefault: (rows: never[]) => ({
          projectId,
          name: '',
          type: '宗门',
          ideology: '',
          stance: '',
          allies: [],
          enemies: [],
          note: '',
          revealVolume: null,
          lifecycle: '在用',
          order: nextOrder(rows as unknown as { order?: number }[]),
          createdAt: t,
          updatedAt: t,
        }),
        empty: '先记立场和盟友敌对，成员从人物档案反查。',
        hint: '势力关系是长篇最容易串线的地方：盟友、敌对从表里选，写到冲突时才不混。',
      }) as unknown as WorkbenchConfig<never>,
      '金手指': () => ({
        table: db.goldenFingers,
        fields: fieldsOf('金手指', { chapterCount: lists.chs }),
        titleKey: SETTING_TITLE_KEY['金手指'],
        addLabel: '加一个金手指',
        rows: lists.gfs,
        requiredKeys: requiredKeysOf('金手指'),
        summary: (r: Record<string, unknown>) => String(r.ability ?? '').replace(/\s+/g, ' ').slice(0, 80),
        badge: (r: Record<string, unknown>) => {
          // D-12：原来只数「非空」，于是「强」也算填了，一格一个字就能全绿——
          // 全绿既不说明想清楚了，也不说明能拿去挡读者。少于 THIN 个非空白字的不计数，
          // 并在 title 里点名是哪几问还太短（只给作者看，不当规则拦保存）。
          const THIN = 4
          const SIX: [string, unknown][] = [
            ['能力', r.ability],
            ['边界', r.boundary],
            ['代价', r.cost],
            ['成长', r.growthPath],
            ['限制', r.failCondition],
            ['反制', r.counter],
          ]
          const len = (v: unknown) => String(v ?? '').trim().length
          const filled = SIX.filter(([, v]) => len(v) >= THIN).length
          const thin = SIX.filter(([, v]) => len(v) > 0 && len(v) < THIN).map(([k]) => k)
          return (
            <Badge tone={filled === 6 ? 'brand' : 'warn'}>
              <span title={thin.length ? `这几问写得太短，还没算填：${thin.join(' / ')}` : `六问各写满一句才算齐`}>
                六问 {filled}/6
              </span>
            </Badge>
          )
        },
        // 成长路径要和等级表对得上：把等级名列出来，别让人另写一套
        detailAside: () => {
          const tiers = lists.tiers
          if (!tiers.length) {
            return (
              <p className="rounded-lg border border-dashed border-line px-2.5 py-2 text-small leading-relaxed text-ink-soft">
                力量体系还没有等级表 —— 成长路径写了几个阶段，那边就得有几级。
              </p>
            )
          }
          return (
            <div className="rounded-lg border border-line/70 bg-paper/40 px-2.5 py-2 text-small leading-relaxed">
              <div className="mb-1 font-medium text-ink-soft">成长路径要对上的等级（力量体系）</div>
              <div className="flex flex-wrap gap-1">
                {tiers.map((x, i) => (
                  <span key={`${x.name}-${i}`} className="rounded border border-line px-1.5 py-0.5 text-ink-soft">
                    {i + 1}. {x.name || '未命名'}
                    {x.revealVolume ? ` · 卷${x.revealVolume}` : ''}
                  </span>
                ))}
              </div>
            </div>
          )
        },
        makeDefault: () => ({
          projectId,
          name: '',
          ability: '',
          boundary: '',
          cost: '',
          growthPath: '',
          failCondition: '',
          counter: '',
          revealVolume: null,
          awakeningChapter: null,
          lifecycle: '在用',
          createdAt: t,
          updatedAt: t,
        }),
        empty: '能力、边界、代价、成长、限制、反制——六问缺一件就会崩。',
        hint: '只有「能力」没有「限制」的金手指，写到 30 万字就无敌，然后全书失速。',
        detailTop: !readOnly ? <GoldenCostAi projectId={projectId} /> : undefined,
      }) as unknown as WorkbenchConfig<never>,
      '名词表': () => ({
        table: db.terms,
        fields: fieldsOf('名词表', { termTypes: typeOptions }),
        titleKey: SETTING_TITLE_KEY['名词表'],
        addLabel: '加一个名词',
        rows: lists.terms,
        requiredKeys: requiredKeysOf('名词表'),
        // 正文替作者记着名字、作者替正文记着定义 —— 这两份以前靠人来回翻，现在让机器先扫一遍
        toolbarExtra: (
          <button
            type="button"
            data-testid="nf-reverse-open"
            onClick={() => setReverseOpen(true)}
            title="扫正文，把反复出现、但名词表里还没有的专名挑出来（出现 3 次以上才提，只出候选）"
            className="inline-flex h-8 shrink-0 items-center rounded-md border border-line px-2 text-small text-ink-soft hover:border-ink-soft/60 hover:text-ink"
          >
            从正文反推
          </button>
        ),
        summary: (r: Record<string, unknown>) => String(r.definition ?? '').replace(/\s+/g, ' ').slice(0, 80),
        badge: (r: Record<string, unknown>) => (
          <Badge tone={typeOptions.indexOf(String(r.type)) >= TERM_TYPES.length ? 'warn' : 'neutral'}>
            {String(r.type || '未分类')}
          </Badge>
        ),
        typeFilter: { key: 'type', label: '类型', options: typeOptions },
        quickExtras: termExtras,
        // 状态与首现章由正文索引算：一条都不手填
        detailAside: (r: Record<string, unknown>) => {
          const id = r.id as number | undefined
          const sum = id != null ? refMaps.get('terms')?.get(id) : undefined
          if (!refsReady || !sum) {
            return (
              <p className="rounded-lg border border-line/60 bg-paper/40 px-2.5 py-2 text-small leading-relaxed text-ink-soft">
                {refsReady
                  ? '状态：未登场 · 正文里还没出现过这个名字（或它的别名）'
                  : '正在扫正文，状态与首现章稍后给出…'}
              </p>
            )
          }
          return (
            <p className="rounded-lg border border-line/60 bg-paper/40 px-2.5 py-2 text-small leading-relaxed text-ink-soft">
              状态：已登场 · 首现第 <span className="tabular-nums text-ink">{sum.firstIndex ?? '—'}</span> 章 · 共{' '}
              <span className="tabular-nums text-ink">{sum.total}</span> 次（由正文索引算，不用手填）
            </p>
          )
        },
        makeDefault: () => ({
          projectId,
          name: '',
          type: TERM_TYPES[0],
          aliases: [],
          definition: '',
          revealVolume: null,
          note: '',
          lifecycle: '在用',
          createdAt: t,
          updatedAt: t,
        }),
        // 先有能力再承诺：别拿「写到 50 万字」当卖点（P1-A2）
        empty: '名词表参与正文随查与校验（别名也认）。',
        hint: '这里只收「不是人、不是组织」的词：人 → 人物谱系，组织 → 势力栏。称谓校验会读人物库的别名。',
        detailNote: (r: Record<string, unknown>) => {
          const hint = legacyTermHint(String(r.type ?? ''))
          return hint ? (
            <p className="rounded-lg border border-warn-line bg-warn-bg px-2.5 py-2 text-small leading-relaxed text-warn-ink">
              {hint}
            </p>
          ) : null
        },
      }) as unknown as WorkbenchConfig<never>,
      '约束词典': () => ({
        table: db.constraints,
        fields: fieldsOf('约束词典'),
        titleKey: SETTING_TITLE_KEY['约束词典'],
        addLabel: '加一条约束',
        rows: lists.cons,
        requiredKeys: requiredKeysOf('约束词典'),
        summary: (r: Record<string, unknown>) =>
          r.abilityKeyword && r.forbidKeyword
            ? `能力词「${r.abilityKeyword}」× 禁区词「${r.forbidKeyword}」`
            : '还缺关键词，暂时不参与校验',
        badge: (r: Record<string, unknown>) => (
          <Badge tone={!r.enabled ? 'muted' : r.abilityKeyword && r.forbidKeyword ? 'brand' : 'warn'}>
            {!r.enabled ? '已停用' : r.abilityKeyword && r.forbidKeyword ? '生效中' : '缺关键词'}
          </Badge>
        ),
        quickExtras: [
          { key: 'inactive', label: '未生效', test: (r: Record<string, unknown>) => !r.enabled || !r.abilityKeyword || !r.forbidKeyword },
        ],
        makeDefault: () => ({
          projectId,
          label: '',
          abilityKeyword: '',
          forbidKeyword: '',
          note: '',
          enabled: true,
          lifecycle: '在用',
          createdAt: t,
          updatedAt: t,
        }),
        empty: '例：能力词「飞」+ 禁区词「白天」→ 白天飞起来就报警。',
        hint: '只有两条都填了才会参与校验；判定结果一律是「候选」，最终由你确认。',
        detailTop: !readOnly ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2">
            <p className="text-small leading-relaxed text-ink-soft">一条 = 能力词 + 禁区词，词之间用 | 分隔可写多个。</p>
            <Btn size="sm" onClick={() => void extractConstraints()}>
              从金手指六问提取候选
            </Btn>
          </div>
        ) : undefined,
      }) as unknown as WorkbenchConfig<never>,
      '数值表': () => ({
        table: db.numericFacts,
        fields: fieldsOf('数值表'),
        titleKey: SETTING_TITLE_KEY['数值表'],
        addLabel: '加一条数值',
        rows: lists.nums,
        requiredKeys: requiredKeysOf('数值表'),
        // 徽标已经显示「12 · 无单位」了，摘要里再抄一遍数字只是噪音
        summary: (r: Record<string, unknown>) => {
          const note = String(r.note ?? '').replace(/\s+/g, ' ').slice(0, 80)
          if (note) return note
          const unit = r.unit == null ? '' : String(r.unit).trim()
          return unit ? '' : '没写单位'
        },
        badge: (r: Record<string, unknown>) => {
          const unit = r.unit == null ? '' : String(r.unit).trim()
          const label = numericLabel(r.value, unit)
          // 有值没单位：补一句「无单位」，否则「12」是 12 栋还是 12 人只能点开看
          return unit || label === '未填' ? (
            <Badge>{label}</Badge>
          ) : (
            <Badge tone="warn" title="没写单位：正文里的「十二」和「十二万」会被当成同一个数">
              {label} · 无单位
            </Badge>
          )
        },
        quickExtras: [
          { key: 'novalue', label: '有名无值', test: (r: Record<string, unknown>) => String(r.name ?? '').trim() !== '' && !hasNumericValue(r.value) },
        ],
        makeDefault: () => ({
          projectId,
          name: '',
          // 没填就是 null：0 是一个真实的数，会被正文校验当真值
          value: null,
          unit: '',
          unitAliases: [],
          tolerance: null,
          note: '',
          lifecycle: '在用',
          createdAt: t,
          updatedAt: t,
        }),
        empty: '登记绝不能写错的数：楼栋、人数、距离、金额。',
        hint: '支持阿拉伯数字与中文数字（七栋 / 十二人 / 一百二十里）。单位留空则只比数字；栋/幢、元/块这类同义已内置。',
      }) as unknown as WorkbenchConfig<never>,
    }
    return BUILDERS[tab]?.() ?? null
  }, [lists, tab, readOnly, filter, q, urlId, t, projectId, typeOptions.join('|'), factionNames.join('|'), refsReady, refMaps]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-4">
      <PageHeader
        back="/direction"
        title="设定"
        desc={
          <span title="设定库是全书的地基：人名、名词写在这里，后面才查得动、校得出来。标了卷次才会进卷一释放清单；没标的会一直挂在未标里。">
            人名、名词写在这里；标了卷才进释放清单。
          </span>
        }
        actions={
          <div className="flex items-center gap-2.5">
            {readOnly && <Badge tone="warn">只读 · {role}</Badge>}
            {!readOnly && (
              <button
                type="button"
                onClick={() => setLibOpen(true)}
                data-testid="nf-lib-open"
                className="inline-flex h-8 items-center rounded-lg px-2 text-small text-ink-soft/85 transition-colors hover:bg-paper-deep hover:text-ink"
                title="从同系列的另一本书里复制设定（同名自动跳过，可撤销）"
              >
                从系列带入
              </button>
            )}
            <SettingBibleMenu projectId={projectId} current={config ? exportApi : null} />
            {save.text && (
              <span
                aria-live="polite"
                className={`text-small tabular-nums ${
                  save.tone === 'warn' ? 'text-danger-ink' : save.tone === 'ok' ? 'text-brand' : 'text-ink-soft'
                }`}
              >
                {save.text}
              </span>
            )}
          </div>
        }
      />

      {readOnly && (
        <div
          role="status"
          className="rounded-xl border border-line bg-surface px-4 py-2.5 text-small leading-relaxed text-ink-soft"
        >
          当前身份「{role}」只能查看：能看、能导出，不能改。输入框已锁定，新增 / 删除 / 保存都在写库前再拦一次。
          {ROLE_HINT[role]} 要改内容，去设置里把本机身份切回「作者」。
        </div>
      )}

      <DirectionRuler projectId={projectId} />

      {/* 三块诊断并成一张卡（L-01）：折叠态从 363px 收到约 100px，工作区才回到首屏 */}
      <div className="divide-y divide-line/70 rounded-xl border border-line bg-surface">
      <DiagRow
        title="地基体检"
        open={healthOpen}
        actions={
          <div className="flex flex-wrap items-center gap-2 text-small text-ink-soft">
            <span className="tabular-nums">
              设定 {status.score}/{status.total}
              {status.gaps > 0 ? ` · ${status.gaps} 处缺口` : ' · 全填了'}
            </span>
            <button
              type="button"
              onClick={showUnmarkedAudit}
              className="min-h-7 inline-flex items-center rounded-md border border-line px-2 text-small text-ink-soft transition-[color,border-color,background-color] hover:border-ink-soft/60 hover:text-ink "
              title="看全部没标释放卷的条目（名词表 / 势力 / 金手指 / 世界观 / 等级表），在自检里筛出来"
            >
              未标释放卷 {status.unmarked} 条 →
            </button>
            {auditN.unused > 0 && (
              <button
                type="button"
                onClick={() => pick('名词表', 'unused')}
                className="min-h-7 inline-flex items-center rounded-md border border-line px-2 text-small text-ink-soft transition-[color,border-color,background-color] hover:border-ink-soft/60 hover:text-ink "
                title="正文里一次都没出现过的设定"
              >
                从未引用 {auditN.unused} 条 →
              </button>
            )}
            {status.gaps > 0 && (
              <button
                type="button"
                onClick={toggleHealth}
                aria-expanded={healthOpen}
                className="min-h-7 inline-flex items-center rounded-md border border-line px-2 text-small text-ink-soft transition-[color,border-color,background-color] hover:border-ink-soft/60 hover:text-ink "
              >
                {healthOpen ? '收起' : '展开'}
              </button>
            )}
          </div>
        }
      >
        {healthOpen && status.gaps > 0 ? (
          <>
            <div className="grid gap-2 grid-cols-2">
              <HealthTile
                label="卷一地基（世界观）"
                value={worldGroup.done}
                total={worldGroup.total}
                note={worldGroup.note || seedDims.join('、') + ' 都写了内容'}
                onJump={() => pick('世界观', worldGroup.done < worldGroup.total ? 'missing' : 'all')}
              />
              <HealthTile
                label="人物功能位"
                value={charGroup.done}
                total={charGroup.total}
                note={charGroup.note || '六个功能位都有人'}
                onJump={() => navigate('/characters?focus=roles')}
              />
              {!profile.hiddenTabs.includes('金手指') && (
              <HealthTile
                label={`${gLabel}六问`}
                value={gfGroup.done}
                total={gfGroup.total}
                note={gfGroup.n === 0 ? `还没有${gLabel} —— 这本靠什么活下来？` : gfGroup.note || `${gfGroup.n} 个都齐了`}
                onJump={() => pick('金手指')}
              />
              )}
              {!profile.hiddenTabs.includes('势力') && (
              <HealthTile
                label={fLabel}
                value={factionGroup.done}
                total={factionGroup.total}
                note={factionGroup.n === 0 ? `还没有${fLabel} —— 阵营与对立关系先落一条` : factionGroup.note || `${factionGroup.n} 个都有名字`}
                onJump={() => pick('势力')}
              />
              )}
            </div>

            <div className="mt-2 flex flex-wrap gap-1.5">
              {restGroups.map((g) => (
                <button
                  key={g.key}
                  type="button"
                  onClick={() => pick(g.label as Tab)}
                  className={`min-h-7 inline-flex items-center gap-1 rounded-md border px-2 text-small transition-[color,border-color,background-color] ${
                    g.filled
                      ? 'border-brand/25 bg-brand/[0.04] text-brand'
                      : 'border-line text-ink-soft hover:border-ink-soft/60 hover:text-ink'
                  }`}
                >
                  {g.label}
                  <span className="tabular-nums opacity-80">
                    {g.total > 1 ? `${g.done}/${g.total}` : g.filled ? '已建' : '未建'}
                  </span>
                </button>
              ))}
            </div>

            <details className="mt-2 rounded-lg border border-line bg-paper/50 px-3 py-2">
              <summary className="cursor-pointer select-none text-small text-ink-soft">
                卷一释放清单与分卷分布（{volKeys.length ? `${volKeys.length} 个卷次已标` : '还没标'}）
              </summary>
              <div className="mt-2 space-y-1 text-small leading-relaxed">
                {volKeys.length === 0 && (
                  <div className="text-ink-soft">还没有条目标了释放卷 —— 标了才知道卷一卷二各放什么，这一栏才叫「释放量」。</div>
                )}
                {volKeys.map((v) => (
                  <div key={v} className="flex gap-2">
                    <span className="w-14 shrink-0 text-ink-soft">第 {v} 卷</span>
                    <span className="text-ink">{byVol.get(v)?.join(' · ')}</span>
                  </div>
                ))}
                <div className="pt-1 text-ink-soft">
                  未标释放卷：{status.unmarked} 条 —— 不影响写作，只是不进卷一清单。
                  {status.unmarked > 0 && (
                    <button
                      type="button"
                      onClick={showUnmarkedAudit}
                      className="min-h-7 ml-1 text-brand underline decoration-line underline-offset-2"
                    >
                      只看这些
                    </button>
                  )}
                </div>
              </div>
            </details>
          </>
        ) : (
          <div className="space-y-1.5">
            <div className="text-small text-ink-soft/85">最缺的 3 项（点一下直接去补）：</div>
            <div className="flex flex-wrap gap-2">
              {[...status.groups]
                .sort((a, b) => {
                  // 未建且完全没内容的排最前；其余按缺口降序
                  const gap = (g: typeof a) => (g.total > 0 ? g.total - g.done : g.filled ? 0 : 99)
                  return gap(b) - gap(a)
                })
                .slice(0, 3)
                .map((g) => (
                  <button
                    key={g.key}
                    type="button"
                    onClick={() => pick(g.label as Tab)}
                    className="min-h-7 inline-flex max-w-full items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-small text-left transition-colors hover:border-brand/45 hover:text-ink"
                    title={g.note || '点开这一栏'}
                  >
                    <span className="shrink-0 font-medium text-ink">{g.label}</span>
                    <span className="truncate text-ink-soft/85">
                      {g.note || (g.total > 1 ? `${g.done}/${g.total}` : g.filled ? '已齐' : '还没建')}
                    </span>
                  </button>
                ))}
            </div>
          </div>
        )}
      </DiagRow>

      <DiagRow
        title="设定自检"
        open={auditOpen}
        actions={
          <div className="flex flex-wrap items-center gap-1.5 text-small text-ink-soft">
            <span className="tabular-nums">
              {audit.length === 0 ? '没有发现对不上的地方' : `${audit.length} 处待确认`}
            </span>
            {!refsReady && <span className="text-ink-soft/85">（索引建立中…）</span>}
            {audit.length > 0 && (
              <button
                type="button"
                onClick={() => setFixOpen(true)}
                data-testid="nf-fix-open"
                className="min-h-7 inline-flex items-center rounded-md border border-brand/45 px-2 text-small text-brand transition-colors hover:bg-brand/8"
                title="把「没名字 / 标了不存在的卷 / 没标释放卷 / 数值没单位」一次修掉（每条都留历史，可撤销）"
              >
                一键修复
              </button>
            )}

            <button
              type="button"
              onClick={toggleAudit}
              aria-expanded={auditOpen}
              className="min-h-7 inline-flex items-center rounded-md border border-line px-2 text-small text-ink-soft transition-[color,border-color,background-color] hover:border-ink-soft/60 hover:text-ink "
            >
              {auditOpen ? '收起' : '展开'}
            </button>
          </div>
        }
      >
        {auditOpen && (
        <>
        <div className="sticky top-2 z-10 -mx-1 flex flex-wrap gap-1.5 rounded-lg bg-surface/95 px-1 py-1.5 backdrop-blur-sm">
          <button
            type="button"
            aria-pressed={auditKind === 'all'}
            onClick={() => chooseAuditKind('all')}
            className={`min-h-7 inline-flex items-center gap-1 rounded-md border px-2 text-small transition-[color,border-color,background-color] ${
              auditKind === 'all' ? 'border-brand/45 bg-brand/8 text-brand' : 'border-line text-ink-soft hover:text-ink'
            }`}
          >
            所有类型 <span className="tabular-nums opacity-80">{audit.length}</span>
          </button>
          {AUDIT_ORDER.map((k) => {
            const n = auditN[k] ?? 0
            const on = auditKind === k
            return (
              <button
                key={k}
                type="button"
                aria-pressed={on}
                onClick={() => chooseAuditKind(on ? 'all' : k)}
                disabled={n === 0}
                className={`min-h-7 inline-flex items-center gap-1 rounded-md border px-2 text-small transition-[color,border-color,background-color] ${
                  n === 0
                    ? 'border-line/60 text-ink-soft/60'
                    : on
                      ? 'border-brand/45 bg-brand/8 text-brand'
                      : k === 'unnamed'
                        ? 'border-danger-line text-danger-ink hover:bg-danger-bg'
                        : 'border-line text-ink-soft hover:text-ink'
                }`}
              >
                {AUDIT_LABEL[k]} <span className="tabular-nums opacity-80">{n}</span>
              </button>
            )
          })}
        </div>

        {/* 「所有类型」下按类型聚合成一行：45 条「从未引用」原本要占 45 行，
            把首屏撑成三屏，真正要改的第一条反而看不见。点一行就筛到那一类。 */}
        {audit.length > 0 && auditKind === 'all' && (
          <ul className="mt-2 divide-y divide-line/70" data-audit-groups>
            {AUDIT_ORDER.filter((k) => (auditN[k] ?? 0) > 0).map((k) => {
              const group = audit.filter((it) => it.kind === k)
              const preview = group.slice(0, 3).map((x) => x.name).join('、')
              const red = group.some((x) => x.level === 'red')
              return (
                <li key={k}>
                  <button
                    type="button"
                    data-audit-group={k}
                    data-testid="nf-audit-group"
                    onClick={() => chooseAuditKind(k)}
                    className="min-h-7 flex w-full items-start gap-2 px-0.5 py-1.5 text-left text-small leading-relaxed hover:text-ink"
                  >
                    <span
                      className={`mt-0.5 shrink-0 rounded px-1 text-micro ${
                        red ? 'bg-danger-bg text-danger-ink' : 'bg-paper-deep text-ink-soft'
                      }`}
                    >
                      {AUDIT_LABEL[k]}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="font-medium tabular-nums text-ink">{group.length} 条</span>
                      <span className={`ml-1.5 rounded px-1 text-micro ${red ? 'text-danger-ink' : 'text-ink-soft/85'}`}>
                        {LEVEL_TEXT[red ? 'red' : 'yellow']}
                      </span>
                      <span className="text-ink-soft">
                        {' · '}
                        {preview}
                        {group.length > 3 ? ` 等 ${group.length} 条` : ''}
                      </span>
                    </span>
                    <span className="shrink-0 text-ink-soft/85">看这 {group.length} 条 →</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {audit.length > 0 && auditKind !== 'all' && (
          <>
            <button
              type="button"
              onClick={() => chooseAuditKind('all')}
              className="min-h-7 mt-2 inline-flex items-center rounded-md border border-line px-2 py-0.5 text-small text-ink-soft transition-[color,border-color] hover:border-ink-soft/60 hover:text-ink "
            >
              ← 回到全部类型
            </button>
            <ul className="mt-2 divide-y divide-line/70">
              {auditPageRows.map((it) => (
                <li key={it.key}>
                  <button
                    type="button"
                    data-testid="nf-audit-item"
                    data-audit-kind={it.kind}
                    onClick={() => jumpToAudit(it)}
                    className="min-h-7 flex w-full items-start gap-2 px-0.5 py-1.5 text-left text-small leading-relaxed hover:text-ink"
                  >
                    <span
                      className={`mt-0.5 shrink-0 rounded px-1 text-micro ${
                        it.level === 'red' ? 'bg-danger-bg text-danger-ink' : 'bg-paper-deep text-ink-soft'
                      }`}
                    >
                      {AUDIT_LABEL[it.kind]}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="font-medium text-ink">{it.name}</span>
                      <span className="ml-1.5 text-micro text-ink-soft/85">{LEVEL_TEXT[it.level] ?? '建议'}</span>
                      <span className="text-ink-soft"> · {it.detail}</span>
                    </span>
                    <span className="shrink-0 text-ink-soft/85">{it.tab} →</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {auditKind !== 'all' && auditPageCount > 1 && (
          <div className="mt-2 flex items-center justify-between gap-2 text-small text-ink-soft">
            <span className="tabular-nums">
              第 {auditPageSafe + 1} / {auditPageCount} 页 · 共 {auditList.length} 条
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={auditPageSafe === 0}
                onClick={() => setAuditPage((p) => Math.max(0, p - 1))}
                className="min-h-7 rounded-md border border-line px-2 py-0.5 transition-colors hover:border-brand/45 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                ← 上一页
              </button>
              <button
                type="button"
                disabled={auditPageSafe >= auditPageCount - 1}
                onClick={() => setAuditPage((p) => Math.min(auditPageCount - 1, p + 1))}
                className="min-h-7 rounded-md border border-line px-2 py-0.5 transition-colors hover:border-brand/45 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                下一页 →
              </button>
            </div>
          </div>
        )}
        </>
        )}
      </DiagRow>

      <DiagRow
        title="正文对不上"
        open={scanOpen}
        actions={
          <div className="flex flex-wrap items-center gap-2 text-small text-ink-soft">
            <span className="tabular-nums" aria-live="polite">
              {scanning ? '正在扫正文…' : scan ? `${scan.items.length} 处` : '还没扫过'}
            </span>
            {scan && (
              <span className="text-ink-soft/85 tabular-nums">
                扫于 {new Date(scan.at).toLocaleTimeString('zh-CN', { hour12: false })}
              </span>
            )}
            <button
              type="button"
              data-testid="nf-scan-content"
              onClick={() => void scanContent()}
              disabled={scanning || !lists?.chs}
              className="min-h-7 inline-flex items-center rounded-md border border-brand/45 px-2 text-small text-brand transition-colors hover:bg-brand/8 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {scan ? '重新扫' : '扫一遍正文'}
            </button>
            {scan && scan.items.length > 0 && (
              <Link to="/revision" className="text-brand underline decoration-line underline-offset-2">
                去正文校验 →
              </Link>
            )}
            <button
              type="button"
              data-testid="nf-scan-toggle"
              aria-expanded={scanOpen}
              onClick={() => setScanOpen((v) => !v)}
              className="min-h-7 inline-flex items-center rounded-md border border-line px-2 text-small text-ink-soft transition-[color,border-color,background-color] hover:border-ink-soft/60 hover:text-ink"
            >
              {scanOpen ? '收起明细' : '看明细'}
            </button>
          </div>
        }
      >
        {scanOpen && (
          <>
        {!scan ? (
          <p className="text-small leading-relaxed text-ink-soft">
            {lists?.chs
              ? `全书 ${lists.chs} 章。点一下把登记的数与境界名跟正文对一遍 —— 只读本机稿子，不动一个字。`
              : '还没有正文：写下第一章之后再来扫。'}
          </p>
        ) : scan.items.length === 0 ? (
          <p className="text-small leading-relaxed text-ink-soft">
            扫完 {lists?.chs ?? 0} 章：登记的数与境界名都对得上。改过正文后点「重新扫」。
          </p>
        ) : (
          <ul className="divide-y divide-line/70">
            {scan.items.slice(0, 30).map((it) => (
              <li key={it.key}>
                <button
                  type="button"
                  data-testid="nf-scan-item"
                  onClick={() => navigate(`/manuscript?index=${it.chapterIndex}&hit=${encodeURIComponent(it.hits[0] ?? '')}`)}
                  className="min-h-7 flex w-full items-start gap-2 px-0.5 py-1.5 text-left text-small leading-relaxed hover:text-ink"
                >
                  <span
                    className={`mt-0.5 shrink-0 rounded px-1 text-micro ${
                      it.level === 'red' ? 'bg-danger-bg text-danger-ink' : 'bg-paper-deep text-ink-soft'
                    }`}
                  >
                    {it.level === 'red' ? '严重' : '候选'}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="font-medium text-ink">{it.title}</span>
                    <span className="text-ink-soft"> · {it.detail}</span>
                  </span>
                  <span className="shrink-0 text-ink-soft/85">第 {it.chapterIndex} 章 →</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {scan && scan.items.length > 30 && (
          <p className="mt-2 text-small text-ink-soft">
            还有 {scan.items.length - 30} 条 —— 去「正文 · 校验」按章看，那里能逐条忽略。
          </p>
        )}
          </>
        )}
      </DiagRow>
      </div>

      {libOpen && (
        <UniverseImportDialog projectId={projectId} onClose={() => setLibOpen(false)} onDone={() => {}} />
      )}

      {reverseOpen && <SettingReverseDialog projectId={projectId} onClose={() => setReverseOpen(false)} />}

      {fixOpen && (
        <SettingFixDialog
          items={audit}
          volumeCount={lists?.vols ?? 0}
          onClose={() => setFixOpen(false)}
          onDone={() => chooseAuditKind('all')}
        />
      )}

      {/* 分区条横排在上、工作台两栏在下：一条版式走到底，窗口多宽都不换骨架。
          左栏导航那 168px 全部还给详情 —— 详情能不能读完一条，比「像不像桌面」重要。 */}
      <div className="grid grid-cols-1 gap-3">
        <div
          ref={tabRef}
          role="tablist"
          aria-label="设定分区"
          aria-orientation="vertical"
          onKeyDown={(e) => {
            // 纵向导航：上下键为主，左右键也保留（老用户习惯）
            const prev = e.key === 'ArrowUp' || e.key === 'ArrowLeft'
            const next = e.key === 'ArrowDown' || e.key === 'ArrowRight'
            if (!prev && !next) return
            e.preventDefault()
            const i = tabs.findIndex((x) => x.id === tab)
            const to = next ? Math.min(tabs.length - 1, i + 1) : Math.max(0, i - 1)
            pick(tabs[to].id as Tab)
            requestAnimationFrame(() => {
              tabRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[to]?.focus()
            })
          }}
          className="thin-scroll flex h-fit w-full flex-wrap items-center gap-0.5 self-start rounded-xl border border-line bg-surface p-1.5"
        >
          {tabs.map(({ id: x }) => {
            const n = counts[x] ?? 0
            const on = tab === x
            return (
              <button
                key={x}
                role="tab"
                data-setting-tab={x}
                aria-selected={on}
                tabIndex={on ? 0 : -1}
                onClick={() => pick(x)}
                className={`min-h-7 flex shrink-0 items-center gap-1.5 rounded-lg border-l-2 px-2 py-1.5 text-left text-small transition-colors ${
                  on
                    ? 'border-brand bg-brand/8 font-medium text-ink'
                    : 'border-transparent text-ink-soft hover:bg-paper-deep/70 hover:text-ink'
                }`}
              >
                <span className="truncate">{tabLabelOf(profile, x)}</span>
                {/* 光秃秃一个数会被读成「完成度」；带量词才知道是「这一栏有几条」。
                    力量体系数的是等级，不是条目，必须写「级」。 */}
                {/* 每个分区都带一条数（力量体系按「级」计）；一行放不下就折到第二行 */}
                <span
                  className={`ml-auto shrink-0 rounded-full px-1.5 text-micro tabular-nums ${
                    on ? 'bg-brand/25 text-brand' : 'bg-paper-deep/60 text-ink-soft/85'
                  }`}
                >
                  {n}
                  {' '}
                  {tabUnit(x)}
                </span>
              </button>
            )
          })}
        </div>

        {hiddenTabNote(profile) && (
          <p className="rounded-lg border border-line/70 bg-paper/50 px-3 py-2 text-small leading-relaxed text-ink-soft">
            {hiddenTabNote(profile)}
          </p>
        )}

        <div className="min-w-0 space-y-3">
          {tab === '世界观' && !readOnly && lists && lists.world.length === 0 && (
            <button
              type="button"
              onClick={seedWorld}
              className="min-h-7 flex w-full items-center justify-between gap-3 rounded-xl border border-dashed border-line bg-surface px-4 py-2.5 text-left transition hover:border-brand/45"
            >
              <span className="min-w-0">
                <span className="block text-h3 font-semibold text-ink">按地基{CN_NUM[seedDims.length] ?? seedDims.length}维一次建好</span>
                <span className="mt-0.5 block text-small text-ink-soft">
                  {seedDims.join(' / ')}，内容空着，逐条填；建完体检才开始数
                </span>
              </span>
              <span className="shrink-0 whitespace-nowrap text-small text-brand">建{CN_NUM[seedDims.length] ?? seedDims.length}条 →</span>
            </button>
          )}

          {tab === '力量体系' ? (
            <>
              <PowerEditor projectId={projectId} readOnly={readOnly} />
              {(lists?.tiers?.length ?? 0) > 0 && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    data-testid="nf-card-tiers"
                    onClick={() => {
                      void exportCard(tierLadder('', lists!.tiers as never[])).catch(() =>
                        toast('导出失败：这台机器不让画布出图', 'error'),
                      )
                    }}
                    className="min-h-7 rounded-md border border-line px-2 py-0.5 text-small text-ink-soft hover:border-brand/45 hover:text-brand"
                  >
                    导出{pLabel}图
                  </button>
                </div>
              )}
            </>
          ) : config ? (
            <SettingWorkbench
              key={tab}
              config={config}
              readOnly={readOnly}
              initialQuick={filter}
              initialQuery={q}
              initialId={urlId}
              onStateChange={writeUrl}
              projectId={projectId}
              refs={tabRefs.refs}
              unused={tabRefs.unused}
              onOpenChapter={openChapter}
              onExportApi={setExportApi}
            />
          ) : (
            <PageSkeleton main="h-64" rows={3} />
          )}

          {tab === '势力' && (
            <Section
              title="势力关系图"
              desc="盟友实线、敌对虚线；只说了一半的关系画成淡线 —— 关系只在这里维护，不在名词表重复登记。"
            >
              <FactionGraph
                rows={lists?.facs ?? []}
                onPick={(id) => {
                  const p = new URLSearchParams()
                  p.set('tab', '势力')
                  p.set('id', String(id))
                  setParams(p, { replace: true })
                }}
              />
            </Section>
          )}
        </div>
      </div>

      {/* 「下一步」不在这页再喊一遍：体检总分里已经写了缺什么，这里只留出口 */}
      <div className="rounded-xl border border-line bg-surface px-4 py-3 text-small text-ink-soft">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">

          <Link to="/characters" className="text-brand underline decoration-line underline-offset-2">
            人物谱系 →
          </Link>
          <Link to="/outline" className="text-brand underline decoration-line underline-offset-2">
            去大纲 →
          </Link>
          <span className="ml-auto flex items-center gap-2">
            <button
              type="button"
              data-testid="nf-change-log"
              onClick={openChangeLog}
              title="全书设定最近改了什么、谁改的、动了哪几格"
              className="min-h-7 inline-flex items-center rounded-md border border-line px-2 text-small transition-[color,border-color] hover:border-ink-soft/60 hover:text-ink"
            >
              改动流水
            </button>
            <button
              type="button"
              onClick={() => setTrashOpen((v) => !v)}
              aria-expanded={trashOpen}
              className="min-h-7 inline-flex items-center rounded-md border border-line px-2 text-small transition-[color,border-color] hover:border-ink-soft/60 hover:text-ink "
            >
              回收站{trashRows?.length ? `（${trashRows.length}）` : ''}
            </button>
            {/* D-07：这是本机错误栈，属于开发诊断，不是写作功能。
                生产构建里整块不渲染；作者页脚不该出现「页面异常（3）」。 */}
            {import.meta.env.DEV && recentErrors().length > 0 && (
              <button
                type="button"
                onClick={() => setErrOpen((v) => !v)}
                aria-expanded={errOpen}
                className="min-h-7 inline-flex items-center rounded-md border border-line px-2 text-small transition-[color,border-color] hover:border-ink-soft/60 hover:text-ink "
              >
                页面异常（{recentErrors().length}）
              </button>
            )}
          </span>
        </div>

        {trashOpen && (
          <div className="mt-3 space-y-2 border-t border-line pt-3">
            <p className="text-small text-ink-soft">删掉的设定在这里留 7 天。恢复时优先沿用原来的行，引用和关系不会断。</p>
            {(trashRows?.length ?? 0) === 0 ? (
              <p className="text-small text-ink-soft/85">回收站是空的。</p>
            ) : (
              <div className="space-y-1.5">
                {trashRows!.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line px-2.5 py-1.5">
                    <span className="min-w-0 flex-1 truncate text-small text-ink">{r.label}</span>
                    <span className="text-small text-ink-soft">
                      {settingTableLabel(r.table)} · 剩 {daysLeftAt(r.deletedAt)} 天
                    </span>
                    {!readOnly && (
                      <>
                        <Btn
                          size="sm"
                          onClick={() => {
                            void restoreSetting(r.id!).then((tbl) => {
                              if (tbl) toast('已恢复', 'ok')
                            })
                          }}
                        >
                          恢复
                        </Btn>
                        <ConfirmButton
                          onConfirm={() => void removedTrash(r.id!)}
                          confirmText="彻底删除"
                          title="彻底删除后不能恢复"
                          className="inline-flex h-8 items-center rounded-md px-2 text-small text-ink-soft/85 hover:bg-danger-bg hover:text-danger-ink "
                          confirmClassName="inline-flex h-8 items-center rounded-md bg-danger-bg px-2 text-small font-medium text-danger-ink hover:bg-danger-bg-strong "
                        >
                          彻底删除
                        </ConfirmButton>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {errOpen && (
          <div className="mt-3 space-y-2 border-t border-line pt-3">
            <div className="flex items-center justify-between">
              <p className="text-small text-ink-soft">最近 5 条本机错误，只在本机，不上报。</p>
              <button
                type="button"
                onClick={() => {
                  clearErrors()
                  setErrOpen(false)
                }}
                className="min-h-7 text-small text-ink-soft underline decoration-line underline-offset-2 hover:text-ink"
              >
                清空
              </button>
            </div>
            {recentErrors().length === 0 ? (
              <p className="text-small text-ink-soft/85">没有记录。</p>
            ) : (
              <ul className="space-y-1">
                {recentErrors().map((e, i) => (
                  <li key={`${e.at}-${i}`} className="rounded-md bg-paper-deep/60 px-2 py-1 text-small text-ink">
                    <span className="text-ink-soft">
                      {new Date(e.at).toLocaleTimeString()} · {e.where}
                    </span>{' '}
                    <span className="break-all">{e.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {logOpen && (
          <Dialog
            label="全书改动流水"
            onClose={() => setLogOpen(false)}
            panelClassName="w-full max-w-2xl rounded-2xl border border-line bg-surface p-4 shadow-xl"
          >
            <h2 className="text-sm font-semibold text-ink">改动流水 · 最近 80 版</h2>
            <p className="mt-1 text-small leading-relaxed text-ink-soft">
              每条设定只留最近 20 版；这里按时间倒序把全书拼在一起。点一条回到那条设定。
            </p>
            {logRows == null ? (
              <p className="mt-3 text-small text-ink-soft">正在读…</p>
            ) : logRows.length === 0 ? (
              <p className="mt-3 text-small text-ink-soft">还没有改动记录：改一格、标一次卷，这里就会出现。</p>
            ) : (
              <ul className="mt-2 max-h-[60vh] divide-y divide-line/70 overflow-y-auto" data-testid="nf-change-log-list">
                {logRows.map((r) => {
                  const to = r.tab === '人物谱系' ? '/characters' : `/setting?tab=${encodeURIComponent(r.tab)}&id=${r.rowId}`
                  return (
                    <li key={r.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setLogOpen(false)
                          navigate(to)
                        }}
                        className="min-h-7 flex w-full items-baseline gap-2 px-0.5 py-1.5 text-left text-small leading-relaxed hover:text-ink"
                      >
                        <span className="shrink-0 tabular-nums text-ink-soft/85">
                          {new Date(r.at).toLocaleString('zh-CN', {
                            month: '2-digit',
                            day: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        <span className="shrink-0 rounded bg-paper-deep px-1 text-micro text-ink-soft">{r.tab}</span>
                        <span className="min-w-0 flex-1">
                          <span className="font-medium text-ink">{r.name}</span>
                          <span className="text-ink-soft">
                            {' · '}
                            {r.action}
                            {r.fields.length ? ` · ${r.fields.map(diffLabel).slice(0, 4).join('、')}${r.fields.length > 4 ? '…' : ''}` : ''}
                          </span>
                        </span>
                        <span className="shrink-0 text-ink-soft/85">{r.actor}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </Dialog>
        )}

      </div>
    </div>
  )
}

export function SettingPage() {
  return (
    <RequireProject>
      <SettingInner />
    </RequireProject>
  )
}
