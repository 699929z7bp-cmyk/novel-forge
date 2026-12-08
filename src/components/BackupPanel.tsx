import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Badge, Btn, Section } from './ui'
import { db } from '../db/db'
import {
  applyBackup,
  exportBackup,
  readBackupFile,
  statsOf,
  type BackupPayload,
  type BackupStats,
} from '../lib/backup'
import { pauseOutbox } from '../lib/outbox'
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
          <div className="mt-3 space-y-2 rounded-lg border border-line bg-paper/60 px-3 py-2 text-[11px] leading-relaxed">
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
