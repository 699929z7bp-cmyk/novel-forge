import { useMemo, useState } from 'react'
import { db, now } from '../db/db'
import type { BenchmarkRow } from '../db/types'
import { Btn, Checkbox, Field, Input, Select } from './ui'
import { toast } from '../lib/toast'
import {
  DS_SOURCES,
  DsError,
  dsBoardEntries,
  dsBoards,
  readDsKey,
  writeDsKey,
  type DsBoard,
  type DsBook,
} from '../lib/daosearch'

/** 字数夹到合法区间（万字），非法不静默归零 */
const clampW = (n: number) => Math.min(2000, Math.max(0, Number.isFinite(n) ? Math.round(n) : 0))

interface Props {
  projectId: number
  /** 库里已有书名（小写去空格），导入时跳过，避免重复 */
  existingTitles: Set<string>
  onImported: (n: number) => void
}

/**
 * 从 DaoSearch 拉公开热度榜，勾选后导入对标表。
 *
 * 只取月票 / 读者数 / 收藏等热度，首订 / 均订平台不公开，拉不到：
 * 导入的书首订列留 0，首订中位数与全职判断仍需自己查，软件不替你下结论。
 */
export function DsImportPanel({ projectId, existingTitles, onImported }: Props) {
  const [key, setKey] = useState(() => readDsKey())
  const [keyDraft, setKeyDraft] = useState('')
  const [source, setSource] = useState<string>(DS_SOURCES[0].key)
  const [boards, setBoards] = useState<DsBoard[]>([])
  const [board, setBoard] = useState('')
  const [entries, setEntries] = useState<DsBook[]>([])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')

  const saveKey = () => {
    const v = keyDraft.trim()
    if (!v) return
    writeDsKey(v)
    setKey(v)
    setKeyDraft('')
    setErr('')
    setMsg('Key 已存本次会话，关窗口需重填。')
  }

  const loadBoards = async () => {
    setBusy(true)
    setErr('')
    setMsg('')
    setBoards([])
    setBoard('')
    setEntries([])
    try {
      const list = await dsBoards(source, key)
      setBoards(list)
      if (!list.length) setErr('这个源暂时没有可用榜单。')
    } catch (e) {
      setErr(e instanceof DsError ? e.message : '取榜单失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  const loadEntries = async () => {
    if (!board) return
    setBusy(true)
    setErr('')
    setMsg('')
    try {
      const list = await dsBoardEntries(source, board, key)
      setEntries(list)
      setPicked(new Set(list.map((b) => b.sourceBookId).filter(Boolean)))
      if (!list.length) setMsg('这一页没有条目。')
    } catch (e) {
      setErr(e instanceof DsError ? e.message : '拉取失败，请重试')
    } finally {
      setBusy(false)
    }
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
      entries
        .filter((b) => b.sourceBookId && picked.has(b.sourceBookId))
        .filter((b) => !existingTitles.has(b.title.replace(/\s+/g, '').toLowerCase())),
    [entries, picked, existingTitles],
  )

  const importRows = async () => {
    if (!rows.length) return
    const nowTs = now()
    const payload: BenchmarkRow[] = rows.map((b) => ({
      projectId,
      title: b.title,
      author: b.author,
      words: clampW(b.words),
      status: b.status === 'completed' ? '完结' : '连载',
      favorites: 0,
      firstOrder: 0,
      dailyWords: 0,
      chapterWords: 0,
      rating: 0,
      tags: b.tags,
      blurb: b.synopsis,
      opening: '',
      pitchClash: false,
      createdAt: nowTs,
      updatedAt: nowTs,
    }))
    try {
      await db.benchmarks.bulkAdd(payload)
    } catch {
      toast('导入失败，请重试', 'error')
      return
    }
    onImported(payload.length)
    setEntries([])
    setPicked(new Set())
    setMsg(`已导入 ${payload.length} 本。热度榜只反映当下人气，首订、均订需自己另查。`)
    toast(`从榜单导入 ${payload.length} 本`, 'ok')
  }

  return (
    <div className="space-y-3">
      <div className="rounded-md border border-amber-200/70 bg-amber-50/60 px-3 py-2 text-xs leading-relaxed text-amber-900">
        只取月票 / 读者数 / 收藏等公开热度；首订、均订平台不公开，这里拉不到。
      </div>

      {!key ? (
        <div className="space-y-2">
          <Field label="DaoSearch API Key" hint="在 daosearch.io 账户页创建，只存本次会话，不进备份">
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
          <div className="text-xs text-ink-soft/85">
            没有 Key？到 daosearch.io 注册，新账号每天送 2000 单位额度；网页版无法直连（对方禁跨域），需用桌面版。
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="平台">
              <Select value={source} onChange={(e) => setSource(e.target.value)}>
                {DS_SOURCES.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.zh}
                  </option>
                ))}
              </Select>
            </Field>
            <Btn onClick={loadBoards} disabled={busy}>
              {busy && !boards.length ? '取榜单…' : '取榜单'}
            </Btn>
            {boards.length > 0 && (
              <Field label="榜单">
                <Select value={board} onChange={(e) => setBoard(e.target.value)}>
                  <option value="">选一个榜</option>
                  {boards.map((b) => (
                    <option key={b.board} value={b.board}>
                      {b.zh}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {board && (
              <Btn variant="primary" onClick={loadEntries} disabled={busy}>
                {busy ? '拉取…' : '拉取'}
              </Btn>
            )}
          </div>

          {entries.length > 0 && (
            <div className="thin-scroll max-h-72 overflow-y-auto rounded-md border border-line">
              <table className="w-full border-collapse text-xs">
                <thead className="sticky top-0 bg-paper/90">
                  <tr>
                    <th className="w-8 px-2 py-1.5"></th>
                    <th className="w-10 px-2 py-1.5 text-right font-medium text-ink-soft">#</th>
                    <th className="px-2 py-1.5 text-left font-medium text-ink-soft">书名</th>
                    <th className="px-2 py-1.5 text-left font-medium text-ink-soft">作者</th>
                    <th className="w-16 px-2 py-1.5 text-right font-medium text-ink-soft">万字</th>
                    <th className="w-14 px-2 py-1.5 text-left font-medium text-ink-soft">状态</th>
                    <th className="w-24 px-2 py-1.5 text-left font-medium text-ink-soft">热度</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((b) => {
                    const dup = existingTitles.has(b.title.replace(/\s+/g, '').toLowerCase())
                    return (
                      <tr key={b.sourceBookId || b.title} className={`border-t border-line/60${dup ? " opacity-50" : ""}`}>
                        <td className="px-2 py-1.5">
                          <Checkbox
                            size="sm"
                            checked={!dup && picked.has(b.sourceBookId)}
                            disabled={dup || !b.sourceBookId}
                            onChange={() => toggle(b.sourceBookId)}
                          />
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-ink-soft/85">
                          {b.position ? (
                            <span className={b.position <= 3 ? "font-semibold text-accent" : ""}>#{b.position}</span>
                          ) : "—"}
                        </td>
                        <td className="px-2 py-1.5">
                          {b.title}
                          {dup && <span className="ml-1 text-ink-soft/70">（已在库）</span>}
                        </td>
                        <td className="px-2 py-1.5 text-ink-soft">{b.author}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{b.words || '—'}</td>
                        <td className="px-2 py-1.5 text-ink-soft">{b.status === 'completed' ? '完结' : '连载'}</td>
                        <td className="px-2 py-1.5 text-ink-soft">{b.hot || '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {entries.length > 0 && (
            <div className="flex items-center gap-3">
              <Btn variant="primary" onClick={importRows} disabled={!rows.length || busy}>
                导入选中（{rows.length}）
              </Btn>
              <span className="text-xs text-ink-soft/85">已在库里的自动跳过，不会重复导入。</span>
            </div>
          )}
        </>
      )}

      {err && <div className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-700">{err}</div>}
      {msg && !err && <div className="text-xs text-ink-soft">{msg}</div>}
    </div>
  )
}
