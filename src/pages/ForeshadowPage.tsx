import { Fragment, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import { chaptersOf } from '../db/queries'
import type { ForeshadowRow, ID, VolumeRow } from '../db/types'
import { chapterVolume, volumeLabel } from '../lib/volumes'
import { RequireProject } from '../components/RequireProject'
import { RowMaterial } from '../components/RowMaterial'
import { insertIntoField } from '../lib/fieldInsert'
import { trackField } from '../lib/fieldTarget'
import { Btn, Checkbox, EmptyHint, Input, PageHeader, Section, Textarea } from '../components/ui'
import { NextStepBar } from '../components/NextStepBar'
import { useApp } from '../store/app'
import type { Filter } from '../lib/foreshadow'
import {
  crowdedByChapter,
  foreshadowCounts,
  foreshadowState,
  nearestPlanChapter,
  overdueBy,
  rankOf,
  writtenProgress,
} from '../lib/foreshadow'
import { clampVolume } from '../lib/volume'
import { can, ROLE_HINT } from '../lib/permission'
import { useRole } from '../lib/useRole'
import { noteError } from '../lib/errorLog'
import { toast } from '../lib/toast'
import { restoreSetting, trashSetting } from '../lib/trash'
import {
  clearSaveState,
  markSaveError,
  markSaved,
  markSaving,
  saveLabel,
  useSaveStatus,
} from '../lib/saveStatus'
import { exportForeshadowsCsv } from '../lib/export/foreshadow'

const TABS: { key: Filter; label: string }[] = [
  { key: 'open', label: '未回收' },
  { key: 'late', label: '已逾期' },
  { key: 'resolved', label: '已回收' },
  { key: 'all', label: '全部' },
]

const DOT = {
  resolved: 'bg-brand',
  late: 'bg-danger-dot',
  open: 'bg-warn-dot',
} as const

/**
 * 一条伏笔。折叠时只有一行：状态点 + 内容 + 埋在哪 / 收在哪。
 * 点开才展开编辑 —— 伏笔簿最常见的操作是「扫一眼还剩几条没收」，
 * 每条都摊成一大张卡的话，二十条就要翻好几屏。
 *
 * 保存链路与设定/关系表同构：350ms 防抖、失败回队、卸载 flush、只读双保险。
 */
function ForeshadowItem({
  f,
  progress,
  nextFree,
  expanded,
  onToggle,
  onDeleted,
  onRestored,
  volumes,
  readOnly,
  bookEnd,
}: {
  f: ForeshadowRow
  /** 当前写到的章号（只认有正文的章） */
  progress: number
  /** 下一章的章号：没定回收章时，一键排到这里 */
  nextFree: number
  expanded: boolean
  onToggle: () => void
  onDeleted: (trashId: ID) => void
  onRestored: () => void
  volumes: VolumeRow[]
  readOnly: boolean
  bookEnd: number
}) {
  const [draft, setDraft] = useState<ForeshadowRow>(f)
  const [confirming, setConfirming] = useState(false)
  const pending = useRef<Record<string, unknown>>({})
  const timer = useRef<number | undefined>(undefined)
  const dirty = useRef(false)
  const flushRef = useRef<() => Promise<void>>(async () => {})
  const warned = useRef(false)
  const save = useSaveStatus((s) => s.map[`foreshadows:${f.id ?? 'new'}`])
  const label = saveLabel(save)
  // 取素材：点过哪一格就插哪一格，判定规则同设定页 / 人物卡（src/lib/fieldTarget.ts）
  const projectId = useApp((s) => s.currentProjectId) ?? 0
  const lastField = useRef<{ key: string; el: HTMLElement } | null>(null)
  const [lastFieldKey, setLastFieldKey] = useState('')

  // 库里的值变了（别处改的、刚新增的）就跟着刷新，但自己正在打字时不打断
  useEffect(() => {
    if (!dirty.current) setDraft(f)
  }, [f])

  const commit = async () => {
    window.clearTimeout(timer.current)
    const changes = { ...pending.current }
    if (f.id == null || Object.keys(changes).length === 0) return
    if (readOnly) {
      pending.current = {}
      return
    }
    pending.current = {}
    try {
      // 必须挂在 table 实例上调用：把 update 摘出来单跑，Dexie 里的 this.core 会丢，写入直接抛错
      await db.foreshadows.update(f.id, { ...changes, updatedAt: Date.now() } as Partial<ForeshadowRow>)
      dirty.current = false
      warned.current = false
      markSaved('foreshadows', f.id)
      // 保存期间又输入了，就别把 dirty 清掉，否则 liveQuery 会把新输入覆盖回去
      if (Object.keys(pending.current).length === 0) dirty.current = false
    } catch (err) {
      // 没写进去就把改动放回队列，下一次输入 / 点重试还会再写
      pending.current = { ...changes, ...pending.current }
      markSaveError('foreshadows', f.id)
      noteError(err, 'foreshadow-save')
      if (!warned.current) {
        warned.current = true
        toast('这条伏笔没存进本机，改动还在', 'error', {
          label: '重试',
          run: () => {
            warned.current = false
            void flushRef.current()
          },
        })
      }
    }
  }
  flushRef.current = commit

  useEffect(() => {
    const flushNow = () => void flushRef.current()
    const onHidden = () => {
      if (document.visibilityState === 'hidden') flushNow()
    }
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', flushNow)
    window.addEventListener('beforeunload', flushNow)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', flushNow)
      window.removeEventListener('beforeunload', flushNow)
      window.clearTimeout(timer.current)
      // 切页 / 卸载也要把没到 350ms 的那批写掉
      flushNow()
      window.setTimeout(() => clearSaveState('foreshadows', f.id), 1000)
    }
  }, [])

  const patch = (key: string, val: unknown) => {
    if (readOnly) return
    setDraft((d) => ({ ...d, [key]: val }) as ForeshadowRow)
    pending.current = { ...pending.current, [key]: val }
    dirty.current = true
    markSaving('foreshadows', f.id)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void flushRef.current(), 350)
  }

  const navigate = useNavigate()
  const state = foreshadowState(draft, progress)
  const over = overdueBy(draft, progress)
  const vol = chapterVolume(volumes, draft.plantChapter ?? 0)

  return (
    <div className={`rounded-xl border bg-surface transition-[border-color,box-shadow] ${expanded ? 'border-line shadow-sm' : 'border-line/70'}`}
      onFocusCapture={(e) => {
        const t = trackField(e.target, (k) => (k === 'content' || k === 'note' ? 'text' : 'unknown'))
        if (t.act === 'keep') return
        if (t.act === 'clear') {
          lastField.current = null
          setLastFieldKey('')
          return
        }
        lastField.current = { key: t.key, el: t.el }
        setLastFieldKey(t.key)
      }}
    >
      {/*
        每行只占一个 Tab 停靠点：Tab 停在标题上，按 → 进「第N章埋 / 第N章收」，再按 ← 回来。
        否则 14 行 × 2 个章号 = 28 个停靠点，用键盘的人要按穿一整页才能到下一页签（F 批定的取舍）。
      */}
      <div
        className="flex w-full items-stretch"
        data-testid={`nf-fs-row-${f.id}`}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
          const row = e.currentTarget
          const btns = Array.from(row.querySelectorAll('button')).filter((b) => !b.disabled)
          const i = btns.indexOf(document.activeElement as HTMLButtonElement)
          if (i < 0) return
          const next = e.key === 'ArrowRight' ? Math.min(btns.length - 1, i + 1) : Math.max(0, i - 1)
          if (next === i) return
          e.preventDefault()
          btns[next].focus()
        }}
      >
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="min-h-7 flex min-w-0 flex-1 items-start gap-2.5 px-4 py-2.5 text-left transition-colors hover:bg-paper/60"
        >
          <span className={`mt-[6px] h-2 w-2 shrink-0 rounded-full ${DOT[state]}`} />
          <span className="min-w-0 flex-1">
            <span
              className={`block text-h3 leading-relaxed ${
                draft.resolved ? 'text-ink-soft line-through decoration-ink-soft/60' : 'text-ink'
              } ${expanded ? '' : 'line-clamp-2'}`}
            >
              {draft.content || <span className="text-ink-soft/85">还没写这条伏笔是什么</span>}
            </span>
            {!expanded && draft.note ? (
              <span className="mt-0.5 block truncate text-small leading-relaxed text-ink-soft/85">
                回收思路：{draft.note}
              </span>
            ) : null}
          </span>
        </button>
        {/*
          埋 → 收 一行说完；两个章号都是按钮，直接跳到那一章（X3）。
          放在行按钮外面：按钮不能嵌套，而且点章号该去正文，不该只是展开这一行。
        */}
        <div
          className={`flex shrink-0 items-center gap-0.5 py-2.5 pl-3 pr-4 text-small leading-[1.6] tabular-nums ${
            state === 'late' ? 'text-danger-ink' : 'text-ink-soft/85'
          }`}
          title={vol ? `${volumeLabel(vol)}${draft.plantChapter != null ? ` · 埋在第${draft.plantChapter}章` : ''}` : undefined}
        >
          {draft.plantChapter != null ? (
            <button
              type="button"
              onClick={() => navigate(`/manuscript?index=${draft.plantChapter}`)}
              tabIndex={-1}
              className="min-h-7 rounded px-0.5 hover:text-brand hover:underline"
            >
              第{draft.plantChapter}章埋
            </button>
          ) : (
            <span>未标埋点</span>
          )}
          <span className="px-0.5 text-ink-soft/45">→</span>
          {draft.planChapter != null ? (
            <button
              type="button"
              onClick={() => navigate(`/manuscript?index=${draft.planChapter}`)}
              tabIndex={-1}
              className="min-h-7 rounded px-0.5 hover:text-brand hover:underline"
            >
              第{draft.planChapter}章收
            </button>
          ) : (
            <span>未定回收</span>
          )}
          {draft.planChapter != null && bookEnd > 0 && draft.planChapter > bookEnd && (
            <span
              className="ml-1 text-warn-ink-soft"
              title={`第 ${draft.planChapter} 章还没建（本书现在 ${bookEnd} 章）`}
            >
              超出
            </span>
          )}
          {over > 0 ? <span className="ml-1 text-danger-ink">超{over}</span> : null}
          {draft.resolved && draft.resolvedChapter != null && (
            <span className="ml-1 text-brand/100">实收第{draft.resolvedChapter}章</span>
          )}
        </div>
      </div>

      {expanded && (
        <div className="grid gap-3 border-t border-line px-4 py-3 grid-cols-2">
          <label className="col-span-2" data-field="content">
            <span className="mb-1 flex items-baseline justify-between gap-2 text-small font-medium text-ink-soft">
              <span>这条伏笔是什么</span>
              <span className="font-normal tabular-nums text-ink-soft/85">{label.text}</span>
            </span>
            <Textarea
              grow
              rows={1}
              value={draft.content}
              placeholder="陈默的第一张报修单上多了 721 户，字是他自己的"
              disabled={readOnly}
              onChange={(e) => patch('content', e.target.value)}
            />
          </label>
          <label>
            <span className="mb-1 block text-small font-medium text-ink-soft">埋在第几章</span>
            <Input
              type="number"
              min={1}
              value={draft.plantChapter == null ? '' : String(draft.plantChapter)}
              placeholder="没记就留空"
              disabled={readOnly}
              onChange={(e) => patch('plantChapter', clampVolume(e.target.value))}
            />
          </label>
          <label>
            <span className="mb-1 flex items-baseline justify-between gap-2 text-small font-medium text-ink-soft">
              <span>计划在第几章回收</span>
              {draft.planChapter == null && !readOnly && (
                <button
                  type="button"
                  onClick={() => patch('planChapter', nextFree)}
                  className="min-h-7 rounded px-1 py-0.5 text-small font-normal text-brand/100 transition-colors hover:bg-brand/8 hover:text-brand"
                  title={`排到第 ${nextFree} 章，马上开始算逾期`}
                >
                  排到第 {nextFree} 章
                </button>
              )}
            </span>
            <Input
              type="number"
              min={1}
              value={draft.planChapter == null ? '' : String(draft.planChapter)}
              placeholder="填了才会算逾期"
              disabled={readOnly}
              onChange={(e) => patch('planChapter', clampVolume(e.target.value))}
            />
          </label>
          <label className="col-span-2" data-field="note">
            <span className="mb-1 block text-small font-medium text-ink-soft">
              回收思路
              <span className="ml-1.5 font-normal text-ink-soft/85">想到就记，不用等到写那一章</span>
            </span>
            <Textarea
              grow
              rows={1}
              value={draft.note ?? ''}
              placeholder="第 18 章让老周的信里带出来，陈默一直没敢拆"
              disabled={readOnly}
              onChange={(e) => patch('note', e.target.value)}
            />
          </label>
          <label className="col-span-2">
            <span className="mb-1 block text-small font-medium text-ink-soft">
              实际在第几章回收
              <span className="ml-1.5 font-normal text-ink-soft/85">勾了「已回收」才有用；留空按当前进度算</span>
            </span>
            <Input
              type="number"
              min={1}
              value={draft.resolvedChapter == null ? '' : String(draft.resolvedChapter)}
              placeholder="例如 38"
              disabled={readOnly}
              onChange={(e) => patch('resolvedChapter', clampVolume(e.target.value))}
            />
          </label>
          <div className="flex items-center justify-between gap-2 col-span-2">
            <label className="flex items-center gap-2 text-small text-ink">
              <Checkbox
                size="sm"
                checked={draft.resolved}
                disabled={readOnly}
                onChange={(e) => {
                  const on = e.target.checked
                  // 勾回收时记下当时的写作进度，事后能复盘「计划第几章、实际第几章」
                  patch('resolved', on)
                  if (on && draft.resolvedChapter == null && progress > 0) patch('resolvedChapter', progress)
                }}
              />
              已经回收了
            </label>
            {readOnly ? (
              <span className="text-small text-ink-soft/85">只读身份不能删除</span>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  // 不弹原生 confirm：它会冻住整个渲染进程
                  if (!confirming) {
                    setConfirming(true)
                    return
                  }
                  const ok = await trashSetting('foreshadows', f)
                  if (ok != null) {
                    toast('这条伏笔进了回收站（7 天）', 'ok', {
                      label: '撤销',
                      run: () => {
                        onRestored()
                        void restoreSetting(ok).then((t) => t && toast('已恢复', 'ok'))
                      },
                    })
                    onDeleted(ok)
                  } else {
                    toast('没删掉，再试一次', 'error')
                  }
                }}
                onBlur={() => setConfirming(false)}
                className={`inline-flex h-6 items-center rounded-md px-1.5 text-small transition-colors ${
                  confirming ? 'bg-danger-bg text-danger-ink' : 'text-ink-soft/85 hover:bg-danger-bg hover:text-danger-ink'
                }`}
                title="移入回收站（7 天可恢复）"
              >
                {confirming ? '再点一次删除' : '删除'}
              </button>
            )}
          </div>
          <div className="col-span-2">
            <RowMaterial
              projectId={projectId}
              readOnly={readOnly}
              testid="fsmat"
              target={
                lastFieldKey
                  ? {
                      key: lastFieldKey,
                      label: lastFieldKey === 'content' ? '这条伏笔是什么' : '回收思路',
                      insert: (block: string) =>
                        lastField.current ? insertIntoField(lastField.current.el, block) : false,
                    }
                  : undefined
              }
            />
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * 埋收时间轴：横轴是章号，上一排埋点、下一排回收。
 * 一眼要看的不是总数，而是「哪一段埋了一堆、哪一章要收四五条」。
 * 一次看 40 章一页，200 章的书能往前翻，而不是把早期埋点全丢掉。
 *
 * 三条硬口径（批次 C）：
 *   1. 轴长只到「书末 / 写到的章 / 最大埋点章」，不再被越界的回收章拉长；
 *   2. 越界的回收章照样画柱，但那一段整列压暗，并在下面点名几条；
 *   3. 刻度只在每 5 章和末章出现，末章与 5 的倍数挤在一起时让位给末章。
 */
