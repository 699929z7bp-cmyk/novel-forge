import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import { Dialog } from './Dialog'
import { Btn, EmptyHint, Select } from './ui'
import { toast } from '../lib/toast'
import { CHARACTER_ROLES } from '../lib/options'
import { EVIDENCE_LABEL, extractCharacterCandidates, type CharacterCandidate } from '../lib/characterReverse'

/**
 * 「从正文反推人物」对话框（B10 / C-P1-8）。
 *
 * 流程只有一条：扫正文 → 出候选（名字 / 证据 / 次数 / 首现章 / 依据句）→ 人勾选、改功能位
 * → 明确点「建 N 个人物」才写库。功能位默认「助力者」（最常见、也最容易改），
 * 计划首出场章直接填实测首现章 —— 人已经在正文里出现过，这就是事实。
 *
 * 三条不做：
 *   - 不自动写库：预览过、勾选过才写；
 *   - 不改已有条目：跟已登记的名字（含别名）撞了在扫描阶段就剔掉；
 *   - 不替你编三件套：新建的人只有名字 / 功能位 / 首现章，其余留空，档案区会自己标「缺几项」。
 */
interface Row extends CharacterCandidate {
  picked: boolean
  role: string
}

const SCOPES = [
  { key: 'all', label: '全书' },
  { key: '10', label: '前 10 章' },
  { key: '30', label: '前 30 章' },
]

