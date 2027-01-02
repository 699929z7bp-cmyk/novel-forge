import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import {
  Badge, Btn, EmptyHint, PageHeader, Section, Select,
  TableBox, THead, Th, Tr, Td,
} from '../components/ui'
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
  title: '书名', topicLine: '一句话题材', pitch: '卖点', goal: '目标', genreGroup: '题材池',
  subGenres: '具体题材', tags: '标签', channel: '频道', targetWords: '目标总字数',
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

type TimeRange = '' | 'today' | '7d' | '30d'

/**
 * 同步账本：按时间回看每次 push/pull 的条数、冲突、留档，冲突可以点进原稿，
 * 未处置的冲突一次批量「全部保留本机 / 全部采用云端」。
 * 流水与冲突都表格化，可按对象 / 类型 / 时间段筛，冲突可「仅看未处理」。
 */
export function SyncLedgerPage() {
  const projects = useLiveQuery(() => projectsByRecent(), [])
  const [projectFilter, setProjectFilter] = useState<number | ''>('')
  const [kindFilter, setKindFilter] = useState<'' | 'push' | 'pull'>('')
  const [timeFilter, setTimeFilter] = useState<TimeRange>('')
  const [onlyOpen, setOnlyOpen] = useState(false)
  const [rows, setRows] = useState<SyncLedgerRow[]>([])
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState(false)
  const jump = useJump()

  const reload = () => void listLedger(projectFilter === '' ? undefined : projectFilter).then(setRows)
  useEffect(reload, [projectFilter])

  const bookName = (id: ID) => (projects ?? []).find((p) => p.id === id)?.title ?? '（已删除的书）'

  /** 时间范围：按账目时间筛，今天 / 近 7 天 / 近 30 天 */
  const withinRange = (at: number) => {
    if (!timeFilter) return true
    const now = Date.now()
    const day = 24 * 60 * 60 * 1000
    if (timeFilter === 'today') {
      const a = new Date(at), b = new Date(now)
      return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
    }
    if (timeFilter === '7d') return now - at <= 7 * day
    return now - at <= 30 * day
  }

  /** 冲突流水：未处理 + 有冲突，可按对象 / 类型 / 时间筛 */
  const conflictRows = useMemo(
    () => rows.filter((r) => (!onlyOpen || !r.resolved) && r.merges.length > 0 &&
      (projectFilter === '' || r.projectId === projectFilter) &&
      (kindFilter === '' || r.kind === kindFilter) && withinRange(r.at)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, onlyOpen, projectFilter, kindFilter, timeFilter],
  )
  const openRows = useMemo(() => rows.filter((r) => !r.resolved && r.merges.length > 0), [rows])
  const openConflicts = openRows.reduce((n, r) => n + r.merges.length, 0)

  /** 全量流水（表格用）：同筛选条件 */
  const ledgerRows = useMemo(
    () => rows.filter((r) =>
      (projectFilter === '' || r.projectId === projectFilter) &&
      (kindFilter === '' || r.kind === kindFilter) && withinRange(r.at)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, projectFilter, kindFilter, timeFilter],
  )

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

  const filters = (
    <div className="flex flex-wrap items-end gap-2 rounded-lg border border-line/70 bg-paper/60 px-3 py-2.5">
      <label className="flex flex-col gap-1 text-small text-ink-soft">
        <span className="text-small text-ink-soft/85">对象（书）</span>
        <Select compact value={projectFilter} onChange={(e) => setProjectFilter(e.target.value === '' ? '' : Number(e.target.value))}>
          <option value="">全部书</option>
          {(projects ?? []).map((p) => (
            <option key={p.id} value={p.id}>{p.title}</option>
          ))}
        </Select>
      </label>
      <label className="flex flex-col gap-1 text-small text-ink-soft">
        <span className="text-small text-ink-soft/85">类型</span>
        <Select compact value={kindFilter} onChange={(e) => setKindFilter(e.target.value as '' | 'push' | 'pull')}>
          <option value="">全部</option>
          <option value="push">上传</option>
          <option value="pull">下载</option>
        </Select>
      </label>
      <label className="flex flex-col gap-1 text-small text-ink-soft">
        <span className="text-small text-ink-soft/85">时间段</span>
        <Select compact value={timeFilter} onChange={(e) => setTimeFilter(e.target.value as TimeRange)}>
          <option value="">全部时间</option>
          <option value="today">今天</option>
          <option value="7d">近 7 天</option>
          <option value="30d">近 30 天</option>
        </Select>
      </label>
    </div>
  )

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
            <Btn variant="outline" onClick={() => void adoptAll()} disabled={!openConflicts || busy}>全部采用云端</Btn>
            <Btn variant="primary" onClick={() => void keepAll()} disabled={!openConflicts || busy}>
              {busy ? '处理中…' : '全部保留本机'}
            </Btn>
          </div>
        }
      >
        <div className="mb-3">
          {filters}
        </div>
        <label className="mb-2 inline-flex cursor-pointer items-center gap-2 text-small text-ink-soft">
          <input
            type="checkbox"
            checked={onlyOpen}
            onChange={(e) => setOnlyOpen(e.target.checked)}
            className="h-3.5 w-3.5 accent-brand"
          />
          仅看未处理
          <span className="text-ink-soft/85">（{openConflicts} 处）</span>
        </label>
        {conflictRows.length === 0 ? (
          <EmptyHint>没有符合条件的冲突。之前被云端顶掉的改动，都已经在同步结果里处理过了。</EmptyHint>
        ) : (
          <TableBox minWidth={620}>
            <THead>
              <Tr>
                <Th>时间</Th>
                <Th>书</Th>
                <Th>类型</Th>
                <Th>冲突字段</Th>
                <Th>状态</Th>
                <Th className="text-right">操作</Th>
              </Tr>
            </THead>
            <tbody>
              {conflictRows.map((r) => (
                <Tr key={r.id}>
                  <Td className="whitespace-nowrap tabular-nums text-ink-soft">{fmtTime(r.at)}</Td>
                  <Td className="font-medium text-ink">《{bookName(r.projectId)}》</Td>
                  <Td><Badge tone={r.kind === 'push' ? 'brand' : 'muted'}>{r.kind === 'push' ? '上传' : '下载'}</Badge></Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {r.merges.flatMap((m, i) => m.sections.map((s) => (
                        <button
                          key={`${m.gid}:${i}:${s}`}
                          type="button"
                          onClick={() => void jump(m.tbl, m.gid)}
                          className="min-h-7 rounded border border-line bg-paper/70 px-1.5 py-0.5 text-small text-ink-soft transition-colors hover:border-brand hover:text-ink"
                          title={`${tableCn(m.tbl)} · 点开看原稿`}
                        >
                          {tableCn(m.tbl)} · {cnSection(s)}
                        </button>
                      )))}
                    </div>
                  </Td>
                  <Td>{r.resolved ? <Badge tone="muted">已处置</Badge> : <Badge tone="warn">待处置</Badge>}</Td>
                  <Td className="text-right">
                    <button
                      type="button"
                      onClick={() => toggle(r.id)}
                      className="min-h-7 text-small text-brand hover:underline"
                    >
                      {r.id != null && expanded.has(r.id) ? '收起' : '明细'}
                    </button>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </TableBox>
        )}
        {conflictRows.map((r) => (
          r.id != null && expanded.has(r.id) && (
            <div key={`detail-${r.id}`} className="mt-1 rounded-lg border border-line bg-paper/50 px-3 py-2 text-small leading-relaxed text-ink-soft">
              <div className="font-medium text-ink">《{bookName(r.projectId)}》· {fmtTime(r.at)} · {r.merges.length} 处</div>
              {r.merges.map((m, i) => (
                <div key={`${m.gid}:${i}`} className="mt-1.5 rounded border border-line/70 bg-paper/60 px-2 py-1.5">
                  <button type="button" onClick={() => void jump(m.tbl, m.gid)} className="min-h-7 font-medium text-brand hover:underline">
                    {tableCn(m.tbl)}（{m.gid.slice(0, 8)}）· {m.sections.map(cnSection).join('、')} → 点进原稿
                  </button>
                  {m.local && m.sections.map((k) => (
                    <div key={k}>「{cnSection(k)}」本机没采用：{fmtValue(m.local?.[k])}</div>
                  ))}
                </div>
              ))}
            </div>
          )
        ))}
      </Section>

      <Section title="全部流水" desc="按时间倒序；点「明细」展开冲突。空转的自动同步不入账，这里都是真正发生过动作的轮次。">
        {ledgerRows.length === 0 ? (
          <EmptyHint>没有符合条件的账目。推拉过一次书之后，这里就会有记录。</EmptyHint>
        ) : (
          <TableBox minWidth={640}>
            <THead>
              <Tr>
                <Th>时间</Th>
                <Th>书</Th>
                <Th>类型</Th>
                <Th>数量</Th>
                <Th>留档 / 冲突</Th>
                <Th>状态</Th>
              </Tr>
            </THead>
            <tbody>
              {ledgerRows.map((r) => (
                <Tr key={r.id}>
                  <Td className="whitespace-nowrap tabular-nums text-ink-soft">{fmtTime(r.at)}</Td>
                  <Td className="font-medium text-ink">《{bookName(r.projectId)}》</Td>
                  <Td><Badge tone={r.kind === 'push' ? 'brand' : 'muted'}>{r.kind === 'push' ? '上传' : '下载'}</Badge></Td>
                  <Td className="tabular-nums text-ink-soft">
                    {r.kind === 'push' ? `推 ${r.pushed}` : `拉 ${r.pulled}`}
                    {r.blocked > 0 ? ` · 作废 ${r.blocked}` : ''}
                    {r.removed > 0 ? ` · 删 ${r.removed}` : ''}
                  </Td>
                  <Td className="tabular-nums text-ink-soft">
                    {r.archived > 0 ? `留档 ${r.archived}` : '—'}
                    {r.merges.length > 0 ? ` · 冲突 ${r.merges.length}` : ''}
                    {r.truncated ? ' · 未拉完' : ''}
                  </Td>
                  <Td>{r.merges.length > 0 ? (r.resolved ? <Badge tone="muted">已处置</Badge> : <Badge tone="warn">待处置</Badge>) : <span className="text-ink-soft/60">—</span>}</Td>
                </Tr>
              ))}
            </tbody>
          </TableBox>
        )}
      </Section>
    </div>
  )
}
