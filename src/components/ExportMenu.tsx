import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import type { ChapterRow, Project } from '../db/types'
import { useEscClose } from '../lib/useEscClose'
import { exportManuscript, exportVolumeZip, pickChapters, type ExportFormat } from '../lib/export'

const FORMATS: { key: ExportFormat; label: string; desc: string }[] = [
  { key: 'txt', label: 'TXT 纯文本', desc: '最通用，任何地方都能打开' },
  { key: 'md', label: 'Markdown', desc: '带标题层级，适合再加工' },
  { key: 'docx', label: 'Word（.docx）', desc: '投稿、给编辑看' },
  { key: 'epub', label: 'EPUB 电子书', desc: '手机阅读器、上架预览' },
  { key: 'html', label: 'HTML 单页', desc: '一个文件双击就能读，也能直接发人' },
]

/**
 * 全书导出。只导出有正文的章节，空章跳过但章号不错位。
 * 菜单用一层透明遮罩关，不监听 document 的 click（避免和行内编辑抢事件）。
 */
export function ExportMenu({ project, chapters }: { project: Project; chapters: ChapterRow[] }) {
  const [open, setOpen] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  useEscClose(open, () => setOpen(false))
  /** 投稿只发定稿：草稿章常是半截的，一起导出去反而要自己筛 */
  const [onlyDone, setOnlyDone] = useState(false)
  const doneCount = chapters.filter((c) => c.status === 'done' && (c.content ?? '').trim()).length
  const pool = onlyDone ? chapters.filter((c) => c.status === 'done') : chapters
  const ready = pickChapters(pool).length
  /** 标了起止章的卷才认领章节；一册都没标就不显示这个入口 */
  const volumes = useLiveQuery(
    () => db.volumes.where('projectId').equals(project.id!).toArray(),
    [project.id],
  ) ?? []
  const ranged = volumes.filter((v) => v.fromChapter != null && v.toChapter != null)

  useEffect(() => {
    if (!msg) return
    const t = window.setTimeout(() => setMsg(null), 5000)
    return () => window.clearTimeout(t)
  }, [msg])

  const run = (fmt: ExportFormat) => {
    setOpen(false)
    try {
      const file = exportManuscript(project, pool, fmt)
      setMsg({ ok: true, text: `已导出 ${file.name}` })
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    }
  }

  const runZip = () => {
    setOpen(false)
    try {
      const file = exportVolumeZip(project, pool, volumes)
      setMsg({ ok: true, text: `已导出 ${file.name}` })
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="tap active:bg-paper-deep inline-flex h-7 items-center justify-center rounded-md border border-line bg-surface px-2 text-[11px] text-ink-soft transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:border-ink-soft/50 hover:text-ink"
      >
        导出
      </button>

      {open && (
        <>
          <button
            type="button"
            aria-label="关闭菜单"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-20 cursor-default"
            tabIndex={-1}
          />
          {/* 往右展开：侧栏只有 224px，right-0 会把菜单挤出屏幕左侧 */}
          <div className="absolute left-0 top-full z-30 mt-1 w-60 rounded-xl border border-line bg-surface p-1.5 shadow-lg">
            <button
              type="button"
              onClick={() => setOnlyDone((v) => !v)}
              aria-pressed={onlyDone}
              className={`mb-1 flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[10.5px] transition-[color,background-color] ${
                onlyDone ? 'bg-brand/10 font-medium text-brand' : 'text-ink-soft hover:bg-paper'
              }`}
            >
              <span>{onlyDone ? '只导定稿章' : '全部有正文的章'}</span>
              <span className="tabular-nums">{onlyDone ? `${doneCount} 章` : `共 ${chapters.filter((c) => (c.content ?? '').trim()).length} 章`}</span>
            </button>
            <div className="px-2 py-1.5 text-[10px] text-ink-soft">
              {ready ? `导出 ${ready} 章` : onlyDone ? '还没有定稿章，先写一章再标定稿' : '还没有正文，先写一章'}
            </div>
            {FORMATS.map((f) => (
              <button
                key={f.key}
                type="button"
                disabled={!ready}
                onClick={() => run(f.key)}
                className="block w-full rounded-lg px-2 py-1.5 text-left transition-[color,background-color,border-color,box-shadow,transform,opacity] hover-solid disabled:cursor-not-allowed disabled:opacity-40"
              >
                <div className="text-[11px] font-medium">{f.label}</div>
                <div className="mt-0.5 text-[10px] text-ink-soft">{f.desc}</div>
              </button>
            ))}
            {ranged.length > 0 && (
              <div className="mt-1 border-t border-line pt-1">
                <button
                  type="button"
                  disabled={!ready}
                  onClick={runZip}
                  className="block w-full rounded-lg px-2 py-1.5 text-left transition-[color,background-color] hover:bg-paper disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <div className="text-[11px] font-medium">按卷打包（ZIP）</div>
                  <div className="mt-0.5 text-[10px] text-ink-soft">
                    {ranged.length} 卷 + 未分卷 · 一卷一个 TXT
                  </div>
                </button>
              </div>
            )}
            <div className="mt-1 border-t border-line px-2 pb-1 pt-1.5 text-[10px] leading-relaxed text-ink-soft/85">
              空章不导出，章号保持原编号，不会把第 6 章写成第 5 章。
            </div>
          </div>
        </>
      )}

      {msg && (
        <div
          className={`fixed bottom-5 right-6 z-40 w-64 rounded-lg px-3 py-2 text-[10px] leading-relaxed shadow-lg ${
            msg.ok ? 'bg-ink text-paper' : 'bg-red-600 text-white'
          }`}
        >
          {msg.text}
        </div>
      )}
    </div>
  )
}
