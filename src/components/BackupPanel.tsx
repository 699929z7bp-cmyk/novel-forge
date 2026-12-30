import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Badge, Btn, Section } from './ui'
import { ConfirmButton } from './ConfirmButton'
import { db } from '../db/db'
import type { LocalBackupRow } from '../db/types'
import {
  applyBackup,
  decryptEnvelope,
  encryptPayload,
  exportBackup,
  readBackupFile,
  statsOf,
  type BackupEnvelope,
  type BackupPayload,
  type BackupStats,
  type ReadBackupResult,
} from '../lib/backup'
import { pauseOutbox } from '../lib/outbox'
import { deleteLocalBackup, listLocalBackups, restoreLocalBackup } from '../lib/localBackup'
import {
  daysSinceDiskBackup,
  diskBackupDir,
  isDesktop,
  lastDiskBackupError,
  listDiskBackups,
  readDiskBackup,
  saveDiskBackup,
  type DiskBackupRow,
} from '../lib/diskBackup'
import { listRemoteProjects, readSettings } from '../lib/sync'
import { countWords } from '../lib/rules'
import { resetWordTally } from '../lib/wordTally'
import { useApp } from '../store/app'
import { toast } from '../lib/toast'

const fmt = (n: number): string => n.toLocaleString('zh-CN')

