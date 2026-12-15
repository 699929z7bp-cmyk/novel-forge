import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Badge, Btn, Section } from './ui'
import { ConfirmButton } from './ConfirmButton'
import { db } from '../db/db'
import type { LocalBackupRow } from '../db/types'
import {
  applyBackup,
  exportBackup,
  readBackupFile,
  statsOf,
  type BackupPayload,
  type BackupStats,
} from '../lib/backup'
import { pauseOutbox } from '../lib/outbox'
import { deleteLocalBackup, listLocalBackups, restoreLocalBackup } from '../lib/localBackup'
import { countWords } from '../lib/rules'
import { resetWordTally } from '../lib/wordTally'
import { useApp } from '../store/app'
import { toast } from '../lib/toast'

const fmt = (n: number): string => n.toLocaleString('zh-CN')

async function localStats(): Promise<BackupStats> {
  const chapters = await db.chapters.toArray()
  return {
    projects: await db.projects.count(),
    chapters: chapters.length,
    words: chapters.reduce((s, c) => s + countWords(String(c.content ?? '')), 0),
  }
}

/** 设置页「数据」分区：导出整库 / 拿一份 JSON 替换整库。只在设置里出现，不动侧栏 */
export function BackupPanel() {
  const nav = useNavigate()
  const setProject = useApp((s) => s.setCurrentProject)
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<'' | 'export' | 'read' | 'import'>('')
  const [pending, setPending] = useState<{ name: string; payload: BackupPayload; stats: BackupStats } | null>(null)
  const [mine, setMine] = useState<BackupStats | null>(null)
  const [snaps, setSnaps] = useState<LocalBackupRow[]>([])

  const refreshSnaps = async () => setSnaps(await listLocalBackups())

  useEffect(() => {
    void refreshSnaps()
  }, [])

  const downloadSnap = (row: LocalBackupRow) => {
    const blob = new Blob([JSON.stringify(row.payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `snapshot-${row.day}.json`
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const runRestore = async (id: number) => {
    try {
      // 动库前先留一份手动备份，快照出问题也还有退路
      await exportBackup('novel-forge-before-restore')
      const resume = pauseOutbox()
      try {
        await restoreLocalBackup(id)
      } finally {
        resume()
      }
      resetWordTally()
      setProject(null)
      toast('已从本机快照恢复', 'ok')
      nav('/projects')
    } catch (e) {
      toast(e instanceof Error ? e.message : '恢复失败', 'error')
    } finally {
    }
  }

  const removeSnap = async (id: number) => {
    await deleteLocalBackup(id)
    await refreshSnaps()
  }

  const doExport = async (): Promise<void> => {
    setBusy('export')
    try {
      const name = await exportBackup()
      toast(`已导出 ${name}`, 'ok')
    } catch (e) {
      toast(e instanceof Error ? e.message : '导出失败', 'error')
    } finally {
      setBusy('')
    }
  }

  /** 选文件只读不动库：先把「要导入的」和「现在的」摆在一起给人看 */
  const onPick = async (f: File | undefined): Promise<void> => {
    if (!f) return
    setBusy('read')
    try {
      const payload = await readBackupFile(f)
      setPending({ name: f.name, payload, stats: statsOf(payload) })
      setMine(await localStats())
    } catch (e) {
      toast(e instanceof Error ? e.message : '读不了这份备份', 'error')
    } finally {
      setBusy('')
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const runImport = async (): Promise<void> => {
    if (!pending) return
    setBusy('import')
    try {
      // 动库之前先把当前库落一份：导错了还能拿回来
      await exportBackup('novel-forge-before-import')
      const resume = pauseOutbox() // 导入的行不算本机改动，不许被当成推送队列
      try {
        await applyBackup(pending.payload)
      } finally {
        resume()
      }
      const done = pending.stats
      resetWordTally() // 整库换过一遍，字数账本里旧的每本数字全部作废
      setProject(null)
      setPending(null)
      setMine(null)
      toast(`已替换为备份内容：${done.projects} 本 / ${done.chapters} 章`, 'ok')
      nav('/projects')
    } catch (e) {
      toast(e instanceof Error ? e.message : '导入失败', 'error')
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="space-y-4">
      <Section
        title="导出整库 JSON"
        desc="只在本机。下载下来的这份文件是这台机器唯一的后悔药，也可以拿来换机器/搬家。"
        actions={<Badge tone="muted">{mine ? `${fmt(mine.projects)} 本 · ${fmt(mine.words)} 字` : '整库'}</Badge>}
      >
        <Btn variant="primary" onClick={() => void doExport()} disabled={busy !== ''}>
          {busy === 'export' ? '导出中…' : '导出全库 JSON'}
        </Btn>
      </Section>

      <Section
        title="本机自动快照"
        desc="每天进应用自动留一份，只保留最近 7 份。误改、误删之前可以从这里整库找回；快照只存在这台机器上。"
      >
        {snaps.length === 0 ? (
          <p className="text-xs text-ink-soft/85">还没有快照，下次进应用会自动留第一份。</p>
        ) : (
          <ul className="space-y-2">
            {snaps.map((row) => {
              const st = statsOf(row.payload as BackupPayload)
              return (
                <li key={row.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-paper/60 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium">
                      {new Date(row.createdAt).toLocaleString('zh-CN', { hour12: false })}
                    </div>
                    <div className="text-xs text-ink-soft/85">
                      {fmt(st.projects)} 本 · {fmt(st.chapters)} 章 · {fmt(st.words)} 字 · {(row.bytes / 1024).toFixed(0)} KB
                    </div>
                  </div>
                  <Btn variant="ghost" className="px-2 py-1" onClick={() => downloadSnap(row)}>
                    下载
                  </Btn>
                  <ConfirmButton
                    title="会覆盖当前整库，系统会先自动留一份备份"
                    confirmText="确认恢复"
                    onConfirm={() => void runRestore(row.id!)}
                    className="rounded-md border border-line bg-surface px-2 py-1 text-xs text-ink hover:border-ink-soft/40"
                  >
                    恢复
                  </ConfirmButton>
                  <ConfirmButton
                    title="删除这份快照"
                    confirmText="确认删除"
                    onConfirm={() => void removeSnap(row.id!)}
                    className="rounded-md px-2 py-1 text-xs text-ink-soft/85 hover:text-red-600"
                  >
                    删
                  </ConfirmButton>
                </li>
              )
            })}
          </ul>
        )}
      </Section>

      <Section
        title="用备份替换整库"
        desc="先报账，确认后自动把当前库再导一份（文件名带 before-import），然后才清库导入。导入的行不会推到云端。"
      >
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => void onPick(e.target.files?.[0])}
        />
        <Btn variant="outline" onClick={() => fileRef.current?.click()} disabled={busy !== ''}>
          {busy === 'read' ? '读取中…' : '选择备份文件…'}
        </Btn>

        {pending && (
          <div className="mt-3 space-y-2 rounded-lg border border-line bg-paper/60 px-3 py-2 text-xs leading-relaxed">
            <div className="font-medium text-ink">{pending.name}</div>
            <div className="text-ink-soft">
              将导入 {fmt(pending.stats.projects)} 个项目 · {fmt(pending.stats.chapters)} 章 ·{' '}
              {fmt(pending.stats.words)} 字
            </div>
            <div className="text-ink-soft">
              当前库 {fmt(mine?.projects ?? 0)} 个项目 · {fmt(mine?.chapters ?? 0)} 章 · {fmt(mine?.words ?? 0)}{' '}
              字（会被覆盖）
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <Btn variant="primary" onClick={() => void runImport()} disabled={busy !== ''}>
                {busy === 'import' ? '导入中…' : '先备份再导入'}
              </Btn>
              <Btn
                variant="ghost"
                onClick={() => {
                  setPending(null)
                  setMine(null)
                }}
                disabled={busy !== ''}
              >
                取消
              </Btn>
            </div>
          </div>
        )}
      </Section>
    </div>
  )
}
