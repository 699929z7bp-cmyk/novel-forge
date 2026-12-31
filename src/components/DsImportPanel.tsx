import { useEffect, useMemo, useRef, useState } from 'react'
import { db, now } from '../db/db'
import type { BenchmarkRow } from '../db/types'
import { Btn, Checkbox, Chip, Field, Input, Select, Switch } from './ui'
import {
  CoverThumb,
  RankMedal,
  MovementBadge,
  diffRank,
  type MoveKind,
} from './rankBits'
import { SourceLogo } from './SourceLogo'
import { boardCn, channelCn } from '../lib/dsLocale'
import { toast } from '../lib/toast'
import {
  DS_SOURCES,
  DsError,
  dsBoardEntries,
  dsBoards,
  dsStatusZh,
  readDsKey,
  writeDsKey,
  type DsBoard,
  type DsBook,
} from '../lib/daosearch'
import { benchKey } from '../lib/benchKey'
import { latestSignal, sampleFromBoard, signalNote, todayISO } from '../lib/marketSignal'

/** 字数夹到合法区间（万字），非法不静默归零 */
const clampW = (n: number) => Math.min(2000, Math.max(0, Number.isFinite(n) ? Math.round(n) : 0))

/** MM-DD HH:MM：跨天再看这条榜，光有 HH:MM 看不出是哪天的数 */
const fmtMMDDHHMM = (d: Date) => {
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${mm}-${dd} ${hh}:${mi}`
}

interface Props {
  projectId: number
  /** 项目题材标签：算「前 50 同题材几本」用；还没写标签时同题材记 0 本 */
  projectTags?: string[]
  /** 库里已有的去重键：书名键 + 「平台||书名」键（见 lib/benchKey）；联网导入查「平台 + 书名」 */
  existingKeys: Set<string>
  /** 只读身份能看榜但不能导入（导入写 benchmarks） */
  canEdit: boolean
  /** 导入成功后的可选回调；列表靠 useLiveQuery 自动刷新，调用方可借此做统计 */
  onImported?: (n: number) => void
}

interface RowView {
  book: DsBook
  kind: MoveKind
  delta: number
}

/**
 * 从 DaoSearch 拉公开热度榜，勾选后导入对标表。
 *
 * 只取月票 / 读者数 / 收藏等热度，首订 / 均订平台不公开，拉不到：
 * 导入的书首订列留 0，首订中位数与全职判断仍需自己查，软件不替你下结论。
 *
 * 榜单动向（↑↓NEW）靠两次拉取的名次快照比对；首次拉取无历史，不标动向。
 * 进面板有 Key 后自动拉取当前平台首个榜单（通常即月票榜），无需手动点。
 */
export function DsImportPanel({ projectId, projectTags = [], existingKeys, canEdit, onImported }: Props) {
  const [key, setKey] = useState(() => readDsKey())
  const [keyDraft, setKeyDraft] = useState('')
  const [source, setSource] = useState<string>(DS_SOURCES[0].key)
  const [boards, setBoards] = useState<DsBoard[]>([])
  const [board, setBoard] = useState('')
  const [channel, setChannel] = useState('')
  const [viewed, setViewed] = useState<RowView[]>([])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [auto, setAuto] = useState(false)
  /** 「高级」：自动刷新这类耗额度、平时不用的开关收进去，不占主操作排 */
  const [advOpen, setAdvOpen] = useState(false)

  /** 上次拉取的名次快照（sourceBookId → position），比对升降用 */
  const prevRank = useRef<Map<string, number>>(new Map())
  const busyRef = useRef(false)

  const saveKey = () => {
    const v = keyDraft.trim()
    if (!v) return
    writeDsKey(v)
    setKey(v)
    setKeyDraft('')
    setErr('')
    setMsg('Key 已记住，下次打开不用重填。')
  }

  /** 拉取某榜单某频道条目（显式传参，不依赖 state，供自动 / 手动复用） */
  const pullEntries = async (src: string, b: string, ch: string, reset = false) => {
    if (!b || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setErr('')
    setMsg('')
    if (reset) prevRank.current = new Map()
    try {
      const list = await dsBoardEntries(src, b, key, ch || undefined)
      const prev = prevRank.current
      const next = new Map<string, number>()
      const rows: RowView[] = list.map((bk) => {
        const id = bk.sourceBookId || bk.title
        if (bk.position) next.set(id, bk.position)
        const d = diffRank(prev.get(id), bk.position)
        let kind: MoveKind = ''
        let delta = 0
        if (d) {
          kind = d.kind
          delta = d.delta
        } else if (prev.size > 0 && !prev.has(id) && bk.position) {
          // 刷新后新出现在榜上的书：标 NEW（首拉 prev 为空，不标）
          kind = 'new'
          delta = 0
        }
        return { book: bk, kind, delta }
      })
      prevRank.current = next
      setViewed(rows)
      setPicked(new Set(list.map((bk) => bk.sourceBookId).filter(Boolean)))
      setLastUpdated(new Date())
      if (!list.length) setMsg('这一页没有条目。')
    } catch (e) {
      setErr(e instanceof DsError ? e.message : '拉取失败，请重试')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  /** 取某平台榜单板，自动选第一个并拉取；切平台也走这里 */
  const bootstrap = async (src: string) => {
    if (!key || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setErr('')
    setMsg('')
    setViewed([])
    prevRank.current = new Map()
    try {
      const list = await dsBoards(src, key)
      setBoards(list)
      const first = list[0]
      if (!first) {
        setBoard('')
        setChannel('')
        setErr('这个源暂时没有可用榜单。')
        return
      }
      const ch = first.defaultChannel || first.channels[0]?.channel || ''
      setBoard(first.board)
      setChannel(ch)
      busyRef.current = false // 取榜已完成，交还给 pullEntries，别被重复点击守卫拦下
      await pullEntries(src, first.board, ch, true)
    } catch (e) {
      setErr(e instanceof DsError ? e.message : '取榜单失败，请重试')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  /** 有 Key 后自动进入当前平台首个榜单（通常即月票榜） */
  useEffect(() => {
    if (key) void bootstrap(source)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  /** 可选定时自动刷新（默认关，耗额度）：每 15 分钟重拉当前榜 */
  useEffect(() => {
    if (!auto || !board) return
    const t = setInterval(() => void pullEntries(source, board, channel), 15 * 60 * 1000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, board, channel, source, key])

  /** 切平台：自动重新取榜并拉首个 */
  const pickSource = (v: string) => {
    if (v === source) return
    setSource(v)
    void bootstrap(v)
  }

  /** 切榜单：重置名次快照，自动拉新榜默认频道 */
  const pickBoard = (bKey: string) => {
    const b = boards.find((x) => x.board === bKey)
    const ch = b?.defaultChannel || b?.channels[0]?.channel || ''
    setBoard(bKey)
    setChannel(ch)
    prevRank.current = new Map()
    setViewed([])
    void pullEntries(source, bKey, ch, true)
  }

  /** 切频道 / 男女频：重置快照，自动拉 */
  const pickChannel = (cKey: string) => {
    setChannel(cKey)
    prevRank.current = new Map()
    setViewed([])
    void pullEntries(source, board, cKey, true)
  }

  const currentBoard = boards.find((b) => b.board === board)

  /** 当前榜的全部频道原样平铺 */
  const channels = currentBoard?.channels ?? []
  /** 仅七猫 / 纵横 / 17K 在频道里带顶层 male/female，做成独立男女频切换按钮 */
  const hasGender = channels.some((c) => c.channel === 'male') && channels.some((c) => c.channel === 'female')
  const gender = channel === 'female' ? 'female' : 'male'
  /** 分类下拉只放题材，剔除顶层 male/female；男频只留 male- 或 male_ 前缀项，女频反之 */
  const catChannels = channels.filter((c) => {
    if (c.channel === 'male' || c.channel === 'female') return false
    if (!hasGender) return true
    return gender === 'male' ? /^male[-_]/.test(c.channel) : /^female[-_]/.test(c.channel)
  })
  /** 分类下拉当前值：命中题材用它，否则留空，不把 male/female 本身当分类选中 */
  const catActive = catChannels.some((c) => c.channel === channel) ? channel : ''

  /** 独立男频 / 女频切换：重置快照，按性别重拉 */
  const pickGender = (g: 'male' | 'female') => {
    setChannel(g)
    prevRank.current = new Map()
    setViewed([])
    void pullEntries(source, board, g, true)
  }

  const toggle = (id: string) => {
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const rows = useMemo(
    () =>
      viewed
        .filter(({ book: b }) => b.sourceBookId && picked.has(b.sourceBookId))
        .filter(({ book: b }) => {
          const k = benchKey(b.title, b.source)
          return !!k && !existingKeys.has(k)
        }),
    [viewed, picked, existingKeys],
  )

  /** 用当前这份榜单算两项采样：前 50 同题材几本、头部平均字数 */
  const saveSample = async () => {
    if (!canEdit) {
      toast('当前身份只读，不能写采样', 'error')
      return
    }
    if (!viewed.length) {
      toast('先拉一份榜单，才有东西可算', 'error')
      return
    }
    const r = sampleFromBoard(
      viewed.map((v) => v.book),
      projectTags,
    )
    // 近 90 天新书数接口拿不到上架时间，只能手填：这里保留上一次手填的值，不清零
    const prev = latestSignal(await db.signals.where('projectId').equals(projectId).toArray())
    const v = {
      sameGenreInTop50: r.sameGenreInTop50,
      topAvgWords: r.topAvgWords,
      newInRank90d: prev?.newInRank90d ?? 0,
    }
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
        `已采样：前 ${r.sampled} 名里同题材 ${r.sameGenreInTop50} 本 · 平均 ${r.topAvgWords} 万字`,
        'ok',
      )
    } catch {
      toast('采样写入失败，请重试', 'error')
    }
  }

  const importRows = async () => {
    if (!rows.length || !canEdit) return
    const nowTs = now()
    const payload: BenchmarkRow[] = rows.map(({ book: b, kind }) => ({
      projectId,
      title: b.title,
      author: b.author,
      words: clampW(b.words),
      status: dsStatusZh(b.status).zh || '连载',
      favorites: 0,
      firstOrder: 0,
      dailyWords: 0,
      chapterWords: 0,
      rating: 0,
      tags: b.tags,
      blurb: b.synopsis,
      opening: '',
      pitchClash: false,
      cover: b.cover || '',
      rank: b.position,
      movement: kind || '',
      source: b.source,
      sourceBookId: b.sourceBookId,
      board,
      hot: b.hot || '',
      createdAt: nowTs,
      updatedAt: nowTs,
    }))
    try {
      await db.benchmarks.bulkAdd(payload)
    } catch {
      toast('导入失败，请重试', 'error')
      return
    }
    onImported?.(payload.length)
    // 不清空列表：刚导入的这几本就地标成「已在库」，想接着勾别的不用重拉一遍。
    setPicked(new Set())
    setMsg(`已导入 ${payload.length} 本，刚导入的已标「已在库」；继续勾别的就行，不会重复导入。`)
    toast(`从榜单导入 ${payload.length} 本`, 'ok')
  }

  return (
    <div className="space-y-3">
      {/* 口径说明上移到页面的 Tab 旁：页头 / 空态 / 怎么用 原来各写一遍，同一句四份 */}
      {!key ? (
        <div className="space-y-2">
          <Field label="DaoSearch API Key" hint="在 daosearch.io 账户页创建，本机记住，不进备份、不随书同步">
            <Input
              type="password"
              value={keyDraft}
              autoComplete="off"
              placeholder="粘贴你的 Key"
              onChange={(e) => setKeyDraft(e.target.value)}
            />
          </Field>
          <Btn variant="primary" disabled={!keyDraft.trim() || busy} onClick={saveKey}>
            保存 Key
          </Btn>
          <div className="text-small text-ink-soft/85">
            没有 Key？到 daosearch.io 注册，新账号每天送 2000 单位额度；网页版无法直连（对方禁跨域），需用桌面版。
          </div>
        </div>
      ) : (
        <>
          {/* 平台图标条：跟官网一样带 logo，点选即自动拉该平台首个榜 */}
          <div className="flex flex-wrap gap-1.5">
            {DS_SOURCES.map((s) => {
              const active = s.key === source
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => pickSource(s.key)}
                  disabled={busy}
                  className={`min-h-7 flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1.5 text-small transition-colors ${
                    active
                      ? 'border-warn-dot bg-warn-bg-strong text-warn-ink'
                      : 'border-line bg-paper text-ink-soft hover:bg-paper-deep'
                  }`}
                >
                  <SourceLogo source={s.key} size={16} />
                  <span>{s.zh}</span>
                </button>
              )
            })}
          </div>

          {boards.length > 0 && (
            <div className="flex flex-wrap items-end gap-3">
              {hasGender && (
                <div className="flex overflow-hidden rounded-md border border-line">
                  {(['male', 'female'] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => pickGender(g)}
                      disabled={busy}
                      className={`min-h-7 px-3 py-1.5 text-small transition-colors ${
                        gender === g
                          ? 'bg-warn-bg-strong text-warn-ink'
                          : 'bg-paper text-ink-soft hover:bg-paper-deep'
                      }`}
                    >
                      {g === 'male' ? '男频' : '女频'}
                    </button>
                  ))}
                </div>
              )}
              <Field label="榜单" className="min-w-[10rem] flex-none">
                <Select value={board} onChange={(e) => pickBoard(e.target.value)}>
                  <option value="">选一个榜</option>
                  {boards.map((b) => (
                    <option key={b.board} value={b.board}>
                      {boardCn(b.board, b.zh)}
                    </option>
                  ))}
                </Select>
              </Field>
              {catChannels.length > 0 && (
                <Field label="全部分类" className="min-w-[10rem] flex-none">
                  <Select value={catActive} onChange={(e) => pickChannel(e.target.value)}>
                    {catChannels.map((c) => (
                      <option key={c.channel} value={c.channel}>
                        {channelCn(c.channel, c.zh)}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
            </div>
          )}

          {board && (
            <div className="flex flex-wrap items-center gap-3">
              <Btn variant="primary" onClick={() => void pullEntries(source, board, channel)} disabled={busy}>
                {busy ? '拉取…' : viewed.length ? '刷新' : '拉取'}
              </Btn>
              <Btn
                size="sm"
                variant="ghost"
                onClick={() => setAdvOpen((v) => !v)}
                aria-expanded={advOpen}
                title="自动刷新这类耗额度的开关"
              >
                高级 {advOpen ? '▾' : '▸'}
              </Btn>
              {lastUpdated && (
                <span className="text-small tabular-nums text-ink-soft/85" title="跨天也看得出来是哪一次取的榜">
                  数据更新于 {fmtMMDDHHMM(lastUpdated)}
                </span>
              )}
            </div>
          )}
          {board && advOpen && (
            <div className="rounded-md border border-line/70 bg-paper/60 px-3 py-2">
              <label className="flex items-center gap-1.5 text-small text-ink-soft">
                <Switch checked={auto} onChange={setAuto} label="每 15 分钟自动刷新" />
                每 15 分钟自动刷新
              </label>
              <p className="mt-1 text-small leading-relaxed text-ink-soft/85">
                会消耗 API 额度，只在长时间挂着盯榜时开；默认关闭，手动刷新为主。
              </p>
            </div>
          )}

          {viewed.length > 0 && (
            <div className="thin-scroll max-h-96 space-y-2 overflow-y-auto pr-1">
              {viewed.map(({ book: b, kind, delta }) => {
                const dup = !benchKey(b.title, b.source) || existingKeys.has(benchKey(b.title, b.source))
                return (
                  <label
                    key={b.sourceBookId || b.title}
                    className={`flex cursor-pointer items-center gap-3 rounded-lg border border-line/70 bg-paper/70 px-3 py-2.5 transition-colors hover:bg-paper-deep/60 ${dup ? 'opacity-50' : ''}`}
                  >
                    <Checkbox
                      size="sm"
                      checked={!dup && picked.has(b.sourceBookId)}
                      disabled={dup || !b.sourceBookId}
                      onChange={() => toggle(b.sourceBookId)}
                    />
                    <CoverThumb cover={b.cover} title={b.title} />
                    <RankMedal rank={b.position} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="font-sans text-h2 font-semibold leading-snug text-ink">
                          {b.title}
                        </span>
                        <MovementBadge kind={kind} delta={delta} />
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-small text-ink-soft">
                        <span>{b.author || '佚名'}</span>
                        {b.words > 0 && <span className="tabular-nums">{b.words} 万字</span>}
                        <span>{dsStatusZh(b.status).zh || '连载'}</span>
                        {b.hot && <span className="text-accent">{b.hot}</span>}
                      </div>
                      {b.synopsis && (
                        <p className="mt-1 line-clamp-2 text-small leading-relaxed text-ink-soft/85">{b.synopsis}</p>
                      )}
                      {(b.tags ?? []).length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {b.tags.map((t) => (
                            <Chip key={t}>{t}</Chip>
                          ))}
                        </div>
                      )}
                    </div>
                    {dup && <span className="shrink-0 text-small text-ink-soft/85">已在库</span>}
                  </label>
                )
              })}
            </div>
          )}

          {viewed.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <Btn variant="primary" onClick={importRows} disabled={!rows.length || busy || !canEdit}>
                导入选中（{rows.length}）
              </Btn>
              <Btn
                size="sm"
                variant="outline"
                onClick={() => void saveSample()}
                disabled={busy || !canEdit}
                title="把前 50 名的同题材本数与平均字数写进「同质化与题材信号」；近 90 天新书数还得手填"
              >
                用当前榜单算采样
              </Btn>
              <span className="text-small text-ink-soft/85">
                {canEdit ? '已在库里的自动跳过，不会重复导入。' : '当前身份只读，可看榜但不能导入。'}
              </span>
            </div>
          )}
        </>
      )}

      {err && <div className="rounded-md border border-danger-line bg-danger-bg px-2.5 py-1.5 text-small text-danger-ink">{err}</div>}
      {msg && !err && <div className="text-small text-ink-soft">{msg}</div>}
    </div>
  )
}