function ForeshadowTimeline({
  rows,
  progress,
  bookEnd,
  page,
  onPage,
  onJump,
}: {
  rows: ForeshadowRow[]
  progress: number
  /** 本书现有章数：轴到书末为止，排到不存在的章要单独提示 */
  bookEnd: number
  page: number
  onPage: (page: number) => void
  /** 第37项：点柱形跳到对应章 */
  onJump?: (chapter: number) => void
}) {
  const lastPlant = rows.reduce((m, f) => Math.max(m, f.plantChapter ?? 0), 0)
  const end = Math.max(bookEnd, progress, lastPlant, 1)
  const span = 40
  const pages = Math.max(1, Math.ceil(end / span))
  const p = Math.min(page, pages - 1)
  const from = p * span + 1
  const to = Math.min(end, from + span - 1)
  const cols = Array.from({ length: span }, (_, i) => from + i)

  const plant = new Map<number, number>()
  const plan = new Map<number, number>()
  rows.forEach((f) => {
    if (f.plantChapter != null) plant.set(f.plantChapter, (plant.get(f.plantChapter) ?? 0) + 1)
    if (f.planChapter != null && !f.resolved) plan.set(f.planChapter, (plan.get(f.planChapter) ?? 0) + 1)
  })
  const maxBar = Math.max(1, ...plant.values(), ...plan.values())
  const h = (n: number) => (n > 0 ? Math.max(4, Math.round((n / maxBar) * 26)) : 0)
  // 越界回收章：书里还没有的那几章
  const beyond = rows.filter((f) => !f.resolved && f.planChapter != null && bookEnd > 0 && f.planChapter > bookEnd).length

  /** 刻度：每 5 章 + 本章页首末；末章与 5 的倍数挨得太近时让位给末章 */
  const showTick = (ch: number) => {
    if (ch > end) return false
    if (ch === from || ch === end) return true
    if (ch % 5 !== 0) return false
    return Math.abs(ch - end) >= 3
  }
  const offPage = progress > 0 && (progress < from || progress > to)

  return (
    <div className="space-y-1.5" data-testid="nf-fs-timeline">
      <div className="flex items-center justify-between gap-2 text-small text-ink-soft/85">
        <span className="tabular-nums">
          第 {from}–{to} 章{pages > 1 && bookEnd > 0 ? ` · 本书 ${bookEnd} 章` : ''}
        </span>
        {pages > 1 && (
          <span className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => onPage(Math.max(0, p - 1))}
              disabled={p === 0}
              className="min-h-7 rounded border border-line px-1.5 py-0.5 hover:bg-surface disabled:opacity-40"
            >
              ← 上一页
            </button>
            <button
              type="button"
              onClick={() => onPage(Math.min(pages - 1, p + 1))}
              disabled={p >= pages - 1}
              className="min-h-7 rounded border border-line px-1.5 py-0.5 hover:bg-surface disabled:opacity-40"
            >
              下一页 →
            </button>
          </span>
        )}
      </div>
      <div className="flex items-stretch gap-[2px]">
        {cols.map((ch) => {
          const pv = plant.get(ch) ?? 0
          const rv = plan.get(ch) ?? 0
          const overdue = rv > 0 && ch <= progress
          const notYet = bookEnd > 0 && ch > bookEnd
          const jumpable = !!onJump && (pv > 0 || rv > 0)
          return (
            <div
              key={ch}
              role={jumpable ? 'button' : undefined}
              tabIndex={jumpable ? 0 : undefined}
              onClick={() => { if (jumpable && onJump) onJump(ch) }}
              onKeyDown={(e) => {
                if (jumpable && onJump && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault()
                  onJump(ch)
                }
              }}
              className={`relative flex min-w-0 flex-1 flex-col items-center ${notYet ? 'opacity-40' : ''} ${
                jumpable ? 'cursor-pointer rounded-sm hover:bg-brand/8 focus-visible:outline-2 focus-visible:outline-brand/45' : ''
              }`}
              title={`第 ${ch} 章${notYet ? '（还没建）' : ''} · 埋 ${pv} 条 · 收 ${rv} 条${overdue ? '（已过章）' : ''}${jumpable ? ' · 点开跳到这一章' : ''}`}
            >
              {/* 第37项：当前章标记线；线要压在柱子中轴上 */}
              {ch === progress && (
                <span className="pointer-events-none absolute inset-y-0 left-1/2 z-10 w-[2px] -translate-x-1/2 bg-brand/100" aria-hidden />
              )}
              <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-line/35" aria-hidden />
              <div className="relative flex h-[40px] w-full flex-col items-center justify-end">
                {pv >= 2 && (
                  <span className="mb-0.5 text-micro leading-none tabular-nums text-brand/100">{pv}</span>
                )}
                <div className="w-[6px] rounded-t-sm bg-brand/45" style={{ height: `${h(pv)}px` }} />
              </div>
              <div className="relative h-[2px] w-full bg-line/70" />
              <div className="relative flex h-[40px] w-full flex-col items-center justify-start">
                <div
                  className={`w-[6px] rounded-b-sm ${overdue ? 'bg-danger-dot/90' : 'bg-warn-dot/80'}`}
                  style={{ height: `${h(rv)}px` }}
                />
                {rv >= 2 && (
                  <span
                    className={`mt-0.5 text-micro leading-none tabular-nums ${
                      overdue ? 'text-danger-dot/85' : 'text-warn-ink-soft/85'
                    }`}
                  >
                    {rv}
                  </span>
                )}
              </div>
              <span
                className={`relative mt-0.5 text-small tabular-nums ${
                  showTick(ch) ? 'text-ink-soft/85' : 'text-transparent'
                }`}
              >
                {ch}
              </span>
            </div>
          )
        })}
      </div>
      <div className="flex items-center gap-x-3 text-small text-ink-soft/85">
        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-brand/45" />埋点</span>
        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-warn-dot/75" />还没到章</span>
        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-danger-dot/85" />过了章没收</span>
        <span className="inline-flex items-center gap-1"><i className="h-3 w-[2px] bg-brand/100" />当前章 {progress}</span>
        {onJump && <span className="text-ink-soft/85">点柱形跳到那一章</span>}
      </div>
      {offPage && (
        <p className="text-small text-warn-ink-soft">
          当前章 {progress} 在第 {Math.ceil(progress / span)} 页，翻回去才看得到那条绿线。
        </p>
      )}
      {beyond > 0 && (
        <p className="text-small text-warn-ink-soft">
          {beyond} 条伏笔的回收章排到了第 {bookEnd} 章之后——压暗的列还没建，先补章或改回收章。
        </p>
      )}
    </div>
  )
}

function ForeshadowInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const navigate = useNavigate()
  const role = useRole()
  const canEdit = can(role, 'plan')
  const readOnly = !canEdit

  const [filter, setFilter] = useState<Filter>('open')
  const [expanded, setExpanded] = useState<ID | null>(null)
  /** Ctrl+K 跳过来时带 ?q=：落地就是筛好的结果，不用再输一遍关键词 */
  const [jumpParams] = useSearchParams()
  const [q, setQ] = useState(() => jumpParams.get('q') ?? '')
  const [timelinePage, setTimelinePage] = useState(0)
  /** 第38项：按人物（tag）/ 卷 / 章节区间筛选 */
  const [tagFilter, setTagFilter] = useState('')
  const [volumeFilter, setVolumeFilter] = useState('')
  const [chapterFrom, setChapterFrom] = useState('')
  const [chapterTo, setChapterTo] = useState('')
  /** 章区间按哪一列算：默认「回收章」——这一页的动机就是「哪章该收」 */
  const [chapterMode, setChapterMode] = useState<'plan' | 'plant'>('plan')
  const lastTrash = useRef<ID | null>(null)

  const data = useLiveQuery(async () => {
    const [rows, chapters, volumes, characters, project] = await Promise.all([
      db.foreshadows.where('projectId').equals(projectId).toArray(),
      chaptersOf(projectId),
      db.volumes.where('projectId').equals(projectId).toArray(),
      db.characters.where('projectId').equals(projectId).toArray(),
      db.projects.get(projectId),
    ])
    return { rows, chapters, volumes, characters, project }
  }, [projectId])

  /** Ctrl/Cmd+Z 撤销最近一次删除，与 toast 的撤销是同一条路 */
  useEffect(() => {
    if (readOnly) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || e.shiftKey) return
      const el = e.target as HTMLElement | null
      const tag = el?.tagName.toLowerCase()
      if (tag === 'input' || tag === 'textarea' || el?.isContentEditable) return
      const id = lastTrash.current
      if (id == null) return
      e.preventDefault()
      lastTrash.current = null
      void restoreSetting(id).then((t) => t && toast('已恢复', 'ok'))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [readOnly])

  if (!data) return <div className="h-40 animate-pulse rounded-xl bg-paper-deep" />

  // 与总览同一口径：只有写了正文的章才算「写到了」，细纲超前不算
  const progress = writtenProgress(data.chapters)
  // 本书现在有多少章：时间轴到书末为止，越界的回收章单独提示
  const bookEnd = data.chapters.length
  const rows = data.rows
  const counts = foreshadowCounts(rows, progress)

  const kw = q.trim().toLowerCase()
  /**
   * 章号取哪一列。原来的写法是 `plant ?? plan ?? resolved` 猜一个——一条「3 章埋、30 章收」的伏笔
   * 筛卷二（21–40）会落空，自相矛盾；现在由用户明说按哪一列。
   */
  const chapterOf = (f: ForeshadowRow) => (chapterMode === 'plant' ? f.plantChapter : f.planChapter)

  // 状态页签 → 搜索 → 人物 → 卷：先过这几层；章区间单独过，好把「没标章号」的数目点出来
  const base = rows
    // 三个状态页签互斥：点「未回收」就只看到还没到章的，逾期单独一栏，别让计数和内容对不上
    .filter((f) => (filter === 'all' ? true : foreshadowState(f, progress) === filter))
    .filter((f) => {
      if (!kw) return true
      // 搜内容 / 思路 / 埋点章 / 回收章：按章号找伏笔是最常见的检索方式
      const hay = `${f.content} ${f.note ?? ''} ${f.plantChapter ?? ''} ${f.planChapter ?? ''} ${f.resolvedChapter ?? ''}`
      return hay.toLowerCase().includes(kw)
    })
    // 第38项：人物筛选
    .filter((f) => {
      if (!tagFilter) return true
      // 伏笔没有人物字段：按「内容里提到这个人」筛，人物卡上的别名一起认
      const person = (data.characters ?? []).find((c) => c.name === tagFilter)
      const names = [tagFilter, ...(person?.aliases ?? [])].filter((n) => n && n.trim())
      const hay = `${f.content} ${f.note ?? ''}`
      return names.some((n) => hay.includes(n))
    })
    // 第38项：卷筛选（按 id 比，卷改名不会把结果筛空）
    .filter((f) => {
      if (!volumeFilter) return true
      const ch = chapterOf(f)
      if (ch == null) return false
      const vol = chapterVolume(data.volumes, ch)
      return vol != null && String(vol.id ?? vol.index) === volumeFilter
    })

  const fromNum = chapterFrom ? Number(chapterFrom) : null
  const toNum = chapterTo ? Number(chapterTo) : null
  const rangeOn = fromNum != null || toNum != null
  // 起止填反了：按小的到大的算并明说，不给一张空列表
  const flipped = fromNum != null && toNum != null && fromNum > toNum
  const lo = fromNum == null ? null : flipped ? Math.min(fromNum, toNum as number) : fromNum
  const hi = toNum == null ? null : flipped ? Math.max(fromNum as number, toNum) : toNum
  // 填了区间后，没标章号的条目会被排除——不能静默消失，要把条数报出来
  const noChapter = rangeOn ? base.filter((f) => chapterOf(f) == null).length : 0

  const shown = base
    .filter((f) => {
      if (!rangeOn) return true
      const ch = chapterOf(f)
      if (ch == null) return false
      if (lo != null && ch < lo) return false
      if (hi != null && ch > hi) return false
      return true
    })
    .sort((a, b) => {
      const r = rankOf(a, progress) - rankOf(b, progress)
      if (r !== 0) return r
      const pa = a.planChapter ?? 99999
      const pb = b.planChapter ?? 99999
      if (pa !== pb) return pa - pb
      return (a.plantChapter ?? 99999) - (b.plantChapter ?? 99999)
    })

  // 清空筛选要连搜索一起清：搜索也是一层筛选，用户不知道它没被清
  const hasFilter = !!(kw || tagFilter || volumeFilter || chapterFrom || chapterTo)
  const clearAll = () => {
    setQ('')
    setTagFilter('')
    setVolumeFilter('')
    setChapterFrom('')
    setChapterTo('')
  }

  const nextFree = progress + 1
  const nearest = nearestPlanChapter(rows)
  const crowded = crowdedByChapter(rows)

  /** 逾期合一组、没定回收章单独一组、其余按章分，已回收沉底 */
  const groups: { key: string; label: string; hint?: string; count: number; items: ForeshadowRow[] }[] = []
  for (const f of shown) {
    const s = foreshadowState(f, progress)
    const key =
      s === 'resolved' ? 'done' : s === 'late' ? 'late' : f.planChapter == null ? 'none' : `open|${f.planChapter}`
    const last = groups[groups.length - 1]
    if (!last || last.key !== key) {
      groups.push({
        key,
        label:
          s === 'resolved'
            ? '已回收'
            : s === 'late'
              ? '已逾期 · 该收没收'
              : f.planChapter == null
                ? '没定回收章'
                : `第 ${f.planChapter} 章收`,
        // 逾期组有 6 条时可能从第 5 章散到第 22 章，hint 在分组结束后按区间重算
        hint: f.planChapter == null ? '不排章就不会算逾期，也不会被提醒' : undefined,
        count: 0,
        items: [],
      })
    }
    const g = groups[groups.length - 1]
    g.items.push(f)
    g.count += 1
  }

  // 逾期组报区间：只报第一条会让人以为整组都欠在第 5 章
  for (const g of groups) {
    if (g.key !== 'late') continue
    const chs = g.items.map((f) => f.planChapter).filter((c): c is number => c != null)
    if (!chs.length) continue
    const lo = Math.min(...chs)
    const hi = Math.max(...chs)
    g.hint = lo === hi ? `第 ${lo} 章就该收了` : `最早第 ${lo} 章、最晚第 ${hi} 章就该收了`
  }

  const add = async () => {
    if (readOnly) return
    const t = now()
    try {
      const id = await db.foreshadows.add({
        projectId,
        plantChapter: null,
        content: '',
        planChapter: null,
        resolved: false,
        resolvedChapter: null,
        note: '',
        createdAt: t,
        updatedAt: t,
      } as ForeshadowRow)
      setExpanded(id as ID)
      // 新加的一定在「未回收」里；停在已回收 / 逾期就看不到它了
      if (filter === 'resolved' || filter === 'late') setFilter('open')
    } catch (err) {
      noteError(err, 'foreshadow-add')
      toast('没加上这条伏笔，再试一次', 'error')
    }
  }

  return (
    <div className="space-y-4" data-testid="nf-fs-page">
      <PageHeader
        step="✦"
        title="伏笔簿"
        desc="埋了就得标回收章，否则 60 万字时自己都会忘。"
        actions={
          // shrink-0：动作区不该在 960 被 desc 挤到第二行（M5 / §4.1）
          <div className="flex shrink-0 items-center gap-2">
            {counts.all > 0 && (
              <Btn
                onClick={() => {
                  try {
                    exportForeshadowsCsv(rows, data.volumes, progress, data.project?.title)
                  } catch (err) {
                    noteError(err, 'foreshadow-export')
                    toast('导出失败，再试一次', 'error')
                  }
                }}
                className="px-2.5 py-1 text-small"
              >
                导出伏笔表 CSV
              </Btn>
            )}
            <Btn variant="primary" onClick={add} disabled={readOnly}>
              + 埋一个伏笔
            </Btn>
          </div>
        }
      />

      {readOnly && (
        // 与人物页同构（X1）：第一行说这身份能干什么，第二行小字说怎么改回来
        <div
          role="status"
          data-testid="nf-fs-readonly"
          className="space-y-1 rounded-xl border border-warn-line bg-warn-bg px-4 py-2.5 text-small leading-relaxed text-warn-ink"
        >
          <p>当前身份「{role}」只能查看：能看、能导出，不能改伏笔。输入框已锁定，新增 / 删除 / 勾选回收都在写库前再拦一次。</p>
          <p className="text-micro text-warn-ink/85">
            {ROLE_HINT[role]} 要改内容，去设置里把本机身份切回「作者」。
          </p>
        </div>
      )}

      <Section
        title="埋收节奏"
        desc="上一排埋点，下一排回收；柱子挨在一起的，就是那一章要收一堆。"
        actions={
          <span className="text-small tabular-nums text-ink-soft/85" title="只按有正文的章算，与总览同口径">
            写到第 <b className="font-semibold text-ink">{progress}</b> 章
          </span>
        }
      >
        {counts.all === 0 ? (
          <EmptyHint>还没有伏笔，先记一条。</EmptyHint>
        ) : (
          <ForeshadowTimeline
            rows={rows}
            progress={progress}
            bookEnd={bookEnd}
            page={timelinePage}
            onPage={setTimelinePage}
            onJump={(ch) => navigate(`/manuscript?index=${ch}`)}
          />
        )}
        <p className="mt-2.5 text-small leading-relaxed text-ink-soft">
          {counts.late > 0
            ? `逾期 ${counts.late} 条：从第 ${nextFree} 章起每章收 1 条，${counts.late} 章之内能收完。`
            : counts.open > 0
              ? `还有 ${counts.open} 条没收${nearest != null ? `，最近一条排在第 ${nearest} 章` : ''}${
                  counts.missingPlan > 0 ? `；其中 ${counts.missingPlan} 条还没定回收章` : ''
                }。`
              : '没有待收的伏笔，这一版埋的坑都填了。'}
          {crowded.size > 0 && (
            <span className="text-warn-ink-soft/85">
              {' '}
              第 {[...crowded.keys()].sort((a, b) => a - b).join('、')} 章各要收 3 条以上，一章塞不下就往前挪。
            </span>
          )}
        </p>
      </Section>

      {/*
        一条工具栏：上面一行是 4 个页签 + 搜索，下面一行是 人物 / 卷 / 章区间 / 命中数。
        原来页签行 + 筛选条是两块、各有边框和内边距，960 下白占 27px（D6）。
        960 是桌面最小窗口，这一行在 960 仍可能折（M7 是全页唯一保留的 wrap），1280 起只占两行。
      */}
      <div className="rounded-lg border border-line bg-paper/50 px-2.5 py-1.5" data-testid="nf-fs-toolbar">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1.5" data-testid="nf-fs-tabs">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setFilter(t.key)}
                aria-pressed={filter === t.key}
                className={`min-h-7 inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-small transition-[color,background-color,border-color] ${
                  filter === t.key
                    ? 'border-brand/45 bg-brand/8 font-medium text-brand'
                    : 'border-line text-ink-soft hover:bg-surface hover:text-ink'
                }`}
              >
                {t.key === 'late' && counts.late > 0 && (
                  <span className="h-1.5 w-1.5 rounded-full bg-danger-dot" aria-hidden />
                )}
                {t.label}
                <span
                  className={`tabular-nums ${
                    t.key === 'late' && counts.late > 0 ? 'text-danger-ink/90' : 'text-ink-soft/85'
                  }`}
                >
                  {counts[t.key]}
                </span>
              </button>
            ))}
          </div>
          {/* 同理：Input 的基准类带 w-full，定宽会被压掉，这里直接写 ctl（D7） */}
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="搜索伏笔"
            data-testid="nf-fs-search"
            placeholder="搜内容 / 思路 / 章号"
            className="ctl ml-auto h-7 w-[220px] shrink-0 px-2.5 py-0 text-small"
          />
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 border-t border-line/60 pt-1.5">
          {/* 「全部人物」= 内容里提到过这个人；伏笔没有人物外键，标签直接写清口径 */}
          <select
            aria-label="按人物筛选（内容里提到）"
            title="伏笔没有人物字段，这里按「内容里有没有提到这个名字」筛，人物卡上的别名也算"
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            className="ctl h-7 max-w-[130px] py-0 text-small"
          >
            <option value="">全部人物</option>
            {(data.characters ?? []).filter((c) => c.name?.trim()).map((c) => (
              <option key={c.id ?? c.name} value={c.name}>{c.name}</option>
            ))}
          </select>
          <select
            aria-label="按卷筛选"
            value={volumeFilter}
            onChange={(e) => setVolumeFilter(e.target.value)}
            className="ctl h-7 max-w-[110px] py-0 text-small"
          >
            <option value="">全部卷</option>
            {data.volumes.slice().sort((a, b) => a.index - b.index).map((v) => (
              <option key={v.id ?? v.index} value={String(v.id ?? v.index)}>{volumeLabel(v)}</option>
            ))}
          </select>
          <span className="flex items-center gap-1 text-ink-soft/85">
            <select
              aria-label="章号按哪一列"
              title="区间按哪一列章号算：默认回收章（哪章该收），也可以按埋点章"
              value={chapterMode}
              onChange={(e) => setChapterMode(e.target.value === 'plant' ? 'plant' : 'plan')}
              className="ctl h-7 py-0 pl-1.5 pr-5 text-small"
            >
              <option value="plan">回收章</option>
              <option value="plant">埋点章</option>
            </select>
            第
            <input
              type="number"
              min={1}
              aria-label="起始章"
              value={chapterFrom}
              onChange={(e) => setChapterFrom(e.target.value)}
              placeholder="起"
              /* Input 的基准类带 w-full，定宽会被它压掉——这里直接写 ctl，宽度说了算（D7） */
              className="ctl h-7 w-14 shrink-0 px-1 py-0 text-center text-small tabular-nums"
            />
            <span className="text-ink-soft/60">–</span>
            <input
              type="number"
              min={1}
              aria-label="结束章"
              value={chapterTo}
              onChange={(e) => setChapterTo(e.target.value)}
              placeholder="止"
              className="ctl h-7 w-14 shrink-0 px-1 py-0 text-center text-small tabular-nums"
            />
            章
          </span>
          <span className="ml-auto tabular-nums text-ink-soft/85" aria-live="polite">命中 {shown.length} 条</span>
          {hasFilter && (
            <button
              type="button"
              onClick={clearAll}
              className="min-h-7 text-brand/100 hover:text-brand"
            >
              清空筛选
            </button>
          )}
        </div>
        {(flipped || noChapter > 0) && (
          <p className="mt-1 text-small">
            {flipped && (
              <span className="text-danger-ink">
                起章比止章大，已按 {lo}–{hi} 章算。
              </span>
            )}
            {flipped && noChapter > 0 && ' '}
            {noChapter > 0 && (
              <span className="text-warn-ink-soft">
                另有 {noChapter} 条没标{chapterMode === 'plant' ? '埋点' : '回收'}章，没算进区间。
              </span>
            )}
          </p>
        )}
      </div>

      {shown.length === 0 ? (
        counts.all === 0 ? (
          /* 空库：这里是全页唯一的引导位（Section 里那句只说 8 个字），文案 + 一个真能点的按钮 */
          <EmptyHint>
            <p>还没有伏笔。第一次埋点通常是主角手里那件说不清来路的东西 —— 先记一条，回收章可以之后再定。</p>
            <Btn onClick={add} disabled={readOnly} className="mt-2 px-2.5 py-1 text-small">
              + 埋第一条
            </Btn>
          </EmptyHint>
        ) : hasFilter ? (
          /* 筛空：不说废话，只给唯一有用的动作 */
          <div className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-small leading-relaxed text-ink-soft">
            当前筛选没有结果。
            <button type="button" onClick={clearAll} className="min-h-7 ml-1 text-brand hover:underline">
              清空筛选
            </button>
          </div>
        ) : (
          <EmptyHint>
            {filter === 'open'
              ? '没有待回收的伏笔，全部收干净了。'
              : filter === 'late'
                ? '没有逾期的。计划回收章过了还没收的，会落到这里。'
                : '还没有已回收的伏笔。'}
          </EmptyHint>
        )
      ) : (
        <div className="space-y-2" data-testid="nf-fs-list">
          {groups.map((g) => {
            // 单条伏笔不画组头：组头写的「第 24 章收」，那一行右侧已经写着，等于同一句话说两遍
            const showHead = g.items.length >= 2 || g.key === 'late' || g.key === 'none'
            return (
              <Fragment key={g.key}>
                {showHead && (
                  <div className="flex items-center gap-x-2 pt-2" data-testid={`nf-fs-group-${g.key}`}>
                    <span className={`text-small font-medium ${g.key === 'late' ? 'text-danger-ink/85' : 'text-ink-soft/85'}`}>
                      {g.label}
                    </span>
                    <span className="text-small tabular-nums text-ink-soft/85">{g.count} 条</span>
                    {g.key.startsWith('open|') && g.count >= 3 && (
                      <span className="rounded bg-warn-bg-strong px-1 py-0.5 text-small text-warn-ink-soft">
                        这一章收得有点挤
                      </span>
                    )}
                    {g.hint && <span className="text-small text-ink-soft/85">{g.hint}</span>}
                    <span className="h-px flex-1 bg-line/60" />
                  </div>
                )}
                {g.items.map((f) => (
                  <ForeshadowItem
                    key={f.id}
                    f={f}
                    progress={progress}
                    nextFree={nextFree}
                    expanded={expanded === f.id}
                    onToggle={() => setExpanded(expanded === f.id ? null : f.id!)}
                    onDeleted={(trashId) => {
                      lastTrash.current = trashId
                      if (expanded === f.id) setExpanded(null)
                    }}
                    onRestored={() => {
                      lastTrash.current = null
                    }}
                    volumes={data.volumes}
                    readOnly={readOnly}
                    bookEnd={bookEnd}
                  />
                ))}
              </Fragment>
            )
          })}
        </div>
      )}

      <NextStepBar
        step="✦ 伏笔"
        to="/manuscript"
        nextLabel="⑥ 正文"
        /* 空库时三问里有两问天然成立，显示 1/3 会被读成「已经做了一件」—— 空库只说一件事 */
        items={
          counts.all === 0
            ? [{ label: '先记第一条伏笔', ok: false }]
            : [
                { label: '没有逾期的', ok: counts.late === 0 },
                { label: '每条都定了回收章', ok: counts.missingPlan === 0 },
                { label: '没有一章堆 3 条以上', ok: crowded.size === 0 },
              ]
        }
      />
    </div>
  )
}

export function ForeshadowPage() {
  return (
    <RequireProject>
      <ForeshadowInner />
    </RequireProject>
  )
}
