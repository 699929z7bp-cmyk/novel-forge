import { useMemo, useState } from 'react'
import { db, now } from '../db/db'
import type { BenchmarkRow } from '../db/types'
import { Btn, Field, Input, Select, Textarea } from './ui'
import { parseBenchmarkPaste, type ManualBenchmark } from '../lib/benchmarkPaste'
import { titleKey } from '../lib/benchKey'
import { toast } from '../lib/toast'

/**
 * 手动录入对标书：联网榜单拉不到时的真实退路。
 * 粘贴文本批量解析 + 逐行微调，去重后写 benchmarks，字段口径与 DsImportPanel 一致。
 * canEdit 由页面按角色传入（只读 / 运营不可写）。
 */
export function BenchManualEntry({
  projectId,
  existingKeys,
  canEdit,
}: {
  projectId: number
  /** 库里已有的去重键：书名键 + 「平台||书名」键（见 lib/benchKey）；粘贴没有平台，只查书名键 */
  existingKeys: Set<string>
  canEdit: boolean
}) {
  const [raw, setRaw] = useState('')
  const [rows, setRows] = useState<ManualBenchmark[]>([])
  const [busy, setBusy] = useState(false)

  const fresh = useMemo(
    () => rows.filter((r) => {
      const k = titleKey(r.title)
      return !!k && !existingKeys.has(k)
    }),
    [rows, existingKeys],
  )
  const dupCount = rows.length - fresh.length

  const parse = () => {
    const list = parseBenchmarkPaste(raw)
    setRows(list)
    if (!list.length) toast('没解析出条目：每行一本，至少写书名', 'error')
  }

  const editRow = (i: number, patch: Partial<ManualBenchmark>) => {
    setRows((list) => list.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  }

  const dropRow = (i: number) => setRows((list) => list.filter((_, j) => j !== i))

  const importRows = async () => {
    if (!fresh.length || busy) return
    setBusy(true)
    const ts = now()
    const payload: BenchmarkRow[] = fresh.map((r) => ({
      projectId,
      title: r.title,
      author: r.author,
      words: r.words,
      status: r.status,
      // 这些字段平台不公开、手动录入也不猜：留 0 / 空，与联网导入同口径。
      favorites: 0,
      firstOrder: 0,
      dailyWords: 0,
      chapterWords: 0,
      rating: 0,
      tags: [],
      blurb: '',
      opening: '',
      pitchClash: false,
      cover: '',
      createdAt: ts,
      updatedAt: ts,
    }))
    try {
      await db.benchmarks.bulkAdd(payload)
      toast(`已录入 ${payload.length} 本对标书`, 'ok')
      setRows([])
      setRaw('')
    } catch {
      toast('录入失败，请重试', 'error')
    } finally {
      setBusy(false)
    }
  }

  if (!canEdit) {
    return (
      <div className="text-small leading-relaxed text-ink-soft/85">
        手动录入对标书 —— 当前身份只读，不能修改调研数据。切回作者 / 编辑即可录入。
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="rounded-md border border-line/70 bg-paper/60 px-3 py-2 text-small leading-relaxed text-ink-soft">
        联网拉不到时（网页版、旧桌面版、额度用尽）用这里。每行一本：
        <span className="mx-1 rounded bg-paper-deep px-1 font-mono text-micro">书名 | 作者 | 字数(万字) | 状态</span>
        只有书名必填，其余可省；状态写「完结」标完结、写「断更」标断更，其余按连载。
      </div>

      <Field label="粘贴文本" hint="可从书单、笔记直接复制；重复书名自动跳过">
        <Textarea
          value={raw}
          rows={4}
          placeholder={'诡秘之主 | 爱潜水的乌贼 | 446 | 连载\n斗破苍穹 | 天蚕土豆 | 530 | 完结'}
          onChange={(e) => setRaw(e.target.value)}
        />
      </Field>

      <div className="flex flex-wrap items-center gap-2">
        <Btn variant="outline" size="sm" onClick={parse} disabled={!raw.trim()}>
          解析
        </Btn>
        {rows.length > 0 && (
          <>
            <span className="text-small text-ink-soft/85">
              解析 {rows.length} 本 · 可导入 {fresh.length} 本
              {dupCount > 0 && ` · ${dupCount} 本已在库`}
            </span>
            <Btn variant="primary" size="sm" onClick={() => void importRows()} disabled={!fresh.length || busy}>
              {busy ? '录入中…' : `录入 ${fresh.length} 本`}
            </Btn>
          </>
        )}
      </div>

      {rows.length > 0 && (
        <div className="thin-scroll max-h-80 space-y-2 overflow-y-auto pr-1">
          {rows.map((r, i) => {
            const dup = !titleKey(r.title) || existingKeys.has(titleKey(r.title))
            return (
              <div
                key={`${i}-${r.title}`}
                className={`flex flex-wrap items-center gap-2 rounded-lg border border-line/70 bg-paper/70 px-2.5 py-2 ${dup ? 'opacity-50' : ''}`}
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Input
                    value={r.title}
                    aria-label="书名"
                    placeholder="书名"
                    onChange={(e) => editRow(i, { title: e.target.value })}
                  />
                  <div className="flex gap-2">
                    <Input
                      value={r.author}
                      aria-label="作者"
                      placeholder="作者"
                      onChange={(e) => editRow(i, { author: e.target.value })}
                    />
                    <Input
                      value={String(r.words || '')}
                      aria-label="字数（万字）"
                      placeholder="万字"
                      inputMode="numeric"
                      onChange={(e) => editRow(i, { words: Math.min(2000, Math.max(0, Math.round(Number(e.target.value) || 0))) })}
                    />
                    <Select
                      compact
                      aria-label="状态"
                      value={r.status}
                      onChange={(e) => editRow(i, { status: e.target.value as ManualBenchmark['status'] })}
                      className="rounded-md border border-line bg-surface px-2 text-small text-ink"
                    >
                      <option value="连载">连载</option>
                      <option value="完结">完结</option>
                      <option value="断更">断更</option>
                    </Select>
                  </div>
                </div>
                {dup ? (
                  <span className="shrink-0 text-small text-ink-soft/85">已在库</span>
                ) : (
                  <Btn variant="ghost" size="sm" onClick={() => dropRow(i)} className="shrink-0">
                    移除
                  </Btn>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