export function CharacterReverseDialog({
  projectId,
  onClose,
}: {
  projectId: number
  onClose: () => void
}) {
  const chapters = useLiveQuery(
    () => db.chapters.where('projectId').equals(projectId).toArray(),
    [projectId],
  )
  const chars = useLiveQuery(() => db.characters.where('projectId').equals(projectId).toArray(), [projectId])
  const terms = useLiveQuery(() => db.terms.where('projectId').equals(projectId).toArray(), [projectId])
  const factions = useLiveQuery(() => db.factions.where('projectId').equals(projectId).toArray(), [projectId])
  const gfs = useLiveQuery(() => db.goldenFingers.where('projectId').equals(projectId).toArray(), [projectId])

  const [scope, setScope] = useState('all')
  const [rows, setRows] = useState<Row[] | null>(null)

  /** 已知名字：人物（正名+别名）、名词、势力、金手指 —— 和设定页反推一个口径 */
  const known = useMemo(() => {
    const out: string[] = []
    for (const c of chars ?? []) out.push(c.name, ...(c.aliases ?? []))
    for (const t of terms ?? []) out.push(t.name, ...(t.aliases ?? []))
    for (const f of factions ?? []) out.push(f.name)
    for (const g of gfs ?? []) out.push(g.name)
    return out.map((s) => String(s ?? '').trim()).filter(Boolean)
  }, [chars, terms, factions, gfs])

  /** 这次要扫的章（按范围裁） */
  const scanned = useMemo(() => {
    const all = [...(chapters ?? [])].sort((a, b) => a.index - b.index)
    return scope === 'all' ? all : all.slice(0, Number(scope))
  }, [chapters, scope])

  /* 扫描：先让「正在扫」这一帧画出来，再跑同步抽取 */
  useEffect(() => {
    if (!chapters) return
    let on = true
    setRows(null)
    const timer = window.setTimeout(() => {
      const found = extractCharacterCandidates(
        scanned.map((c) => ({ index: c.index, content: c.content })),
        { known, minCount: 2, limit: 24 },
      )
      if (!on) return
      setRows(found.map((c) => ({ ...c, picked: true, role: '助力者' })))
    }, 16)
    return () => {
      on = false
      window.clearTimeout(timer)
    }
    // 只跟「章变了 / 范围变了」重扫：改个勾选不该重扫全书
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapters != null, scope])

  const picked = rows?.filter((r) => r.picked) ?? []
  const wordCount = useMemo(() => scanned.reduce((n, c) => n + (c.content ?? '').length, 0), [scanned])

  const patch = (name: string, next: Partial<Row>) =>
    setRows((prev) => (prev ? prev.map((r) => (r.name === name ? { ...r, ...next } : r)) : prev))

  const apply = async () => {
    const list = picked
    if (!list.length) return
    const t = now()
    // 落库前再撞一次：对话框开着的时候别人可能刚加过同名
    const exists = new Set((chars ?? []).map((x) => (x.name ?? '').trim()).filter(Boolean))
    const todo = list.filter((r) => !exists.has(r.name))
    if (!todo.length) {
      toast('这些名字都已经在人物档案里了', 'info')
      return
    }
    const maxOrder = (chars ?? []).reduce((m, c) => Math.max(m, typeof c.order === 'number' ? c.order : 0), 0)
    await db.transaction('rw', db.characters, async () => {
      let i = 0
      for (const r of todo) {
        i += 1
        await db.characters.add({
          projectId,
          name: r.name,
          aliases: [],
          role: r.role,
          appearance: '',
          personality: '',
          want: '',
          obstacle: '',
          background: '',
          relationCurve: '',
          catchphrase: '',
          keepsake: '',
          faction: '',
          arc: '',
          firstChapter: r.firstIndex,
          order: maxOrder + i,
          createdAt: t,
          updatedAt: t,
        } as never)
      }
    })
    toast(`已建 ${todo.length} 个人物（计划首现章按实测填好），三件套还空着`, 'ok')
    onClose()
  }

  return (
    <Dialog
      label="从正文反推人物"
      dismissOnScrim={false}
      panelClassName="w-full max-w-3xl rounded-2xl border border-line bg-surface p-4 shadow-xl"
      onClose={onClose}
    >
      <div data-testid="nf-char-reverse-dialog">
        <h2 className="text-sm font-semibold text-ink">从正文反推人物 · 人物档案</h2>
        <p className="mt-1.5 text-small leading-relaxed text-ink-soft">
          扫一遍正文，把「反复出现、但档案里没有」的人名挑出来。只认三种证据：姓氏 + 称谓（周岚师兄）、姓氏 +
          动作（周岚说）、引号里的名字（「白七」）；出现 2 次以上才提。已登记的名字（含别名、名词、势力）不再出现。
          {chapters && (
            <>
              {' '}
              本次扫了 <strong className="text-ink">{scanned.length}</strong> 章 ·{' '}
              <strong className="text-ink">{wordCount >= 1000 ? (wordCount / 1000).toFixed(1) : wordCount}</strong>{wordCount >= 1000 ? ' 千字' : ' 字'}。
            </>
          )}
        </p>

        <div className="mt-2 flex flex-wrap items-center gap-2 text-small text-ink-soft">
          <span>扫描范围</span>
          <Select compact aria-label="反推扫描范围" value={scope} onChange={(e) => setScope(e.target.value)}>
            {SCOPES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </Select>
        </div>

        {rows == null ? (
          <p className="mt-3 rounded-lg border border-dashed border-line px-3 py-6 text-center text-small text-ink-soft">
            正在扫正文…
          </p>
        ) : rows.length === 0 ? (
          <div className="mt-3" data-testid="nf-char-reverse-empty">
            <EmptyHint>
              没有可反推的人名：要么档案已经把人写全了，要么这部分正文里还没有出现 2 次以上的新名字。
            </EmptyHint>
          </div>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-small text-ink-soft">
              <span data-testid="nf-char-reverse-count">
                找到 <strong className="text-ink">{rows.length}</strong> 条候选，已勾{' '}
                <strong className="text-ink">{picked.length}</strong> 条
              </span>
              <button
                type="button"
                onClick={() =>
                  setRows((prev) => (prev ? prev.map((r) => ({ ...r, picked: picked.length !== prev.length })) : prev))
                }
                className="min-h-7 rounded border border-line px-2 py-0.5 text-small text-ink-soft hover:border-ink-soft/60 hover:text-ink"
              >
                {picked.length === rows.length ? '全不选' : '全选'}
              </button>
            </div>

            <div className="mt-2 max-h-[460px] overflow-auto rounded-lg border border-line">
              <table className="w-full border-collapse text-small">
                <thead className="sticky top-0 bg-paper/95 text-micro text-ink-soft">
                  <tr>
                    <th className="w-8 px-2 py-1.5 text-left">选</th>
                    <th className="px-2 py-1.5 text-left">名字</th>
                    <th className="w-28 px-2 py-1.5 text-left">证据</th>
                    <th className="w-28 px-2 py-1.5 text-left">功能位</th>
                    <th className="w-14 px-2 py-1.5 text-right">次数</th>
                    <th className="w-16 px-2 py-1.5 text-right">首现</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.name} data-testid="nf-char-reverse-row" className="border-t border-line/70 align-top">
                      <td className="px-2 py-1.5">
                        <input
                          type="checkbox"
                          data-testid="nf-char-reverse-pick"
                          checked={r.picked}
                          aria-label={`选择 ${r.name}`}
                          onChange={(e) => patch(r.name, { picked: e.target.checked })}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="font-medium text-ink">{r.name}</div>
                        {r.quote && (
                          <div className="mt-0.5 text-micro leading-relaxed text-ink-soft/85">「{r.quote}」</div>
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-small text-ink-soft">{EVIDENCE_LABEL[r.evidence]}</td>
                      <td className="px-2 py-1.5">
                        <Select
                          value={r.role}
                          aria-label={`${r.name} 的功能位`}
                          data-testid="nf-char-reverse-role"
                          className="h-8 py-0 pl-2 pr-7 text-small"
                          onChange={(e) => patch(r.name, { role: e.target.value })}
                        >
                          {CHARACTER_ROLES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-ink-soft">{r.count}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-ink-soft">第 {r.firstIndex} 章</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-micro leading-relaxed text-ink-soft/85">
            建出来只有名字 / 功能位 / 计划首出场章（填的实测首现章）；三件套留空，卡上会自己标「缺几项」。
          </span>
          <span className="flex items-center gap-2">
            <Btn size="sm" variant="ghost" onClick={onClose}>
              取消
            </Btn>
            <Btn
              size="sm"
              data-testid="nf-char-reverse-apply"
              disabled={picked.length === 0}
              onClick={() => void apply()}
            >
              建 {picked.length} 个人物
            </Btn>
          </span>
        </div>
      </div>
    </Dialog>
  )
}
