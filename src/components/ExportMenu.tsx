import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { isDone } from '../lib/chapterStatusValue'
import type { ChapterBrief, ChapterRow, CharacterRow, ForeshadowRow, Project } from '../db/types'
import {
  exportChapterPlan,
  exportManuscript,
  exportObsidianZip,
  exportProjectJson,
  exportVolumeZip,
  pickChapters,
  precheckExport,
  type ExportFormat,
  type PrecheckIssue,
} from '../lib/export'
import { Popover } from './Popover'
import { Dialog } from './Dialog'
import { flushAllWrites } from '../lib/flush'

const FORMATS: { key: ExportFormat; label: string; desc: string }[] = [
  { key: 'txt', label: 'TXT 纯文本', desc: '最通用，任何地方都能打开' },
  { key: 'md', label: 'Markdown', desc: '带标题层级，适合再加工' },
  { key: 'docx', label: 'Word（.docx）', desc: '投稿、给编辑看' },
  { key: 'epub', label: 'EPUB 电子书', desc: '通用阅读器、上架预览' },
  { key: 'html', label: 'HTML 单页', desc: '一个文件双击就能读，也能直接发人' },
]

type Pending = { kind: 'format'; fmt: ExportFormat } | { kind: 'zip' } | { kind: 'obsidian' }

/**
 * 全书导出。只导出有正文的章节，空章跳过但章号不错位。
 * 导出前先跑一遍体检：空章、缺号、卷区间问题摆出来，人看完可以硬导，也可以回去改。
 * 菜单的关闭交给 Popover（pointerdown + Esc），不用再铺一层全屏透明按钮挡点击。
 */
/** 导出失败不能只甩一句英文异常：说清是哪一步没成，再把真实原因带上 */
function exportFailure(e: unknown, step: string): string {
  const why = e instanceof Error ? e.message.trim() : ''
  return why ? `${step}：${why}` : `${step}，请重试`
}

