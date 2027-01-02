import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import type { BenchmarkRow } from '../db/types'
import { RequireProject } from '../components/RequireProject'
import {
  PageHeader, Section, EmptyHint, Badge, Chip, Btn, Select, Segmented, Input,
  TableBox, THead, Th, Tr, Td,
} from '../components/ui'
import { CoverThumb, RankMedal, MovementBadge } from '../components/rankBits'
import { ConfirmButton } from '../components/ConfirmButton'
import { DsImportPanel } from '../components/DsImportPanel'
import { BenchManualEntry } from '../components/BenchManualEntry'
import { BenchEditDialog } from '../components/BenchEditDialog'
import { MarketVerdictBar } from '../components/MarketVerdictBar'
import { MarketSignalPanel } from '../components/MarketSignalPanel'
import { readDsKey, dsBoardEntries, dsSourceZh, dsStatusZh } from '../lib/daosearch'
import { benchKey, titleKey } from '../lib/benchKey'
import { benchmarkStats, classifySignal, homogeneity } from '../lib/verify'
import { hotShort, latestSignal, signalInput, todayISO } from '../lib/marketSignal'
import { benchTsv, exportBenchCsv } from '../lib/benchExport'
import {
  SNAPSHOT_KEEP_DAYS, TREND_WINDOW_DAYS, snapshotCutoff, snapshotsFor,
  trendOf, trendText, weekDigest, type RankTrend,
} from '../lib/benchHistory'
import { can, ROLE_HINT } from '../lib/permission'
import { useRole } from '../lib/useRole'
import { useApp } from '../store/app'
import { toast } from '../lib/toast'
import { emptyBoard, normalizeBoard, type TopicBoard } from '../lib/topicBoard'
import { saveTopicBoard } from '../lib/topicBoardSave'
import { ScanBoard } from '../components/ScanBoard'

/* ---------------- 视图、筛序、排序：隔几天回来还得是上次那张表 ---------------- */

type ViewKind = 'card' | 'table'
type SortKind = 'rank' | 'words' | 'hot' | 'added'
type Filters = { source: string; genre: string; status: string; words: string; sort: SortKind; q: string }

const VIEW_KEY = 'nf:verify-view'
const FILTER_KEY = 'nf:verify-filter'
const EMPTY_FILTERS: Filters = { source: '', genre: '', status: '', words: '', sort: 'rank', q: '' }

/** 排序档：名次是调研默认（榜上第几最重要），其余按作者真实会问的顺序排 */
const SORTS: [SortKind, string][] = [
  ['rank', '名次'],
  ['words', '字数'],
  ['hot', '热度'],
  ['added', '收录时间'],
]
const SORT_KEYS = new Set(SORTS.map(([v]) => v))

function readView(): ViewKind {
  try {
    return localStorage.getItem(VIEW_KEY) === 'card' ? 'card' : 'table'
  } catch {
    return 'table'
  }
}

function readFilters(): Filters {
  try {
    const raw = localStorage.getItem(FILTER_KEY)
    if (!raw) return EMPTY_FILTERS
    const o = JSON.parse(raw) as Partial<Filters>
    return {
      source: o.source ?? '',
      genre: o.genre ?? '',
      status: o.status ?? '',
      words: o.words ?? '',
      sort: SORT_KEYS.has(o.sort as SortKind) ? (o.sort as SortKind) : 'rank',
      q: o.q ?? '',
    }
  } catch {
    return EMPTY_FILTERS
  }
}

/** 热度文案排成数：「本月月票 12.0万」→ 120000；取句子里最大的那个数，没数字记 0 */
function hotScore(hot?: string): number {
  if (!hot) return 0
  let best = 0
  for (const m of hot.matchAll(/(\d+(?:\.\d+)?)\s*(亿|万)?/g)) {
    const n = Number(m[1]) * (m[2] === '亿' ? 1e8 : m[2] === '万' ? 1e4 : 1)
    if (Number.isFinite(n) && n > best) best = n
  }
  return best
}

/**
 * 对标榜单页（原「验证」）：收几本同类热门书做参照。
 *
 * 页面顺序按「作者真正会看的东西」排：先看自己已收的台账（并可在这里筛、排、搜、换视图），
 * 再往下才是「添加对标」——粘贴书单与联网榜单两个 Tab，粘贴是默认，因为不依赖
 * 第三方 Key 也能用；联网只取月票 / 读者数 / 收藏等公开热度，首订、均订拉不到。
 *
 * 台账默认按名次排列，也可按字数 / 热度 / 收录时间；可「刷新名次」回查最新排名与升降
 * （只对带来源与榜单的书有效）。每行「对比」带书名跳到方向页做对照。
 * 写操作（导入 / 录入 / 删除 / 刷新）按角色裁决，只读 / 运营只看。
 */