/** 字节 → 人话。MB 以上给一位小数，否则整数 KB */
const size = (b: number): string =>
  b >= 1024 * 1024 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`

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
  /** 浏览器给的站点配额：作者问「这么大的库会不会存不下」时，这一行就是答案 */
  const [quota, setQuota] = useState<{ used: number; total: number } | null>(null)
  /** 导出密码：填了就导出加密包；快照下载也沿用它，免得留一条明文旁路 */
  const [pw, setPw] = useState('')
  const [pwOpen, setPwOpen] = useState(false)
  const [pwShow, setPwShow] = useState(false)
  /** 选中的是加密包：先问密码，解开再进待导入 */
  const [enc, setEnc] = useState<{ env: BackupEnvelope; name: string } | null>(null)
  const [encPw, setEncPw] = useState('')
  /** 导入前的 gid 撞车检查：本机哪几本会被盖、云端哪几本同 gid */
  const [clash, setClash] = useState<{ local: number; cloud: number } | null>(null)
  /** 桌面版磁盘备份：目录、文件列表、上次落盘异常 */
  const [diskDir, setDiskDir] = useState<string | null>(null)
  const [diskRows, setDiskRows] = useState<DiskBackupRow[]>([])
  const [diskErr, setDiskErr] = useState<string | null>(null)

  const refreshSnaps = async () => setSnaps(await listLocalBackups())
  const refreshDisk = async () => {
    setDiskRows(await listDiskBackups())
    setDiskDir(await diskBackupDir())
    setDiskErr(lastDiskBackupError())
  }

  /**
   * 导入前的 gid 检查。两件事能真查：
   *   ① 与本机现有的书同 gid → 导入会盖掉本机那本（用户要提前知道）
   *   ② 与我云端书库同 gid → 说明这份是同一本书的副本；若云端那份其实属于别的账号，
   *      推送会被服务端拒绝（浏览器看不到别人的书单，所以只能按 gid 提醒，不假装能判定归属）
   */
  const checkClash = async (payload: BackupPayload): Promise<void> => {
    try {
      const incoming = new Set(
        (payload.data.projects as { gid?: string }[] | undefined ?? []).map((p) => p.gid).filter((g): g is string => !!g),
      )
      if (incoming.size === 0) {
        setClash(null)
        return
      }
      const localRows = await db.projects.toArray()
      const local = localRows.filter((p) => p.gid && incoming.has(p.gid)).length
      let cloud = 0
      if (readSettings()) {
        try {
          const remote = await listRemoteProjects()
          cloud = remote.filter((p) => p.gid && incoming.has(p.gid)).length
        } catch {
          /* 断网 / 没登录：查不到就不报，别拿一条假警告吓人 */
        }
      }
      setClash({ local, cloud })
    } catch {
      setClash(null)
    }
  }

  useEffect(() => {
    void (async () => {
      try {
        const est = await navigator.storage?.estimate?.()
        if (est && typeof est.usage === 'number') setQuota({ used: est.usage, total: est.quota ?? 0 })
      } catch {
        /* 老 WebView 没有 estimate：不显示，不报错 */
      }
      await refreshSnaps()
      await refreshDisk()
    })()
  }, [])

  const downloadSnap = async (row: LocalBackupRow) => {
    const payload = row.payload as BackupPayload
    // 设了导出密码就连快照一起加密：不然「导出的包加密了」只是心理安慰
    const body =
      pw.length >= 6
        ? JSON.stringify(await encryptPayload(payload, pw), null, 2)
        : JSON.stringify(payload, null, 2)
    const blob = new Blob([body], { type: 'application/json' })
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
      await exportBackup('墨稿-恢复前自动备份')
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

  const doExport = async (password?: string): Promise<void> => {
    setBusy('export')
    try {
      const name = await exportBackup('墨稿备份', password)
      toast(password ? `已导出加密备份 ${name}：密码忘了就打不开` : `已导出 ${name}`, 'ok')
    } catch (e) {
      toast(e instanceof Error ? e.message : '导出失败', 'error')
    } finally {
      setBusy('')
    }
  }

  /** 选文件/选磁盘备份共用：只读不动库，明文进待导入，加密包先要密码 */
  const acceptResult = async (name: string, r: ReadBackupResult): Promise<void> => {
    setMine(await localStats())
    if (r.encrypted) {
      setEnc({ env: r.encrypted, name })
      setEncPw('')
    } else if (r.payload) {
      setPending({ name, payload: r.payload, stats: statsOf(r.payload) })
      void checkClash(r.payload)
      setEnc(null)
    }
  }

  const onPick = async (f: File | undefined): Promise<void> => {
    if (!f) return
    setBusy('read')
    try {
      await acceptResult(f.name, await readBackupFile(f))
    } catch (e) {
      toast(e instanceof Error ? e.message : '读不了这份备份', 'error')
    } finally {
      setBusy('')
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const doDiskSave = async (): Promise<void> => {
    setBusy('export')
    try {
      const name = await saveDiskBackup()
      toast(name ? `已落盘 ${name}` : '这一版没有磁盘备份能力', name ? 'ok' : 'error')
      await refreshDisk()
    } catch (e) {
      toast(e instanceof Error ? e.message : '落盘失败', 'error')
      await refreshDisk()
    } finally {
      setBusy('')
    }
  }

  /** 从磁盘备份读入 → 走同一套报账/撞车确认/先备份再导入流程 */
  const pickDisk = async (name: string): Promise<void> => {
    setBusy('read')
    try {
      await acceptResult(name, await readDiskBackup(name))
      toast('已读入这份磁盘备份，请在下方「用备份替换整库」确认', 'ok')
    } catch (e) {
      toast(e instanceof Error ? e.message : '读不了这份磁盘备份', 'error')
    } finally {
      setBusy('')
    }
  }

  const unlock = async (): Promise<void> => {
    if (!enc) return
    setBusy('read')
    try {
      const payload = await decryptEnvelope(enc.env, encPw)
      setPending({ name: enc.name, payload, stats: statsOf(payload) })
      void checkClash(payload)
      setEnc(null)
      setEncPw('')
    } catch (e) {
      toast(e instanceof Error ? e.message : '打不开这份加密备份', 'error')
    } finally {
      setBusy('')
    }
  }

  const runImport = async (): Promise<void> => {
    if (!pending) return
    setBusy('import')
    try {
      // 动库之前先把当前库落一份：导错了还能拿回来
      await exportBackup('墨稿-导入前自动备份')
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
        desc="只在本机。这份文件是这台机器唯一的后悔药，也可以拿来换机器/搬家。填了密码就是 AES-GCM 加密包。"
        actions={<Badge tone="muted">{mine ? `${fmt(mine.projects)} 本 · ${fmt(mine.words)} 字` : '整库'}</Badge>}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Btn variant="primary" onClick={() => void doExport()} disabled={busy !== ''}>
            {busy === 'export' ? '导出中…' : '导出全库 JSON'}
          </Btn>
          <Btn variant="ghost" onClick={() => setPwOpen((v) => !v)} disabled={busy !== ''}>
            {pwOpen ? '不用密码了' : '用密码加密…'}
          </Btn>
        </div>

        {pwOpen && (
          <div className="mt-3 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type={pwShow ? 'text' : 'password'}
                value={pw}
                onChange={(e) => setPw(e.target.value)}
                placeholder="加密密码（至少 6 位）"
                autoComplete="new-password"
                className="h-9 max-w-[300px] flex-1 rounded-lg border border-line bg-paper px-3 text-small text-ink outline-none focus:border-brand"
              />
              <Btn variant="ghost" size="sm" onClick={() => setPwShow((v) => !v)}>
                {pwShow ? '隐藏' : '显示'}
              </Btn>
              <Btn
                variant="primary"
                size="sm"
                disabled={pw.length < 6 || busy !== ''}
                onClick={() => void doExport(pw)}
              >
                导出加密备份
              </Btn>
            </div>
            <div className="text-small leading-relaxed text-ink-soft/85">
              密码忘了这份文件就打不开，我们这边也没有副本能帮你恢复 —— 建议顺手记在密码管理器里。
              设了密码之后，快照的「下载」也会一起加密。
            </div>
          </div>
        )}
      </Section>

      <Section
        title="本机自动快照"
        desc="每天进应用自动留一份，只保留最近 7 份。误改、误删之前可以从这里整库找回；快照只存在这台机器上。"
        actions={<Badge tone="muted">{snaps.length} / 7</Badge>}
      >
        <div className="mb-2 text-small text-ink-soft/85">
          快照合计 {size(snaps.reduce((s, r) => s + (r.bytes || 0), 0))}
          {quota
            ? ` · 浏览器已用 ${size(quota.used)}${quota.total ? ` / 可用 ${(quota.total / 1073741824).toFixed(1)} GB` : ''}`
            : ' · 这一版浏览器不报配额'}
        </div>
        {snaps.length === 0 ? (
          <p className="text-small text-ink-soft/85">还没有快照，下次进应用会自动留第一份。</p>
        ) : (
          <ul className="space-y-2">
            {snaps.map((row) => {
              const st = statsOf(row.payload as BackupPayload)
              // 一列快照的读屏名都是「删」，必须带上时间才知道删的是哪一份
              const stamp = new Date(row.createdAt).toLocaleString('zh-CN', { hour12: false })
              return (
                <li key={row.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-paper/60 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-small font-medium">
                      {stamp}
                    </div>
                    <div className="text-small text-ink-soft/85">
                      {fmt(st.projects)} 本 · {fmt(st.chapters)} 章 · {fmt(st.words)} 字 · {(row.bytes / 1024).toFixed(0)} KB
                    </div>
                  </div>
                  <Btn variant="ghost" className="h-7 px-2" onClick={() => void downloadSnap(row)}>
                    下载
                  </Btn>
                  <ConfirmButton
                    title="会覆盖当前整库，系统会先自动留一份备份"
                    confirmText="确认恢复"
                    onConfirm={() => void runRestore(row.id!)}
                    className="inline-flex h-7 items-center rounded-md border border-line bg-surface px-2 text-small text-ink hover:border-ink-soft/60"
                  >
                    恢复
                  </ConfirmButton>
                  <ConfirmButton
                    title="删除这份快照"
                    confirmText="确认删除"
                    itemName={stamp}
                    onConfirm={() => void removeSnap(row.id!)}
                    className="inline-flex h-7 items-center rounded-md px-2 text-small text-ink-soft/85 hover:text-danger-ink"
                  >
                    删
                  </ConfirmButton>
                </li>
              )
            })}
          </ul>
        )}
      </Section>

      {isDesktop() && (
        <Section
          title="磁盘备份"
          desc="和浏览器数据分开存：每天进应用自动落一份到本机目录，最近 30 份轮转。清缓存、卸载重装时，这份文件不跟着没。"
          actions={<Badge tone="muted">{diskRows.length} / 30</Badge>}
        >
          {diskDir && (
            <div className="mb-2 flex flex-wrap items-center gap-2 text-small text-ink-soft">
              <span>目录：</span>
              <code className="break-all rounded-md border border-line bg-paper/70 px-2 py-1 text-small text-ink">{diskDir}</code>
              <Btn
                variant="ghost"
                className="px-2 py-1"
                onClick={() => {
                  void navigator.clipboard?.writeText(diskDir).then(
                    () => toast('目录路径已复制', 'ok'),
                    () => toast('复制失败，请手动选中上面的路径', 'error'),
                  )
                }}
              >
                复制路径
              </Btn>
            </div>
          )}
          {(() => {
            const days = daysSinceDiskBackup()
            const stale = days == null || days >= 7
            return (
              <div className={`mb-2 text-small leading-relaxed ${stale ? 'text-warn-ink' : 'text-ink-soft/85'}`}>
                {days == null
                  ? '还没有落过盘：建议现在点一次「立即落盘」，之后每天会自动留一份。'
                  : days === 0
                    ? '今天已自动落盘。'
                    : `距上次落盘 ${days} 天${stale ? '，建议现在点一次「立即落盘」' : ''}。`}
              </div>
            )
          })()}
          {diskErr && (
            <div className="mb-2 rounded-lg border border-warn-line bg-warn-bg/70 px-3 py-2 text-small leading-relaxed text-warn-ink">
              自动落盘没成功：{diskErr}。稿子仍在本机，建议手动导出一份 JSON 或点「立即落盘」重试。
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Btn variant="primary" onClick={() => void doDiskSave()} disabled={busy !== ''}>
              {busy === 'export' ? '落盘中…' : '立即落盘'}
            </Btn>
          </div>
          {diskRows.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {diskRows.map((row) => (
                <li key={row.name} className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-paper/60 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-small font-medium">{row.name}</div>
                    <div className="text-small text-ink-soft/85">
                      {new Date(row.modifiedAt).toLocaleString('zh-CN', { hour12: false })} · {size(row.bytes)}
                    </div>
                  </div>
                  <Btn variant="ghost" className="px-2 py-1" onClick={() => void pickDisk(row.name)} disabled={busy !== ''}>
                    读入
                  </Btn>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-small text-ink-soft/85">还没有磁盘备份，下次进应用会自动落第一份。</p>
          )}
          <div className="mt-3 rounded-lg border border-line/70 bg-paper/50 px-3 py-2 text-small leading-relaxed text-ink-soft">
            这是给「换电脑 / 重装系统」留的后路：把上面这个目录复制到网盘或移动硬盘即可。
            换机后装好桌面版，在下面「用备份替换整库」选中目录里的 .json 文件导入；
            云端账号仍然可用时，登录同一个账号也会自动把书拉回来。
          </div>
        </Section>
      )}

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

        {enc && (
          <div className="mt-3 space-y-2 rounded-lg border border-brand/45 bg-brand/[0.05] px-3 py-2 text-small leading-relaxed">
            <div className="font-medium text-ink">{enc.name}</div>
            <div className="text-ink-soft">
              这是一份加密备份
              {enc.env.stats ? `（约 ${fmt(enc.env.stats.projects)} 本 · ${fmt(enc.env.stats.chapters)} 章 · ${fmt(enc.env.stats.words)} 字）` : ''}
              ，需要密码才能打开。
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                type="password"
                value={encPw}
                onChange={(e) => setEncPw(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void unlock()
                }}
                placeholder="备份密码"
                autoComplete="off"
                autoFocus
                className="h-8 max-w-[260px] flex-1 rounded-lg border border-line bg-paper px-3 text-small text-ink outline-none focus:border-brand"
              />
              <Btn variant="primary" size="sm" onClick={() => void unlock()} disabled={busy !== '' || encPw.length < 6}>
                {busy === 'read' ? '解密中…' : '解锁'}
              </Btn>
              <Btn variant="ghost" size="sm" onClick={() => { setEnc(null); setEncPw('') }} disabled={busy !== ''}>
                换一个文件
              </Btn>
            </div>
          </div>
        )}

        {pending && (
          <div className="mt-3 space-y-2 rounded-lg border border-line bg-paper/60 px-3 py-2 text-small leading-relaxed">
            <div className="font-medium text-ink">{pending.name}</div>
            <div className="text-ink-soft">
              将导入 {fmt(pending.stats.projects)} 个项目 · {fmt(pending.stats.chapters)} 章 ·{' '}
              {fmt(pending.stats.words)} 字
            </div>
            <div className="text-ink-soft">
              当前库 {fmt(mine?.projects ?? 0)} 个项目 · {fmt(mine?.chapters ?? 0)} 章 · {fmt(mine?.words ?? 0)}{' '}
              字（会被覆盖）
            </div>
            {clash && (clash.local > 0 || clash.cloud > 0) && (
              <div className="space-y-1 rounded-lg border border-warn-line bg-warn-bg/70 px-2.5 py-2 text-warn-ink">
                <div className="font-medium">导入前请确认这两件事</div>
                {clash.local > 0 && (
                  <div>· 有 {clash.local} 本书和这台电脑上已有的书重复：导入后会用文件里的版本覆盖本机那一本。</div>
                )}
                {clash.cloud > 0 && (
                  <div>
                    · 有 {clash.cloud} 本书在你的云端书库里也存在。如果是同一本书的副本，没问题；
                    如果那本其实属于别的账号，同步时会被拒绝，请先确认书的归属。
                  </div>
                )}
              </div>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <Btn variant="primary" onClick={() => void runImport()} disabled={busy !== ''}>
                {busy === 'import' ? '导入中…' : '先备份再导入'}
              </Btn>
              <Btn
                variant="ghost"
                onClick={() => {
                  setPending(null)
                  setMine(null)
                  setClash(null)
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
