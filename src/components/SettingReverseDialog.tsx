import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import { Dialog } from './Dialog'
import { Btn, EmptyHint, Input, Select } from './ui'
import { aiChat, aiHealth } from '../lib/ai'
import { toast } from '../lib/toast'
import { useApp } from '../store/app'
import {
  REVERSE_PICK_TYPES,
  extractCandidates,
  parseReverseDrafts,
  reverseMessages,
  type ReverseCandidate,
  type ReverseType,
} from '../lib/settingReverse'

/**
 * 「从正文反推设定」对话框（第 11 批 #16）。
 *
 * 流程只有一条，中间不藏分支：
 *   扫描正文 → 出候选（名字 / 类型 / 出现次数 / 首现章 / 依据句）→ 人勾选、改类型、写定义
 *   → 明确点「加入名词表 N 条」才写库。
 *
 * 三条不做：
 *   - 不自动写库：预览过、勾选过才写；
 *   - 不写正文、不改已有条目：跟已登记的撞名（含别名）在扫描阶段就被剔掉；
 *   - 不假装「AI 一定在」：AI 没开也能用，定义可以留空，落库时 note 里写明「待确认」。
 */
interface Row extends ReverseCandidate {
  definition: string
  picked: boolean
}

export function SettingReverseDialog({ projectId, onClose }: { projectId: number; onClose: () => void }) {
  const chapters = useLiveQuery(
    () => db.chapters.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const terms = useLiveQuery(() => db.terms.where('projectId').equals(projectId).toArray(), [projectId])
  const factions = useLiveQuery(() => db.factions.where('projectId').equals(projectId).toArray(), [projectId])
  const chars = useLiveQuery(() => db.characters.where('projectId').equals(projectId).toArray(), [projectId])
  const gfs = useLiveQuery(() => db.goldenFingers.where('projectId').equals(projectId).toArray(), [projectId])
  const ai = useApp((s) => s.ai)

  const [rows, setRows] = useState<Row[] | null>(null)
  const [aiBusy, setAiBusy] = useState(false)

  /** 已知名字：名词（正名+别名）、势力、人物（正名+别名）、金手指 */
  const known = useMemo(() => {
    const out: string[] = []
    for (const t of terms ?? []) {
      out.push(t.name, ...(t.aliases ?? []))
    }
    for (const f of factions ?? []) out.push(f.name)
    for (const c of chars ?? []) {
      out.push(c.name, ...(c.aliases ?? []))
    }
    for (const g of gfs ?? []) out.push(g.name)
    return out.map((s) => String(s ?? '').trim()).filter(Boolean)
  }, [terms, factions, chars, gfs])

  /* 扫描：先让「正在扫」这一帧画出来，再跑同步抽取（三百万字也就一两秒） */
  useEffect(() => {
    if (!chapters || !terms) return
    let on = true
    setRows(null)
    const timer = window.setTimeout(() => {
      const found = extractCandidates(
        chapters.map((c) => ({ index: c.index, content: c.content })),
        { known, minCount: 3, limit: 20 },
      )
      if (!on) return
      // 组织类（宗门 / 世家 / 商会…）默认不勾：它们在名词表里已经不能新建，
      // 勾上再加进去只会立刻变成一条「旧类型」。这里只提示，让作者去势力栏建。
      setRows(found.map((c) => ({ ...c, definition: '', picked: c.type !== '组织' })))
    }, 16)
    return () => {
      on = false
      window.clearTimeout(timer)
    }
    // 只在第一次进对话框时扫一遍：改个勾选不该重扫全书
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapters != null, terms != null])

  const picked = rows?.filter((r) => r.picked) ?? []
  const wordCount = useMemo(
    () => (chapters ?? []).reduce((n, c) => n + (c.content ?? '').length, 0),
    [chapters],
  )

  const patch = (name: string, next: Partial<Row>) =>
    setRows((prev) => (prev ? prev.map((r) => (r.name === name ? { ...r, ...next } : r)) : prev))

  /** AI 只补「定义」这一列：名字、类型、次数都是正文算出来的，不让模型改 */
  const draftWithAi = async () => {
    const list = picked
    if (!list.length) return
    const excerpts = [...(chapters ?? [])]
      .sort((a, b) => a.index - b.index)
      .map((c) => `【第 ${c.index} 章】${(c.content ?? '').slice(0, 600)}`)
      .join('\n')
    setAiBusy(true)
    try {
      const raw = await aiChat(ai, reverseMessages(list.map((r) => r.name), excerpts, known), {
        maxTokens: Math.min(1800, 200 + list.length * 90),
        timeoutMs: 90000,
      })
      const drafts = parseReverseDrafts(
        raw,
        list.map((r) => r.name),
      )
      if (!drafts.length) {
        toast('AI 没返回可用的定义，可以自己写，或再试一次', 'error')
        return
      }
      setRows((prev) =>
        prev
          ? prev.map((r) => {
              const d = drafts.find((x) => x.name === r.name)
              return d ? { ...r, definition: d.definition, type: d.type } : r
            })
          : prev,
      )
      toast(`AI 写了 ${drafts.length} 条定义，落库前先看一眼`, 'ok')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'AI 请求失败', 'error')
    } finally {
      setAiBusy(false)
    }
  }

  const apply = async () => {
    const list = picked
    if (!list.length) return
    const t = now()
    // 落库前再撞一次：对话框开着的时候别人可能刚加过同名
    const exists = new Set((terms ?? []).map((x) => x.name.trim()))
    const orgs = list.filter((r) => r.type === '组织').length
    const todo = list.filter((r) => r.type !== '组织' && !exists.has(r.name))
    if (!todo.length) {
      toast(
        orgs
          ? `${orgs} 条是组织类：请到「势力」栏建，名词表不再收组织`
          : '这些名字都已经在名词表里了',
        'info',
      )
      return
    }
    await db.transaction('rw', db.terms, async () => {
      for (const r of todo) {
        await db.terms.add({
          projectId,
          name: r.name,
          type: r.type,
          aliases: [],
          definition: r.definition.trim(),
          note: `正文反推 · 待确认（首现第 ${r.firstIndex} 章，共 ${r.count} 次）`,
          revealVolume: null,
          createdAt: t,
          updatedAt: t,
        } as never)
      }
    })
    toast(
      `已加入名词表 ${todo.length} 条，定义还是草案 —— 在名词表里补完再当已定` +
        (orgs ? `；另有 ${orgs} 条组织类请到「势力」栏建` : ''),
      'ok',
    )
    onClose()
  }

  const aiReady = aiHealth(ai).ok

  return (
    <Dialog
      label="从正文反推设定"
      dismissOnScrim={false}
      panelClassName="w-full max-w-3xl rounded-2xl border border-line bg-surface p-4 shadow-xl"
      onClose={onClose}
    >
      <div data-testid="nf-reverse-dialog">
        <h2 className="text-sm font-semibold text-ink">从正文反推设定 · 名词表</h2>
        <p className="mt-1.5 text-small leading-relaxed text-ink-soft">
          扫一遍正文，把「反复出现、但名词表里没有」的专名挑出来。只认带后缀的专名（宗 / 门 / 丹 / 山…）和引号里的词，
          出现 3 次以上才提。已登记的名字（含别名、势力、人物、金手指）不再出现。
          {chapters && (
            <>
              {' '}
              本次扫了 <strong className="text-ink">{chapters.length}</strong> 章 ·{' '}
              <strong className="text-ink">{Math.round(wordCount / 1000)}</strong> 千字。
            </>
          )}
        </p>

        {rows == null ? (
          <p className="mt-3 rounded-lg border border-dashed border-line px-3 py-6 text-center text-small text-ink-soft">
            正在扫正文…
          </p>
        ) : rows.length === 0 ? (
          <div className="mt-3" data-testid="nf-reverse-empty">
            <EmptyHint>
              没有可反推的名字：要么名词表已经很全，要么正文里还没有出现 3 次以上的新专名。
            </EmptyHint>
          </div>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-small text-ink-soft">
              <span data-testid="nf-reverse-count">
                找到 <strong className="text-ink">{rows.length}</strong> 条候选，已勾 <strong className="text-ink">{picked.length}</strong> 条
              </span>
              <button
                type="button"
                onClick={() => setRows((prev) => (prev ? prev.map((r) => ({ ...r, picked: picked.length !== prev.length })) : prev))}
                className="min-h-7 rounded border border-line px-2 py-0.5 text-small text-ink-soft hover:border-ink-soft/60 hover:text-ink"
              >
                {picked.length === rows.length ? '全不选' : '全选'}
              </button>
              {aiReady ? (
                <button
                  type="button"
                  data-testid="nf-reverse-ai"
                  disabled={aiBusy || picked.length === 0}
                  onClick={() => void draftWithAi()}
                  className="min-h-7 rounded border border-brand/45 px-2 py-0.5 text-small text-brand hover:bg-brand/8 disabled:opacity-50"
                >
                  {aiBusy ? 'AI 写着…' : `让 AI 写定义（${picked.length} 条）`}
                </button>
              ) : (
                <span className="text-micro text-ink-soft/85">AI 未开启：定义可以先空着，落库后在名词表里补。</span>
              )}
            </div>

            <div className="mt-2 max-h-[46vh] overflow-auto rounded-lg border border-line">
              <table className="w-full border-collapse text-small">
                <thead className="sticky top-0 bg-paper/95 text-micro text-ink-soft">
                  <tr>
                    <th className="w-8 px-2 py-1.5 text-left">选</th>
                    <th className="px-2 py-1.5 text-left">名字</th>
                    <th className="w-24 px-2 py-1.5 text-left">类型</th>
                    <th className="w-14 px-2 py-1.5 text-right">次数</th>
                    <th className="w-16 px-2 py-1.5 text-right">首现</th>
                    <th className="px-2 py-1.5 text-left">定义（可空）</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.name} data-testid="nf-reverse-row" className="border-t border-line/70 align-top">
                      <td className="px-2 py-1.5">
                        <input
                          type="checkbox"
                          data-testid="nf-reverse-pick"
                          checked={r.picked}
                          disabled={r.type === '组织'}
                          aria-label={`选择 ${r.name}`}
                          title={r.type === '组织' ? '组织类请到「势力」栏建' : undefined}
                          onChange={(e) => patch(r.name, { picked: e.target.checked })}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="font-medium text-ink">{r.name}</div>
                        {r.quote && <div className="mt-0.5 text-micro leading-relaxed text-ink-soft/85">「{r.quote}」</div>}
                      </td>
                      <td className="px-2 py-1.5">
                        {r.type === '组织' ? (
                          <span
                            data-testid="nf-reverse-org"
                            className="inline-block text-micro leading-relaxed text-ink-soft"
                            title="名词表不再收组织：宗门、家族、官府只在「势力」栏建一条"
                          >
                            组织 · 去势力栏
                          </span>
                        ) : (
                          <Select
                            value={r.type}
                            aria-label={`${r.name} 的类型`}
                            data-testid="nf-reverse-type"
                            className="h-7 py-0 text-small"
                            onChange={(e) => patch(r.name, { type: e.target.value as ReverseType })}
                          >
                            {REVERSE_PICK_TYPES.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </Select>
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-ink-soft">{r.count}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-ink-soft">第 {r.firstIndex} 章</td>
                      <td className="px-2 py-1.5">
                        <Input
                          value={r.definition}
                          data-testid="nf-reverse-def"
                          aria-label={`${r.name} 的定义`}
                          placeholder="一句话：它是什么、书里用来干什么"
                          onChange={(e) => patch(r.name, { definition: e.target.value })}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-micro leading-relaxed text-ink-soft/85">
            落库时 note 会写「正文反推 · 待确认」，定义空着的会在自检里被点出来 —— 这不是报错，是待办。
          </span>
          <span className="flex items-center gap-2">
            <Btn size="sm" variant="ghost" onClick={onClose}>
              取消
            </Btn>
            <Btn
              size="sm"
              data-testid="nf-reverse-apply"
              disabled={picked.length === 0}
              onClick={() => void apply()}
            >
              加入名词表 {picked.length} 条
            </Btn>
          </span>
        </div>
      </div>
    </Dialog>
  )
}
