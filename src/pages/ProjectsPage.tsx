import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now } from '../db/db'
import { seedDemo } from '../db/seed'
import { exportBackup } from '../lib/backup'
import { useApp } from '../store/app'
import { Badge, Btn, Field, Input, PageHeader } from '../components/ui'
import { countWords } from '../lib/rules'
import { deleteProject } from '../lib/projects'
import type { Project } from '../db/types'

export function ProjectsPage() {
  const navigate = useNavigate()
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const setCurrentProject = useApp((s) => s.setCurrentProject)
  const lastExportAt = useApp((s) => s.lastExportAt)
  const setLastExport = useApp((s) => s.setLastExport)
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [exporting, setExporting] = useState(false)

  const projects = useLiveQuery(() => db.projects.orderBy('updatedAt').reverse().toArray(), [])
  const chapters = useLiveQuery(() => db.chapters.toArray(), [])

  const stats = useMemo(() => {
    const map = new Map<number, { words: number; done: number; total: number }>()
    for (const c of chapters ?? []) {
      const s = map.get(c.projectId) ?? { words: 0, done: 0, total: 0 }
      s.words += countWords(c.content)
      s.total += 1
      if (c.status === 'done') s.done += 1
      map.set(c.projectId, s)
    }
    return map
  }, [chapters])

  const create = async () => {
    const name = title.trim() || '未命名作品'
    const t = now()
    const project: Project = {
      title: name,
      genreGroup: '',
      subGenres: [],
      tags: [],
      pitch: '',
      channel: '',
      targetWords: 1000000,
      chapterWords: 2000,
      dailyWords: 6000,
      stockWords: 0,
      startDate: new Date().toISOString().slice(0, 10),
      createdAt: t,
      updatedAt: t,
    }
    const id = (await db.projects.add(project)) as number
    setCurrentProject(id)
    setCreating(false)
    setTitle('')
    navigate('/setup')
  }

  const seed = async () => {
    setBusy(true)
    try {
      const id = await seedDemo()
      setCurrentProject(id)
      navigate('/chapters')
    } finally {
      setBusy(false)
    }
  }

  const backupAge = useMemo(() => {
    if (!lastExportAt) return null
    const days = Math.floor((Date.now() - lastExportAt) / 86400000)
    return days
  }, [lastExportAt])

  const doExport = async () => {
    setExporting(true)
    try {
      await exportBackup()
      setLastExport(Date.now())
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="项目库"
        desc="一个项目 = 一本书。所有设定、大纲、细纲、正文都挂在项目下，互不串味。"
        actions={
          <>
            <Btn onClick={seed} disabled={busy}>
              {busy ? '载入中…' : '载入示例数据'}
            </Btn>
            <Btn variant="primary" onClick={() => setCreating(true)}>
              + 新建项目
            </Btn>
          </>
        }
      />

      {!!projects?.length && (backupAge === null || backupAge >= 7) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
          <div className="text-[11px] leading-relaxed text-amber-900">
            <span className="font-semibold">
              {backupAge === null ? '还没导出过备份。' : `上次导出是 ${backupAge} 天前。`}
            </span>{' '}
            清浏览器数据、换电脑、无痕窗口都会让这里的内容消失，导出成 JSON 才搬得走。
          </div>
          <Btn variant="outline" onClick={doExport} disabled={exporting} className="shrink-0 bg-surface">
            {exporting ? '导出中…' : '现在导出'}
          </Btn>
        </div>
      )}

      {creating && (
        <div className="rounded-xl border border-line bg-surface p-5">
          <Field label="书名（可先随便写，后面在⑧运营里再定）" required>
            <Input
              autoFocus
              value={title}
              placeholder="例如：我在规则怪谈里当物业"
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && create()}
            />
          </Field>
          <div className="mt-4 flex justify-end gap-2">
            <Btn variant="ghost" onClick={() => setCreating(false)}>
              取消
            </Btn>
            <Btn variant="primary" onClick={create}>
              创建并进入选题
            </Btn>
          </div>
        </div>
      )}

      {!projects?.length ? (
        <div className="rounded-xl border border-line bg-surface p-6">
          <div className="text-sm font-semibold">还没有项目</div>
          <ol className="mt-3 space-y-2 text-xs leading-relaxed text-ink-soft">
            <li>1. 点右上角「+ 新建项目」，书名先随便写，后面在 ① 选题再定。</li>
            <li>2. 不确定每一步该填什么，就点「载入示例数据」看一遍完整的一本书，看完直接删掉。</li>
            <li>3. 以前导出过 JSON？点左下角「恢复」把旧数据搬回来（会覆盖当前空库，导入前自动备份一份）。</li>
          </ol>
          <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-3">
            <Btn variant="primary" onClick={() => setCreating(true)}>
              + 新建第一本
            </Btn>
            <Btn variant="outline" onClick={seed} disabled={busy}>
              载入示例数据
            </Btn>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-ink-soft/85">
            数据只存在这台浏览器里，不会上传到任何服务器，所以也只有在这里能看到。
          </p>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {projects.map((p) => {
            const s = stats.get(p.id!)
            const pct = p.targetWords ? Math.min(100, ((s?.words ?? 0) / p.targetWords) * 100) : 0
            return (
              <div key={p.id} className="group rounded-xl border border-line bg-surface p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold">{p.title}</h3>

                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Btn
                      variant={confirmId === p.id ? 'danger' : 'ghost'}
                      className="w-[4.25rem] px-1.5 py-1"
                      onClick={async () => {
                        // 不弹原生 confirm：它会冻结整个渲染进程，键盘和自动化都点不到
                        if (confirmId !== p.id) {
                          setConfirmId(p.id!)
                          return
                        }
                        setConfirmId(null)
                        await deleteProject(p.id!)
                        if (useApp.getState().currentProjectId === p.id) setCurrentProject(null)
                      }}
                    >
                      {confirmId === p.id ? '确认删除' : '删除'}
                    </Btn>
                    <Btn
                      variant="primary"
                      onClick={() => {
                        setCurrentProject(p.id!)
                        navigate('/setup')
                      }}
                    >
                      进入
                    </Btn>
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1">
                  {p.genreGroup ? <Badge tone="brand">{p.genreGroup}</Badge> : <Badge tone="danger">未选题</Badge>}
                  {p.subGenres.map((x) => (
                    <Badge key={x}>{x}</Badge>
                  ))}
                  {p.channel && <Badge>{p.channel}</Badge>}
                </div>

                <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-ink-soft">
                  {p.pitch || '卖点还没写。到①选题把它压成一句话。'}
                </p>

                <div className="mt-4 space-y-1.5">
                  <div className="h-1 overflow-hidden rounded-full bg-line">
                    <div className="bar-grow h-full min-w-[2px] rounded-full bg-brand" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="flex justify-between text-[10px] text-ink-soft/85">
                    <span>
                      {(s?.words ?? 0).toLocaleString()} / {p.targetWords.toLocaleString()} 字
                    </span>
                    <span>
                      细纲 {s?.total ?? 0} 章 · 定稿 {s?.done ?? 0} 章
                    </span>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
