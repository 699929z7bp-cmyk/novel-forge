import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { Badge, Btn, EmptyHint, PageHeader, Section, Select } from '../components/ui'
import { db } from '../db/db'
import { projectsByRecent } from '../db/queries'
import { tableCn } from '../lib/tableNames'
import { saveDirection } from '../lib/directionSave'
import { pushProject } from '../lib/sync'
import {
  listLedger,
  planBatch,
  markResolved,
  resolveAll,
  type SyncLedgerRow,
} from '../lib/syncLedger'
import { toast } from '../lib/toast'
import type { ID } from '../db/types'

const SECTION_CN: Record<string, string> = {
  title: '书名', topicLine: '一句话题材', pitch: '卖点', goal: '目标', genreGroup: '大类',
  subGenres: '子类', tags: '标签', channel: '频道', targetWords: '目标总字数',
  chapterWords: '单章字数', dailyWords: '日更字数', outline: '大纲', setting: '设定',
  content: '正文', name: '名字', role: '定位', pov: '视角', structure: '结构', tone: '基调',
  style: '文风', mainPleasure: '爽点', mainHook: '钩子', likeWhat: '像什么',
  different: '哪里不一样', oneLine: '一句话定位', discipline: '写作纪律', note: '备注',
}
const cnSection = (k: string) => SECTION_CN[k] ?? k
const fmtTime = (t: number) =>
  new Date(t).toLocaleString('zh-CN', {
    hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  })
const fmtValue = (v: unknown): string => {
  if (Array.isArray(v)) return v.filter((x) => String(x ?? '').trim()).join(' / ') || '空'
  if (v && typeof v === 'object') return JSON.stringify(v)
  const s = String(v ?? '').trim()
  if (!s) return '空'
  return s.length > 40 ? `${s.slice(0, 40)}…` : s
}

/** 冲突点进原稿：章节按 gid 找本地章号，方向直接去方向页，其余回正文 */
function useJump() {
  const navigate = useNavigate()
  return async (tbl: string, gid: string) => {
    if (tbl === 'chapters') {
      const ch = await db.chapters.where('gid').equals(gid).first()
      if (ch?.index != null) {
        navigate(`/manuscript?index=${ch.index}`)
        return
      }
      toast('这一章已不在本机，先在云端把它拉回来', 'info')
      return
    }
    if (tbl === 'direction') {
      navigate('/direction')
      return
    }
    navigate('/manuscript')
  }
}

/**
 * 同步账本：按时间回看每次 push/pull 的条数、冲突、留档，冲突可以点进原稿，
 * 未处置的冲突一次批量「全部保留本机 / 全部采用云端」，不用再逐条点。
 */