function RankingsInner() {
  const projectId = useApp((s) => s.currentProjectId)!
  const navigate = useNavigate()
  const benchmarks = useLiveQuery(
    () => db.benchmarks.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  // 结论条要读这本书自己的题材标签与开篇桥段；采样（分类信号）跟着项目走
  const project = useLiveQuery(() => db.projects.get(projectId), [projectId])
  /**
   * 扫榜观察与选题页共用一张表（topicBoards，一条项目一行）：
   * 这里录，选题页的四条证据立刻跟着变；不在这页另存一份。
   */
  const boardRow = useLiveQuery(() => db.topicBoards.get(projectId), [projectId])
  const board = normalizeBoard(boardRow ?? emptyBoard(projectId), projectId)
  /**
   * 从选题页「去记 3 本 / 去改扫榜」过来会带 #scan：落到扫榜区，不然一条长页面里
   * 用户还得自己往下翻。数据是异步到的，所以在 board 就绪后重试几帧再滚。
   */
  const { hash } = useLocation()
  useEffect(() => {
    if (hash !== '#scan') return
    let left = 12
    let timer = 0
    const tick = () => {
      const el = document.getElementById('scan')
      if (el) {
        const reduce =
          typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
        el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
        return
      }
      if (--left > 0) timer = window.setTimeout(tick, 100)
    }
    timer = window.setTimeout(tick, 60)
    return () => window.clearTimeout(timer)
  }, [hash, boardRow])
  const saveBoard = (next: TopicBoard) => {
    if (!canEdit) {
      toast(`当前身份「${role}」只能看调研数据，扫榜没有保存`, 'error')
      return
    }
    void saveTopicBoard(projectId, next).catch(() => toast('扫榜没写进本地，请再试一次', 'error'))
  }
  const signals = useLiveQuery(
    () => db.signals.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  // 对标书是按项目同步的共享调研数据：写操作按角色裁决，只读 / 运营只能看。
  // 身份在别的窗口改了，这里跟着变，不用刷新。
  const role = useRole()
  /** 对标书属选题 / 规划材料：作者、编辑可写，运营、只读只读 */
  const canEdit = can(role, 'plan')

  const [refreshing, setRefreshing] = useState(false)
  /** 视图与筛序（localStorage 记住，回来还在原处） */
  const [view, setView] = useState<ViewKind>(readView)
  const [filters, setFilters] = useState<Filters>(readFilters)
  const { source: fSource, genre: fGenre, status: fStatus, words: fWords, sort: fSort, q: fQ } = filters
  const setFilter = (key: keyof Filters) => (v: string) =>
    setFilters((prev) => ({ ...prev, [key]: v }) as Filters)

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, view)
    } catch {
      /* 隐私模式：只在本次会话记住 */
    }
  }, [view])
  useEffect(() => {
    try {
      localStorage.setItem(FILTER_KEY, JSON.stringify(filters))
    } catch {
      /* 同上 */
    }
  }, [filters])

  /** 添加对标：默认停在「粘贴书单」，联网面板首次打开才挂载（挂载即自动取榜，耗额度） */
  const [addTab, setAddTab] = useState<'paste' | 'net'>('paste')
  const [netVisited, setNetVisited] = useState(false)
  /** 「怎么用」默认收起：看一次就够，别一直占着首屏 */
  const [howOpen, setHowOpen] = useState(false)

  /**
   * 已有对标的去重键：书名键 + 「平台||书名」键都放进去。
   * 联网导入查「平台 + 书名」（跨平台同名不再误判），粘贴录入查书名。
   */
  const existingKeys = useMemo(() => {
    const set = new Set<string>()
    for (const b of benchmarks ?? []) {
      const t = titleKey(b.title)
      if (!t) continue
      set.add(t)
      if (b.source) set.add(benchKey(b.title, b.source))
    }
    return set
  }, [benchmarks])

  /** 按名次从上到下；无名次的排末尾，再按录入时间倒序（默认排序） */
  const rows = useMemo(
    () =>
      [...(benchmarks ?? [])].sort((a, b) => {
        const ra = a.rank ?? Number.MAX_SAFE_INTEGER
        const rb = b.rank ?? Number.MAX_SAFE_INTEGER
        if (ra !== rb) return ra - rb
        return (b.createdAt ?? 0) - (a.createdAt ?? 0)
      }),
    [benchmarks],
  )

  /** 结论只算台账全量，不跟着筛选走：筛掉一半再看的「中位数」是假的 */
  const stats = useMemo(() => benchmarkStats(rows), [rows])
  const homo = useMemo(() => (project ? homogeneity(project, rows) : null), [project, rows])
  const latest = useMemo(() => latestSignal(signals), [signals])
  const signal = useMemo(() => classifySignal(signalInput(latest)), [latest])
  /** 名次快照：本机表、只留 30 天，专门回答「近 7 天升了还是掉了」 */
  const history = useLiveQuery(
    () => db.benchmarkSnapshots.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const today = todayISO()
  /** 一本算一次：一页 20 行不该把整张快照表算 20 遍 */
  const trends = useMemo(() => {
    const m = new Map<string, RankTrend>()
    for (const s of history ?? []) {
      if (!s.sourceBookId || m.has(s.sourceBookId)) continue
      const t = trendOf(history ?? [], s.sourceBookId, today)
      if (t) m.set(s.sourceBookId, t)
    }
    return m
  }, [history, today])
  const digest = useMemo(() => weekDigest(history ?? [], today), [history, today])
  /** 行内「补录」打开的那一本：存 id 不存行对象，实时数据更新后抽屉里的数跟着新 */
  const [editId, setEditId] = useState<number | null>(null)
  const editing = editId == null ? null : (rows.find((r) => r.id === editId) ?? null)

  /** 筛选项的候选值从数据里长出来，不用维护常量表 */
  const sources = useMemo(
    () => [...new Set(rows.map((b) => b.source).filter((v): v is string => !!v))].sort(),
    [rows],
  )
  const genres = useMemo(
    () => [...new Set(rows.flatMap((b) => b.tags ?? []))].sort(),
    [rows],
  )
  const statuses = useMemo(
    () => [...new Set(rows.map((b) => b.status).filter((v): v is string => !!v))].sort(),
    [rows],
  )

  const filtered = useMemo(() => {
    const wordBand = (w: number) => {
      if (!w) return 'unknown'
      if (w < 50) return 'lt50'
      if (w < 100) return '50-100'
      if (w < 200) return '100-200'
      return 'gte200'
    }
    const q = fQ.replace(/\s+/g, '').toLowerCase()
    return rows.filter((b) => {
      if (fSource && b.source !== fSource) return false
      if (fGenre && !(b.tags ?? []).includes(fGenre)) return false
      if (fStatus && b.status !== fStatus) return false
      if (fWords && wordBand(b.words) !== fWords) return false
      if (q) {
        const hay = `${b.title ?? ''}${b.author ?? ''}`.replace(/\s+/g, '').toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [rows, fSource, fGenre, fStatus, fWords, fQ])

  /** 排序作用在筛选结果上：名次档沿用上面已排好的顺序，其余重新排 */
  const ordered = useMemo(() => {
    const arr = [...filtered]
    if (fSort === 'words') arr.sort((a, b) => (b.words ?? 0) - (a.words ?? 0))
    else if (fSort === 'hot') arr.sort((a, b) => hotScore(b.hot) - hotScore(a.hot))
    else if (fSort === 'added') arr.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    return arr
  }, [filtered, fSort])

  const hasFilter = !!(fSource || fGenre || fStatus || fWords || fQ)
  const clearFilters = () => setFilters({ ...EMPTY_FILTERS, sort: fSort })
  const compareWith = (b: BenchmarkRow) => {
    const title = (b.title ?? '').trim()
    // 带 id 走：方向页要显示平台 / 字数 / 名次，还能一键把书名填进「像什么」。
    // 只带书名是给旧链接兜底的，新入口都带 id。
    const id = b.id != null ? `&compareId=${b.id}` : ''
    navigate(`/direction?compare=${encodeURIComponent(title)}${id}`)
  }

  const remove = async (b: BenchmarkRow) => {
    if (!canEdit) {
      toast(`当前身份「${role}」只能看调研数据，不能删除`, 'error')
      return
    }
    try {
      await db.benchmarks.delete(b.id!)
      toast(`已删除《${b.title || '未命名'}》`, 'ok')
    } catch {
      toast('删除失败，请重试', 'error')
    }
  }

  /** 清空全部对标：二次确认由 ConfirmButton 承担，这里只做权限 + 事务删除 */
  const clearAll = async () => {
    if (!canEdit || !rows.length) return
    try {
      await db.benchmarks.bulkDelete(rows.map((r) => r.id!))
      toast('已清空全部对标书', 'ok')
    } catch {
      toast('清空失败，请重试', 'error')
    }
  }

  /** 「添加对标 → 联网榜单」：三处入口共用一套跳法（切 Tab + 滚到区块），别各写一遍 */
  const goNet = () => {
    setAddTab('net')
    setNetVisited(true)
    document.getElementById('add-bench')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  /** 回查最新名次：按来源/榜单分组重拉，匹配 sourceBookId 更新 rank 与 movement */
  const refreshRanks = async () => {
    if (!canEdit) {
      toast(`当前身份「${role}」只能看调研数据，不能刷新名次`, 'error')
      return
    }
    const key = readDsKey()
    const mine = (benchmarks ?? []).filter((b) => b.source && b.sourceBookId && b.board)
    if (!key) {
      // 联网榜单在页面最下方：写「上方」等于把人往反方向指，顺手滚过去
      toast('先到下方「添加对标 → 联网榜单」填入 DaoSearch Key 再刷新名次', 'error')
      goNet()
      return
    }
    if (!mine.length) {
      toast('这些书没有来源/书目信息，无法回查名次', 'error')
      return
    }
    setRefreshing(true)
    try {
      /** 本轮真拿到的名次：全部拉完一次写快照（同书同日只留最后一回） */
      const snapEntries: { sourceBookId?: string; source?: string; board?: string; position?: number }[] = []
      const groups = new Map<string, BenchmarkRow[]>()
      for (const b of mine) {
        const k = `${b.source}||${b.board}`
        const arr = groups.get(k)
        if (arr) arr.push(b)
        else groups.set(k, [b])
      }
      for (const groupRows of groups.values()) {
        const src = groupRows[0].source!
        const bd = groupRows[0].board!
        const list = await dsBoardEntries(src, bd, key)
        const pos = new Map(list.map((e) => [e.sourceBookId, e.position]))
        for (const b of groupRows) {
          const oldRank = b.rank
          const newRank = pos.get(b.sourceBookId!)
          const d = diffRankSafe(oldRank, newRank)
          // 跌出榜单是「这份榜当前没有它」，不是「名次往下掉」。
          const movement: BenchmarkRow['movement'] = d
            ? d.kind
            : oldRank && !newRank
              ? 'out'
              : b.movement || ''
          await db.benchmarks.update(b.id!, {
            rank: newRank ?? oldRank,
            movement,
            updatedAt: now(),
          })
          // 跌出榜单不记：那一格没有名次，记成 0 会把趋势算成「暴跌」
          if (newRank && newRank > 0) {
            snapEntries.push({ sourceBookId: b.sourceBookId, source: b.source, board: b.board, position: newRank })
          }
        }
      }
      if (snapEntries.length) {
        const stamp = todayISO()
        const ids = new Set(snapEntries.map((e) => e.sourceBookId!))
        // 同一天刷第二回：先把今天的旧行换成刚落到的，一天只留一条
        const sameDay = await db.benchmarkSnapshots
          .where('projectId').equals(projectId)
          .filter((s) => s.date === stamp && ids.has(s.sourceBookId))
          .primaryKeys()
        if (sameDay.length) await db.benchmarkSnapshots.bulkDelete(sameDay)
        await db.benchmarkSnapshots.bulkAdd(snapshotsFor(projectId, stamp, snapEntries, now()))
        // 30 天以外的裁掉：趋势只看 7 天，留 30 天够回溯，不把本机库养胖
        const cutoff = snapshotCutoff(stamp)
        const stale = await db.benchmarkSnapshots
          .where('projectId').equals(projectId)
          .filter((s) => s.date < cutoff)
          .primaryKeys()
        if (stale.length) await db.benchmarkSnapshots.bulkDelete(stale)
      }
      toast('名次已刷新', 'ok')
    } catch (e) {
      toast(e instanceof Error ? e.message : '刷新名次失败，请重试', 'error')
    } finally {
      setRefreshing(false)
    }
  }

  /** 导出当前视图：筛选与排序都生效，作者挑完再导，导的就是他要的那几张 */
  const exportCsv = () => {
    // 筛出来 0 本就导 0 本：回退全量会把「我筛的那几张」换成整张台账，作者还以为导对了
    const out = ordered
    if (!out.length) return
    const name = exportBenchCsv(out, project?.title ?? '', todayISO())
    toast(`已导出 ${out.length} 本 → ${name}`, 'ok')
  }

  const copyTsv = async () => {
    const out = ordered
    if (!out.length) return
    try {
      await navigator.clipboard.writeText(benchTsv(out))
      toast(`已复制 ${out.length} 本（制表符表格），可直接粘进聊天 / 邮件`, 'ok')
    } catch {
      toast('复制失败：系统不允许写剪贴板，改用「导出 CSV」', 'error')
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        step="◇"
        title="市场调研 · 对标榜单"
        desc="可选调研，不占主线八步。收几本同类热门书作参照：看这一类的字数区间、题材分布与当下人气。"
      />

      {!canEdit && (
        <div className="rounded-xl border border-warn-line bg-warn-bg/60 px-4 py-3 text-small leading-relaxed text-warn-ink">
          <span className="font-semibold">只读模式：</span>
          {ROLE_HINT[role]} 对标书是项目共享的调研数据，当前身份只能看，不能导入、删除或刷新名次。切回作者 / 编辑即可操作。
        </div>
      )}

      {/* 结论条：先给一句「这一类现在什么样」，再往下才是台账本身 */}
      {rows.length > 0 && homo && <MarketVerdictBar stats={stats} signal={signal} homo={homo} />}

      {/* 扫榜观察：选题页「四条证据」里的「扫榜 ≥ 3 条」数的就是这里 */}
      <Section
        title="扫榜观察"
        desc="看到什么记一句；≥ 3 条算做过扫榜功课，选题页的四条证据会跟着变。对标不必从榜上选，扫榜也不必收进台账。"
      >
        <ScanBoard board={board} readOnly={!canEdit} onChange={saveBoard} />
      </Section>

      {/* 台账第一块：打开这页先看见自己收的书，而不是先看见一个 Key 输入框 */}
      <Section
        title="已导入对标"
        desc="本项目收录的对标书；默认按名次排，也可按字数 / 热度 / 收录时间。只作人气对照，可随时移除。"
        actions={
          rows.length > 0 ? (
            <div className="flex items-center gap-2">
              <div className="flex rounded-md border border-line p-0.5" role="group" aria-label="视图切换">
                <button
                  type="button"
                  onClick={() => setView('card')}
                  className={`h-7 rounded px-2 text-small transition-colors ${view === 'card' ? 'bg-brand/25 font-medium text-brand' : 'text-ink-soft hover:text-ink'}`}
                >
                  卡片
                </button>
                <button
                  type="button"
                  onClick={() => setView('table')}
                  className={`h-7 rounded px-2 text-small transition-colors ${view === 'table' ? 'bg-brand/25 font-medium text-brand' : 'text-ink-soft hover:text-ink'}`}
                >
                  表格
                </button>
              </div>
              <Btn
                size="sm"
                onClick={() => void refreshRanks()}
                disabled={refreshing || !canEdit}
                title="只回查带来源与榜单的书；手动录入的没有来源，刷新不会动它们"
              >
                {refreshing ? '刷新中…' : '刷新名次'}
              </Btn>
              <Btn
                size="sm"
                variant="ghost"
                onClick={exportCsv}
                disabled={!ordered.length}
                title={
                  ordered.length
                    ? '导出当前视图（筛选与排序生效）：UTF-8 BOM 的 CSV，Excel 直接打开'
                    : '当前筛选没有匹配的书，先放宽条件'
                }
              >
                导出 CSV
              </Btn>
              <Btn
                size="sm"
                variant="ghost"
                onClick={() => void copyTsv()}
                disabled={!ordered.length}
                title={ordered.length ? '复制成制表符表格，粘进聊天 / 邮件仍是表格' : '当前筛选没有匹配的书，先放宽条件'}
              >
                复制表格
              </Btn>
              {canEdit && (
                <ConfirmButton
                  title={`清空全部对标书（共 ${rows.length} 本）`}
                  onConfirm={() => void clearAll()}
                  className="inline-flex h-8 items-center rounded-md border border-danger-line/60 px-2 text-small text-danger-ink transition-colors hover:bg-danger-bg"
                >
                  清空
                </ConfirmButton>
              )}
              <Badge tone="brand">{rows.length} 本</Badge>
            </div>
          ) : null
        }
      >
        {rows.length > 0 && (
          <div className="mb-4 flex flex-wrap items-end gap-2 rounded-lg border border-line/70 bg-paper/60 px-3 py-2.5">
            <FilterSelect label="平台" value={fSource} onChange={setFilter('source')} options={sources.map((s) => [s, dsSourceZh(s)])} />
            <FilterSelect label="题材" value={fGenre} onChange={setFilter('genre')} options={genres.map((g) => [g, g])} />
            <FilterSelect
              label="状态"
              value={fStatus}
              onChange={setFilter('status')}
              options={statuses.map((s) => [s, dsStatusZh(s).zh])}
            />
            <FilterSelect
              label="字数"
              value={fWords}
              onChange={setFilter('words')}
              options={[
                ['lt50', '50 万以下'],
                ['50-100', '50–100 万'],
                ['100-200', '100–200 万'],
                ['gte200', '200 万以上'],
              ]}
            />
            <FilterSelect label="排序" value={fSort} onChange={setFilter('sort')} options={SORTS} allowAll={false} />
            <label className="flex flex-col gap-1">
              <span className="text-small text-ink-soft/85">搜索</span>
              <Input
                aria-label="搜索对标书"
                placeholder="书名 / 作者"
                value={fQ}
                onChange={(e) => setFilter('q')(e.target.value)}
                className="h-8 w-[180px]"
              />
            </label>
            {hasFilter && (
              <span className="ml-auto flex items-center gap-2 text-small text-ink-soft">
                {ordered.length} / {rows.length} 本
                <Btn size="xs" variant="ghost" onClick={clearFilters}>清空筛选</Btn>
              </span>
            )}
            {digest.books > 0 && (
              <span
                className={`flex items-center gap-1.5 text-small text-ink-soft/85 ${hasFilter ? '' : 'ml-auto'}`}
                title={`按 ${digest.books} 本的 ${TREND_WINDOW_DAYS} 天名次快照算；本机只留 ${SNAPSHOT_KEEP_DAYS} 天`}
              >
                近 {TREND_WINDOW_DAYS} 天
                {digest.up > 0 && <span className="tabular-nums text-accent">↑{digest.up}</span>}
                {digest.down > 0 && <span className="tabular-nums text-danger-ink">↓{digest.down}</span>}
                {digest.flat > 0 && <span className="tabular-nums">平 {digest.flat}</span>}
                {digest.fresh > 0 && <span className="tabular-nums">新 {digest.fresh}</span>}
              </span>
            )}
          </div>
        )}

        {rows.length === 0 ? (
          <EmptyHint>
            <div className="text-sm font-semibold text-ink">台账还空着</div>
            <p className="mx-auto mt-2 max-w-md text-small leading-relaxed text-ink-soft">
              往下拉到「添加对标」，两条路都能开张：粘一条书单（不用联网、不填 Key 也能录），
              或者切到「联网榜单」从 DaoSearch 勾几本同类热门书。
            </p>
          </EmptyHint>
        ) : filtered.length === 0 ? (
          <EmptyHint>
            <div className="text-sm font-semibold text-ink">没有符合条件的对标书</div>
            <Btn size="sm" className="mt-3" variant="outline" onClick={clearFilters}>清空筛选看全部</Btn>
          </EmptyHint>
        ) : view === 'table' ? (
          <TableBox minWidth={620}>
            <THead>
              <Tr>
                <Th className="w-12">名次</Th>
                <Th>书名 / 作者</Th>
                <Th className="w-[100px]">平台</Th>
                <Th className="w-[64px]">字数</Th>
                <Th className="w-[60px]">状态</Th>
                <Th className="w-[100px]">热度</Th>
                <Th className="w-[120px] text-right">操作</Th>
              </Tr>
            </THead>
            <tbody>
              {ordered.map((b) => {
                const st = dsStatusZh(b.status)
                const tags = b.tags ?? []
                const tr = b.sourceBookId ? trends.get(b.sourceBookId) : undefined
                return (
                  <Tr key={b.id}>
                    <Td>
                      <div className="flex flex-col items-center gap-1" title={tr ? trendText(tr) : undefined}>
                        <RankMedal rank={b.movement === 'out' ? undefined : b.rank} />
                        <MovementBadge kind={b.movement} />
                      </div>
                    </Td>
                    <Td>
                      <div className="min-w-0">
                        <span className="block truncate font-medium text-ink" title={b.title || '未命名'}>
                          {b.title || '未命名'}
                        </span>
                        {/* 作者与题材并在一行：腾出「作者」一整列的宽度给热度，题材也不至于在表里彻底看不见 */}
                        <span className="block truncate text-micro text-ink-soft/85">
                          {b.author || '佚名'}
                          {tags.length ? ` · ${tags.slice(0, 3).join(' ')}` : ''}
                        </span>
                      </div>
                    </Td>
                    <Td className="whitespace-nowrap">{dsSourceZh(b.source ?? '') || '—'}</Td>
                    <Td className="whitespace-nowrap tabular-nums">{b.words > 0 ? `${b.words} 万` : '—'}</Td>
                    <Td className="whitespace-nowrap">
                      {st.zh ? (
                        <Badge tone={st.done ? 'brand' : st.paused ? 'warn' : 'muted'}>{st.zh}</Badge>
                      ) : (
                        '—'
                      )}
                    </Td>
                    <Td>
                      {b.hot ? (
                        <span className="line-clamp-2 text-small leading-tight text-accent" title={b.hot}>
                          {hotShort(b.hot)}
                        </span>
                      ) : (
                        <span className="text-ink-soft/50">—</span>
                      )}
                      {b.firstOrder > 0 && (
                        <span
                          className="mt-0.5 block whitespace-nowrap text-micro tabular-nums text-ink-soft/85"
                          title="人工记录，非平台公开数据"
                        >
                          首订 {b.firstOrder}
                        </span>
                      )}
                    </Td>
                    <Td>
                      <div className="flex items-center justify-end gap-1">
                        <Btn size="xs" variant="ghost" title="与我的书逐项对比" onClick={() => compareWith(b)}>对比</Btn>
                        {canEdit && (
                          <Btn
                            size="xs"
                            variant="ghost"
                            title="补录首订 / 评分 / 日均 / 章均 / 开篇 / 撞车 / 简介（平台都不公开）"
                            onClick={() => setEditId(b.id ?? null)}
                          >
                            补录
                          </Btn>
                        )}
                        {canEdit && (
                          <ConfirmButton
                            title={`删除《${b.title || '未命名'}》`}
                            onConfirm={() => void remove(b)}
                            className="inline-flex h-7 items-center whitespace-nowrap px-1 text-small text-ink-soft/85 transition-colors hover:text-danger-ink"
                          >
                            删除
                          </ConfirmButton>
                        )}
                      </div>
                    </Td>
                  </Tr>
                )
              })}
            </tbody>
          </TableBox>
        ) : (
          <div className="space-y-2">
            {ordered.map((b) => {
              const st = dsStatusZh(b.status)
              const tags = b.tags ?? []
              const tr = b.sourceBookId ? trends.get(b.sourceBookId) : undefined
              return (
                <div
                  key={b.id}
                  className="flex items-center gap-3 rounded-lg border border-line/70 bg-paper/70 px-3 py-2.5"
                >
                  <CoverThumb cover={b.cover} title={b.title} size="lg" />
                  <div className="flex shrink-0 flex-col items-center gap-1" title={tr ? trendText(tr) : undefined}>
                    <RankMedal rank={b.movement === 'out' ? undefined : b.rank} />
                    <MovementBadge kind={b.movement} />
                    {tr && (
                      <span
                        className={`whitespace-nowrap text-micro tabular-nums ${
                          tr.delta && tr.delta > 0 ? 'text-accent' : tr.delta && tr.delta < 0 ? 'text-danger-ink' : 'text-ink-soft/85'
                        }`}
                      >
                        {tr.delta == null
                          ? tr.isNew ? '新' : `${TREND_WINDOW_DAYS}天—`
                          : tr.delta === 0
                            ? `${TREND_WINDOW_DAYS}天平`
                            : `${TREND_WINDOW_DAYS}天${tr.delta > 0 ? '↑' : '↓'}${Math.abs(tr.delta)}`}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="font-sans text-h2 font-semibold leading-snug text-ink">{b.title || '未命名'}</span>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-small text-ink-soft">
                      <span>{b.author || '佚名'}</span>
                      <span className="whitespace-nowrap">{dsSourceZh(b.source ?? '') || '—'}</span>
                      {b.words > 0 && <span className="tabular-nums">{b.words} 万字</span>}
                      {st.zh ? (
                        <Badge tone={st.done ? 'brand' : st.paused ? 'warn' : 'muted'}>{st.zh}</Badge>
                      ) : (
                        <span className="text-ink-soft/60">—</span>
                      )}
                      {b.hot && <span className="text-accent">{b.hot}</span>}
                      {b.firstOrder > 0 && (
                        <span className="tabular-nums" title="人工记录，非平台公开数据">首订 {b.firstOrder}</span>
                      )}
                      {b.rating > 0 && (
                        <span className="tabular-nums" title="人工记录，非平台公开数据">评分 {b.rating}</span>
                      )}
                      {b.dailyWords > 0 && (
                        <span className="tabular-nums" title="人工记录，非平台公开数据">日均 {b.dailyWords}</span>
                      )}
                    </div>
                    {b.blurb && (
                      <p className="mt-1 line-clamp-2 text-small leading-relaxed text-ink-soft/85">{b.blurb}</p>
                    )}
                    {tags.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {tags.map((t) => (
                          <Chip key={t}>{t}</Chip>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <Btn size="xs" variant="outline" title="与我的书逐项对比" onClick={() => compareWith(b)}>对比</Btn>
                    {canEdit && (
                      <Btn
                        size="xs"
                        variant="ghost"
                        title="补录首订 / 评分 / 日均 / 章均 / 开篇 / 撞车 / 简介（平台都不公开）"
                        onClick={() => setEditId(b.id ?? null)}
                      >
                        补录
                      </Btn>
                    )}
                    {canEdit && (
                      <ConfirmButton
                        title={`删除《${b.title || '未命名'}》`}
                        onConfirm={() => void remove(b)}
                        className="inline-flex h-7 items-center whitespace-nowrap rounded-md px-1.5 text-small text-ink-soft/85 transition-colors hover:bg-danger-bg hover:text-danger-ink"
                      >
                        删除
                      </ConfirmButton>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Section>

      {/* 结论的第二层：三个灯 + 题材信号 + 采样。台账空着时不给一屏「数据不足」 */}
      {rows.length > 0 && homo && project && (
        <MarketSignalPanel
          projectId={projectId}
          project={project}
          rows={rows}
          homo={homo}
          signal={signal}
          latest={latest}
          canEdit={canEdit}
          onGoNet={goNet}
        />
      )}

      {/* 添加对标：粘贴是默认（不依赖第三方 Key），联网是可选增强 */}
      <Section
        id="add-bench"
        title="添加对标"
        desc={
          addTab === 'paste'
            ? '不联网也能用：每行一本，只有书名必填。'
            : '选平台 → 取榜单 → 拉取条目，勾选后导入；已在库里的书自动跳过。'
        }
      >
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Segmented
            value={addTab === 'paste' ? '粘贴书单' : '联网榜单'}
            options={['粘贴书单', '联网榜单'] as const}
            onChange={(v) => {
              const next = v === '粘贴书单' ? 'paste' : 'net'
              setAddTab(next)
              if (next === 'net') setNetVisited(true)
            }}
            label="添加对标的方式"
          />
          <span className="text-small leading-relaxed text-ink-soft/85">
            {addTab === 'paste'
              ? '联网拉不到时（网页版、旧桌面版、额度用尽）就走这里。'
              : '只取月票 / 读者数 / 收藏等公开热度。'}
          </span>
        </div>

        <div className={addTab === 'paste' ? '' : 'hidden'}>
          <BenchManualEntry projectId={projectId} existingKeys={existingKeys} canEdit={canEdit} />
        </div>
        {netVisited && (
          <div className={addTab === 'net' ? '' : 'hidden'}>
            <DsImportPanel
              projectId={projectId}
              projectTags={project?.tags ?? []}
              existingKeys={existingKeys}
              canEdit={canEdit}
            />
          </div>
        )}
      </Section>

      {/* 合规自查原来零入口（手敲地址才能进）：发书前最该看的一页，挂在调研这一页底下 */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-line/70 bg-paper/60 px-4 py-2.5 text-small leading-relaxed text-ink-soft">
        <span>选题名、简介、前三章会不会被平台多问一句？</span>
        <Link to="/compliance" className="inline-flex min-h-7 items-center font-medium text-brand hover:underline">
          发书前跑一遍合规自查 →
        </Link>
      </div>

      {/* 怎么用：看一次就够，折起来不占首屏 */}
      <div className="overflow-hidden rounded-lg border border-line/70 bg-paper/60">
        <button
          type="button"
          onClick={() => setHowOpen((v) => !v)}
          aria-expanded={howOpen}
          className="flex min-h-7 w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-small leading-relaxed text-ink-soft transition-colors hover:bg-paper-deep/40"
        >
          <span>
            <span className="font-medium text-ink">怎么用</span>
            <span className="ml-2">挑几本同类、同量级的热门书，对照题材与标签，再点「对比」去方向页定六维。</span>
          </span>
          <span aria-hidden className={`shrink-0 transition-transform ${howOpen ? 'rotate-90' : ''}`}>›</span>
        </button>
        {howOpen && (
          <div className="space-y-2 border-t border-line/70 px-4 py-3 text-small leading-relaxed text-ink-soft">
            <p>
              榜单只告诉你「这类书现在有人看、大概多长」，说不清这本书能不能成：热度榜不含首订、均订，
              平台也不公开展示，需要自己到平台分类榜核对。
            </p>
            <p>
              「对比」会把书名带到方向页，把它的爽点、基调填进六维，看看能不能写出差别——
              对标只是参照，不是答案。
            </p>
          </div>
        )}
      </div>

      {editing && <BenchEditDialog row={editing} onClose={() => setEditId(null)} />}
    </div>
  )
}

/** 名次升降：沿用共享 diffRank，让「升/降/持平/新晋」口径与榜单一致 */
function diffRankSafe(oldRank: number | undefined, newRank: number | undefined) {
  if (newRank == null) return null
  if (oldRank == null) return { kind: 'new' as const }
  if (newRank < oldRank) return { kind: 'up' as const }
  if (newRank > oldRank) return { kind: 'down' as const }
  return { kind: 'flat' as const }
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  allowAll = true,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: [string, string][]
  /** 排序这类「必选一档」的下拉不带「全部」 */
  allowAll?: boolean
}) {
  if (options.length === 0) return null
  return (
    <label className="flex flex-col gap-1 text-small text-ink-soft">
      <span className="text-small text-ink-soft/85">{label}</span>
      <Select compact value={value} onChange={(e) => onChange(e.target.value)}>
        {allowAll && <option value="">全部</option>}
        {options.map(([v, l]) => (
          <option key={v} value={v}>{l}</option>
        ))}
      </Select>
    </label>
  )
}

export function VerifyPage() {
  return (
    <RequireProject>
      <RankingsInner />
    </RequireProject>
  )
}