export function ExportMenu({
  project,
  brief,
  label = '导出',
}: {
  project: Project
  brief: ChapterBrief[]
  /** 触发按钮文案。正文页里有「导出本章」，这里要能写明这是全书 */
  label?: string
}) {
  const navigate = useNavigate()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  /** 导出要先等正文页把最后一句刷进库，这期间按钮禁用，免得连点两份 */
  const [busy, setBusy] = useState(false)
  /** 投稿只发定稿：草稿章常是半截的，一起导出去反而要自己筛 */
  const [onlyDone, setOnlyDone] = useState(false)
  /** 体检告警：非空才弹确认框 */
  const [issues, setIssues] = useState<PrecheckIssue[] | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  /* 目录传进来的是投影（没有正文）：这里只数「有正文的章」，真导出时再按 id 去库里取正文 */
  const hasBody = (c: ChapterBrief) => c.wordCount > 0
  const doneCount = brief.filter((c) => isDone(c.status) && hasBody(c)).length
  const ready = (onlyDone ? brief.filter((c) => isDone(c.status)) : brief).filter(hasBody).length
  /** 标了起止章的卷才认领章节；一册都没标就不显示这个入口 */
  const volumes =
    useLiveQuery(
      () => db.volumes.where('projectId').equals(project.id!).toArray(),
      [project.id],
    ) ?? []
  const ranged = volumes.filter((v) => v.fromChapter != null && v.toChapter != null)
  const characters: CharacterRow[] =
    useLiveQuery(
      () => db.characters.where('projectId').equals(project.id!).toArray(),
      [project.id],
    ) ?? []
  const foreshadows: ForeshadowRow[] =
    useLiveQuery(
      () => db.foreshadows.where('projectId').equals(project.id!).toArray(),
      [project.id],
    ) ?? []

  useEffect(() => {
    if (!msg) return
    // 成功提示 4 秒够了；失败要留久一点，够人看清是哪一步、什么原因
    const t = window.setTimeout(() => setMsg(null), msg.ok ? 4000 : 12000)
    return () => window.clearTimeout(t)
  }, [msg])

  /** 导出前先 flush 再重取：liveQuery 的 rows 可能还停在上一次渲染，少一句就是少一句 */
  const freshRows = async (): Promise<ChapterRow[]> => {
    await flushAllWrites()
    const rows = await db.chapters.where('projectId').equals(project.id!).toArray()
    const sorted = rows.sort((a, b) => a.index - b.index)
    return onlyDone ? sorted.filter((c) => isDone(c.status)) : sorted
  }

  const performFormat = async (fmt: ExportFormat) => {
    setBusy(true)
    try {
      const rows = await freshRows()
      const n = pickChapters(rows).length
      if (!n) {
        setMsg({ ok: false, text: onlyDone ? '还没有定稿章，先写一章再标定稿' : '还没有正文，先写一章' })
        return
      }
      const file = exportManuscript(project, rows, fmt)
      setMsg({ ok: true, text: `已导出 ${file.name}（${n} 章）` })
    } catch (e) {
      setMsg({ ok: false, text: exportFailure(e, '导出没成功') })
    } finally {
      setBusy(false)
    }
  }

  const performZip = async () => {
    setBusy(true)
    try {
      const rows = await freshRows()
      if (!pickChapters(rows).length) {
        setMsg({ ok: false, text: '还没有正文，先写一章' })
        return
      }
      const file = exportVolumeZip(project, rows, volumes)
      setMsg({ ok: true, text: `已导出 ${file.name}` })
    } catch (e) {
      setMsg({ ok: false, text: exportFailure(e, '打包没成功') })
    } finally {
      setBusy(false)
    }
  }

  const performObsidian = async () => {
    setBusy(true)
    try {
      const rows = await freshRows()
      if (!pickChapters(rows).length) {
        setMsg({ ok: false, text: '还没有正文，先写一章' })
        return
      }
      const file = exportObsidianZip(project, rows)
      setMsg({ ok: true, text: `已导出 ${file.name}（一章一个 .md）` })
    } catch (e) {
      setMsg({ ok: false, text: exportFailure(e, '打包没成功') })
    } finally {
      setBusy(false)
    }
  }

  /** JSON 不做正文体检：选题阶段就能导，哪怕一章没写 */
  const performJson = async () => {
    setBusy(true)
    try {
      await flushAllWrites()
      const rows = await db.chapters.where('projectId').equals(project.id!).toArray()
      const vols = await db.volumes.where('projectId').equals(project.id!).toArray()
      const file = exportProjectJson(project, rows, vols)
      setMsg({ ok: true, text: `已导出 ${file.name}` })
    } catch (e) {
      setMsg({ ok: false, text: exportFailure(e, '导出没成功') })
    } finally {
      setBusy(false)
    }
  }

  /** 细纲表：不依赖正文，选题阶段就能导；人物按 id 绑姓名，CSV / MD 两格式 */
  const performChapterPlan = async (format: 'csv' | 'md') => {
    setBusy(true)
    try {
      await flushAllWrites()
      const rows = await db.chapters.where('projectId').equals(project.id!).toArray()
      if (!rows.length) {
        setMsg({ ok: false, text: '还没有细纲，先去细纲页新增一章' })
        return
      }
      const vols = await db.volumes.where('projectId').equals(project.id!).toArray()
      const file = exportChapterPlan(
        project,
        rows.sort((a, b) => a.index - b.index),
        vols,
        characters,
        format,
      )
      setMsg({ ok: true, text: `已导出 ${file.name}` })
    } catch (e) {
      setMsg({ ok: false, text: exportFailure(e, '细纲表导出没成功') })
    } finally {
      setBusy(false)
    }
  }

  /** 先体检再决定：有告警就摆出来，确认后才真落盘；没问题直接导 */
  const guard = async (next: Pending) => {
    if (busy) return
    setBusy(true)
    try {
      const rows = await freshRows()
      const found = precheckExport(rows, volumes, foreshadows)
      if (found.length) {
        setIssues(found)
        setPending(next)
        return
      }
      if (next.kind === 'format') await performFormat(next.fmt)
      else if (next.kind === 'obsidian') await performObsidian()
      else await performZip()
    } catch (e) {
      // freshRows 会先等正文落库，这一步也可能失败；以前没接住，点导出什么都不发生
      setMsg({ ok: false, text: exportFailure(e, '导出前检查没走通') })
    } finally {
      setBusy(false)
    }
  }

  const confirmExport = () => {
    setIssues(null)
    const next = pending
    setPending(null)
    if (!next) return
    if (next.kind === 'format') void performFormat(next.fmt)
    else if (next.kind === 'obsidian') void performObsidian()
    else void performZip()
  }

  const closeReview = () => {
    setIssues(null)
    setPending(null)
  }

  return (
    <>
      <Popover
        label={label}
        panelClassName="w-60 p-1.5"
        trigger={({ open, toggle }) => (
          <button
            type="button"
            onClick={toggle}
            aria-haspopup="menu"
            aria-expanded={open}
            className="inline-flex h-7 items-center justify-center rounded-md border border-line bg-surface px-2 text-small text-ink-soft transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:border-ink-soft/60 hover:text-ink"
          >
            {label}
          </button>
        )}
      >
        {(close) => (
          <>
            <button
              type="button"
              onClick={() => setOnlyDone((v) => !v)}
              aria-pressed={onlyDone}
              className={`min-h-7 mb-1 flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-small transition-[color,background-color] ${
                onlyDone ? 'bg-brand/8 font-medium text-brand' : 'text-ink-soft hover:bg-paper'
              }`}
            >
              <span>{onlyDone ? '只导定稿章' : '全部有正文的章'}</span>
              <span className="tabular-nums">{onlyDone ? `${doneCount} 章` : `共 ${brief.filter(hasBody).length} 章`}</span>
            </button>
            <div className="px-2 py-1.5 text-small text-ink-soft">
              {busy ? '导出中…' : ready ? `导出 ${ready} 章` : onlyDone ? '还没有定稿章，先写一章再标定稿' : '还没有正文，先写一章'}
            </div>
            {FORMATS.map((f) => (
              <button
                key={f.key}
                type="button"
                disabled={!ready || busy}
                onClick={() => {
                  close()
                  void guard({ kind: 'format', fmt: f.key })
                }}
                className="min-h-7 block w-full rounded-lg px-2 py-1.5 text-left transition-[color,background-color,border-color,box-shadow,transform,opacity] hover-solid disabled:cursor-not-allowed disabled:opacity-40"
              >
                <div className="text-small font-medium">{f.label}</div>
                <div className="mt-0.5 text-small text-ink-soft">{f.desc}</div>
              </button>
            ))}
            <div className="mt-1 border-t border-line pt-1">
              <div className="px-2 pb-0.5 text-small text-ink-soft/85">细纲表（不依赖正文）</div>
              <button
                type="button"
                disabled={brief.length === 0 || busy}
                onClick={() => {
                  close()
                  void performChapterPlan('csv')
                }}
                className="min-h-7 block w-full rounded-lg px-2 py-1.5 text-left transition-[color,background-color] hover:bg-paper disabled:cursor-not-allowed disabled:opacity-40"
              >
                <div className="text-small font-medium">细纲表 CSV</div>
                <div className="mt-0.5 text-small text-ink-soft">章号 / 标题 / 故事天 / 目标 / 冲突 / 钩子 / 爽点 / 人物 / 字数 / 状态，按卷分组，Excel 可打开</div>
              </button>
              <button
                type="button"
                disabled={brief.length === 0 || busy}
                onClick={() => {
                  close()
                  void performChapterPlan('md')
                }}
                className="min-h-7 block w-full rounded-lg px-2 py-1.5 text-left transition-[color,background-color] hover:bg-paper disabled:cursor-not-allowed disabled:opacity-40"
              >
                <div className="text-small font-medium">细纲表 Markdown</div>
                <div className="mt-0.5 text-small text-ink-soft">按卷分段的表格，适合贴进文档或交给编辑</div>
              </button>
            </div>
            {ranged.length > 0 && (
              <div className="mt-1 border-t border-line pt-1">
                <button
                  type="button"
                  disabled={!ready || busy}
                  onClick={() => {
                    close()
                    void guard({ kind: 'zip' })
                  }}
                  className="min-h-7 block w-full rounded-lg px-2 py-1.5 text-left transition-[color,background-color] hover:bg-paper disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <div className="text-small font-medium">按卷打包（ZIP）</div>
                  <div className="mt-0.5 text-small text-ink-soft">
                    {ranged.length} 卷 + 未分卷 · 一卷一个 TXT
                  </div>
                </button>
              </div>
            )}
            <div className="mt-1 border-t border-line pt-1">
              <div className="px-2 pb-0.5 text-small text-ink-soft/85">给别的工具</div>
              <button
                type="button"
                disabled={!ready || busy}
                onClick={() => {
                  close()
                  void guard({ kind: 'obsidian' })
                }}
                className="min-h-7 block w-full rounded-lg px-2 py-1.5 text-left transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:bg-paper disabled:cursor-not-allowed disabled:opacity-40"
              >
                <div className="text-small font-medium">Obsidian 分章包（ZIP）</div>
                <div className="mt-0.5 text-small text-ink-soft">一章一个 .md，front matter 带目标 / 冲突 / 钩子 / 爽点 / 人物和目录页</div>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  close()
                  void performJson()
                }}
                className="min-h-7 block w-full rounded-lg px-2 py-1.5 text-left transition-[color,background-color,border-color,box-shadow,transform,opacity] hover:bg-paper disabled:cursor-not-allowed disabled:opacity-40"
              >
                <div className="text-small font-medium">JSON 结构化（选题 + 卷 + 章）</div>
                <div className="mt-0.5 text-small text-ink-soft">字段固定，含卷纲与细纲（目标 / 冲突 / 钩子 / 爽点 / 人物），给看板、脚本读</div>
              </button>
            </div>
            <div className="mt-1 border-t border-line px-2 pb-1 pt-1.5 text-small leading-relaxed text-ink-soft/85">
              空章不导出，章号保持原编号，不会把第 6 章写成第 5 章。
            </div>
          </>
        )}
      </Popover>

      {issues && (
        <Dialog label="导出前体检" onClose={closeReview} panelClassName="w-full max-w-md rounded-2xl border border-line bg-surface p-4 shadow-2xl">
          <div className="text-body font-medium">导出前体检</div>
          <p className="mt-1 text-small leading-relaxed text-ink-soft/85">
            下面这些不拦导出，但交稿前值得看一眼。
          </p>
          <ul className="mt-3 space-y-2">
            {issues.map((it, i) => (
              <li
                key={i}
                className={`flex gap-2 rounded-lg border px-2.5 py-2 text-small leading-relaxed ${
                  it.level === 'error'
                    ? 'border-danger-line bg-danger-bg text-danger-ink-strong'
                    : 'border-warn-line bg-warn-bg text-warn-ink'
                }`}
              >
                <span className="mt-0.5 shrink-0">{it.level === 'error' ? '!' : '·'}</span>
                <span className="min-w-0 flex-1">
                  {it.message}
                  {it.chapter != null && (
                    <button
                      type="button"
                      onClick={() => {
                        closeReview()
                        navigate(`/manuscript?index=${it.chapter}`)
                      }}
                      className="min-h-7 mt-1 block text-brand underline-offset-2 hover:underline"
                    >
                      跳到第 {it.chapter} 章改
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={closeReview}
              className="min-h-7 rounded-md border border-line/70 px-2.5 py-1.5 text-small text-ink-soft transition-colors hover:border-brand/45 hover:text-brand"
            >
              回去改
            </button>
            <button
              type="button"
              onClick={confirmExport}
              className="min-h-7 rounded-md bg-brand px-2.5 py-1.5 text-small font-medium text-surface transition-colors hover:bg-brand/100"
            >
              仍要导出
            </button>
          </div>
        </Dialog>
      )}

      {msg && (
        <div
          role={msg.ok ? 'status' : 'alert'}
          className={`fixed bottom-5 right-6 z-40 w-64 rounded-lg px-3 py-2 text-small leading-relaxed shadow-lg ${
            msg.ok ? 'bg-ink text-paper' : 'bg-danger-solid text-white'
          }`}
        >
          {msg.text}
        </div>
      )}
    </>
  )
}