export function SyncLedgerPage() {
  const projects = useLiveQuery(() => projectsByRecent(), [])
  const [projectFilter, setProjectFilter] = useState<number | ''>('')
  const [rows, setRows] = useState<SyncLedgerRow[]>([])
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState(false)
  const jump = useJump()

  const reload = () => void listLedger(projectFilter === '' ? undefined : projectFilter).then(setRows)
  useEffect(reload, [projectFilter])

  const bookName = (id: ID) => (projects ?? []).find((p) => p.id === id)?.title ?? '（已删除的书）'
  const openRows = useMemo(() => rows.filter((r) => !r.resolved && r.merges.length > 0), [rows])
  const openConflicts = openRows.reduce((n, r) => n + r.merges.length, 0)

  const toggle = (id: number | undefined) => {
    if (id == null) return
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const keepAll = async () => {
    if (!openRows.length || busy) return
    setBusy(true)
    try {
      const decision = planBatch(openRows, 'keep')
      let pushed = 0
      // 逐条把本机没赢的字段写回去（saveDirection 只改真正变化的字段并打时间戳）
      for (const k of decision.keepLocal) {
        try {
          await saveDirection(k.projectId, k.patch)
          const r = await pushProject(k.projectId)
          pushed += r.pushed
        } catch (e) {
          toast(`《${bookName(k.projectId)}》保留本机没成功：${e instanceof Error ? e.message : '未知错误'}`, 'error')
        }
      }
      const ids = openRows.map((r) => r.id!).filter((x) => x != null)
      await markResolved(ids)
      reload()
      toast(
        `已处置 ${openConflicts} 处冲突：保留本机 ${decision.keepLocal.length} 处并重新推了 ${pushed} 条，其余 ${decision.adoptCloud} 处采用云端`,
        'ok',
      )
    } finally {
      setBusy(false)
    }
  }

  const adoptAll = async () => {
    if (!openRows.length || busy) return
    setBusy(true)
    try {
      const n = await resolveAll(projectFilter === '' ? undefined : projectFilter)
      reload()
      toast(`已把 ${n} 处冲突标记为采用云端`, 'ok')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="⇅"
        title="同步账本"
        desc="每次和云端对齐，推了多少、拉了多少、哪几处按云端算了、哪几章留了底，都在这里按时间记着。"
        actions={openConflicts > 0 ? <Badge tone="warn">{openConflicts} 处冲突待处置</Badge> : <Badge tone="brand">无待处置冲突</Badge>}
      />

      <Section
        title="待处置冲突"
        desc="本机改过的字段被云端更晚的版本顶掉时会记在这里。保留本机会把那几段写回去并重新推送；采用云端保留现在云端的值。"
        actions={
          <div className="flex flex-wrap gap-2">
            <Btn variant="outline" onClick={() => void adoptAll()} disabled={!openConflicts || busy}>
              全部采用云端
            </Btn>
            <Btn variant="primary" onClick={() => void keepAll()} disabled={!openConflicts || busy}>
              {busy ? '处理中…' : '全部保留本机'}
            </Btn>
          </div>
        }
      >
        {openRows.length === 0 ? (
          <EmptyHint>没有待处置的冲突。之前被云端顶掉的改动，都已经在同步结果里处理过了。</EmptyHint>
        ) : (
          <div className="space-y-2">
            {openRows.map((r) => (
              <div key={r.id} className="rounded-lg border border-warn-line-strong bg-warn-bg px-3 py-2 text-small">
                <div className="font-medium text-ink">
                  《{bookName(r.projectId)}》· {fmtTime(r.at)} · {r.merges.length} 处
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {r.merges.map((m, i) => (
                    <button
                      key={`${m.gid}:${i}`}
                      type="button"
                      onClick={() => void jump(m.tbl, m.gid)}
                      className="rounded border border-line bg-paper/70 px-2 py-1 text-small text-ink-soft transition-colors hover:border-brand hover:text-ink"
                      title="点开看这一处对应的原稿"
                    >
                      {tableCn(m.tbl)} · {m.sections.map(cnSection).join('、')} → 点开
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section
        title="全部流水"
        desc="按时间倒序；点一行展开看明细。空转的自动同步不入账，这里都是真正发生过动作的轮次。"
        actions={
          <Select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value === '' ? '' : Number(e.target.value))}>
            <option value="">全部书</option>
            {(projects ?? []).map((p) => (
              <option key={p.id} value={p.id}>{p.title}</option>
            ))}
          </Select>
        }
      >
        {rows.length === 0 ? (
          <EmptyHint>还没有账目。推拉过一次书之后，这里就会有记录。</EmptyHint>
        ) : (
          <div className="space-y-1.5">
            {rows.map((r) => (
              <div key={r.id} className="rounded-lg border border-line bg-paper/50">
                <button
                  type="button"
                  onClick={() => toggle(r.id)}
                  className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-left text-small"
                  aria-expanded={r.id != null && expanded.has(r.id)}
                >
                  <span className="w-32 shrink-0 tabular-nums text-ink-soft/85">{fmtTime(r.at)}</span>
                  <span className="min-w-0 flex-1 truncate text-ink">《{bookName(r.projectId)}》</span>
                  <Badge tone={r.kind === 'push' ? 'brand' : 'muted'}>{r.kind === 'push' ? '上传' : '下载'}</Badge>
                  <span className="tabular-nums text-ink-soft/85">
                    {r.kind === 'push' ? `推 ${r.pushed}` : `拉 ${r.pulled}`}
                    {r.blocked > 0 ? ` · 作废 ${r.blocked}` : ''}
                    {r.removed > 0 ? ` · 删 ${r.removed}` : ''}
                    {r.archived > 0 ? ` · 留档 ${r.archived}` : ''}
                    {r.merges.length > 0 ? ` · 冲突 ${r.merges.length}` : ''}
                    {r.truncated ? ' · 未拉完' : ''}
                  </span>
                  {r.merges.length > 0 && (r.resolved ? <Badge tone="muted">已处置</Badge> : <Badge tone="warn">待处置</Badge>)}
                </button>
                {r.id != null && expanded.has(r.id) && (
                  <div className="border-t border-line px-3 py-2 text-small leading-relaxed text-ink-soft">
                    {r.merges.length === 0 ? (
                      <span>这一轮没有冲突。{r.archived > 0 ? `有 ${r.archived} 章正文在覆盖前留了底，可在正文页的历史版本里找回来。` : ''}</span>
                    ) : (
                      <div className="space-y-1.5">
                        {r.merges.map((m, i) => (
                          <div key={`${m.gid}:${i}`} className="rounded border border-line/70 bg-paper/60 px-2 py-1.5">
                            <button
                              type="button"
                              onClick={() => void jump(m.tbl, m.gid)}
                              className="font-medium text-brand hover:underline"
                            >
                              {tableCn(m.tbl)}（{m.gid.slice(0, 8)}）· {m.sections.map(cnSection).join('、')} → 点进原稿
                            </button>
                            {m.local && (
                              <div className="mt-1">
                                {m.sections.map((k) => (
                                  <div key={k}>
                                    「{cnSection(k)}」本机没采用：{fmtValue(m.local?.[k])}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                        {r.archived > 0 && <div>另有 {r.archived} 章正文覆盖前留了底。</div>}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  )
}
