import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { projectsByRecent } from '../db/queries'
import { applyBackup, exportBackup, readBackupFile, statsOf, type BackupPayload, type BackupStats } from '../lib/backup'
import { countWords } from '../lib/rules'
import { applyTheme, readTheme, saveTheme, type Theme } from '../lib/theme'
import { useApp } from '../store/app'
import { requestSave } from '../lib/save'
import { toast } from '../lib/toast'
import { GROUP_EXTRAS, SHORTCUTS, STAGES } from '../lib/stages'
import { lastUsername, readSettings } from '../lib/sync'
import { CommandPalette } from './CommandPalette'
import { ThemeMenu } from './ThemeMenu'
import { ShortcutsHelp } from './ShortcutsHelp'
import { Btn, Kbd } from './ui'
import { KeyCaps } from './KeyCaps'

/** 侧栏按「这件事在什么阶段」分组，比九个数排成一条更像工作流 */
const GROUPS: { label: string; items: string[] }[] = [
  { label: '立项', items: ['/setup', '/verify', '/direction'] },
  { label: '成书', items: ['/setting', '/characters', '/outline', '/foreshadows', '/chapters'] },
  { label: '成稿', items: ['/manuscript', '/ops', '/revision'] },
]

/** 窄屏底部 4 个高频入口 + 「更多」开抽屉：手机上拇指够得着的地方只放真正每天用的 */
const TABS = [
  { to: '/overview', icon: '◧', label: '总览' },
  { to: '/chapters', icon: '⑥', label: '细纲' },
  { to: '/manuscript', icon: '⑦', label: '正文' },
  { to: '/ops', icon: '⑧', label: '运营' },
]

function SidebarContent({
  projectsCount,
  aiOn,
  projectTitle,
  projectMeta,
  words,
  targetWords,
  done,
  onExport,
  onImportClick,
  onNavigate,
}: {
  projectsCount: number
  aiOn: boolean
  projectTitle?: string
  projectMeta?: string
  words: number
  targetWords: number
  done: string[]
  onExport: () => void
  onImportClick: () => void
  onNavigate?: () => void
}) {
  /** 选中态不在这里写：NavLink 会带 aria-current="page"，由 .nav-link 在 CSS 里画左侧竖条与底色 */
  const link =
    'nav-link flex items-center gap-2.5 rounded-lg py-[7px] pl-3 pr-2.5 text-[13px] text-ink-soft transition-colors duration-150 hover:bg-surface/70 hover:text-ink'
  const pct = targetWords > 0 ? Math.min(100, (words / targetWords) * 100) : 0

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-4 pb-3.5 pt-4">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-brand text-[15px] font-semibold text-surface shadow-[0_8px_18px_-10px_rgba(0,0,0,.55)]">
          坊
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-semibold leading-tight tracking-tight">小说工坊</span>
          <span className="mt-0.5 block truncate text-[10px] leading-none text-ink-soft/85">创作管理系统</span>
        </span>
      </div>

      {projectTitle && (
        <NavLink
          to="/overview"
          onClick={onNavigate}
          className="mx-2.5 mb-2.5 block rounded-xl border border-line/70 bg-surface/55 px-3 py-2.5 transition-colors duration-150 hover:border-line hover:bg-surface"
        >
          <div className="truncate text-[13px] font-medium leading-snug text-ink">{projectTitle}</div>
          {projectMeta && <div className="mt-0.5 truncate text-[10px] text-ink-soft/85">{projectMeta}</div>}
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-line">
            <div className="bar-grow h-full min-w-[2px] rounded-full bg-brand" style={{ width: `${Math.max(pct, 0.6)}%` }} />
          </div>
          <div className="mt-1 flex items-center justify-between text-[10px] text-ink-soft/85">
            <span>{words.toLocaleString()} 字</span>
            <span>{pct < 0.1 && words > 0 ? '刚起头' : `${pct.toFixed(1)}%`}</span>
          </div>
        </NavLink>
      )}

      <div className="space-y-0.5 px-2 pb-2">
        <NavLink to="/overview" onClick={onNavigate} className={link}>
          <span className="w-3 text-[11px] text-ink-soft/85">◧</span>
          <span>总览</span>
        </NavLink>
        <NavLink to="/projects" onClick={onNavigate} className={`${link} justify-between`}>
          <span className="flex items-center gap-2">
            <span className="w-3 text-[11px] text-ink-soft/85">▤</span>
            <span>项目库</span>
          </span>
          <span className="text-[10px] text-ink-soft/85">{projectsCount}</span>
        </NavLink>
      </div>

      <nav className="flex-1 overflow-y-auto px-2 py-1 thin-scroll">
        {GROUPS.map((g) => (
          <div key={g.label} className="mb-1.5">
            <div className="flex items-center gap-2 px-3 pb-1 pt-2.5 text-[10px] tracking-[0.14em] text-ink-soft/85">
              <span>{g.label}</span>
              <span className="h-px flex-1 bg-line/70" />
            </div>
            <div className="space-y-0.5">
              {g.items.map((to) => {
                const s = STAGES.find((x) => x.to === to) ?? GROUP_EXTRAS[to]
                const filled = done.includes(to)
                return (
                  <NavLink key={to} to={to} onClick={onNavigate} className={link}>
                    <span className="w-3 text-[11px] text-ink-soft/85">{s.n}</span>
                    <span>{s.label}</span>
                    {/* 修订页没有「填没填」这回事，不给圆点，免得永远是灰的 */}
                    {to !== '/revision' && (
                      <span
                        className={`ml-auto h-1.5 w-1.5 rounded-full transition-[color,background-color,border-color,box-shadow,transform,opacity] ${filled ? 'bg-brand' : 'bg-line'}`}
                        title={filled ? '已有内容' : '还是空的'}
                      />
                    )}
                  </NavLink>
                )
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="space-y-px border-t border-line px-2 py-2">
        <NavLink to="/ai" onClick={onNavigate} className={`${link} justify-between`}>
          <span className="flex items-center gap-2">
            <span className="w-3 text-[11px] text-ink-soft/85">AI</span>
            <span>AI 辅助</span>
          </span>
          <span className={`text-[10px] ${aiOn ? 'text-brand' : 'text-ink-soft/85'}`}>{aiOn ? '开' : '关'}</span>
        </NavLink>
        <NavLink to="/sync" onClick={onNavigate} className={`${link} justify-between`}>
          <span className="flex items-center gap-2">
            <span className="w-3 text-[11px] text-ink-soft/85">⇅</span>
            <span>同步</span>
          </span>
          <span className="text-[10px] text-ink-soft/85">可选</span>
        </NavLink>
        <NavLink to="/login" onClick={onNavigate} className={`${link} justify-between`}>
          <span className="flex items-center gap-2">
            <span className="w-3 text-[11px] text-ink-soft/85">◯</span>
            <span>账号</span>
          </span>
          <span className={`text-[10px] ${readSettings() ? "text-brand" : "text-ink-soft/85"}`}>
            {readSettings() ? lastUsername() || "已登录" : "未登录"}
          </span>
        </NavLink>
      </div>

      <div className="space-y-2 border-t border-line p-3">
        <div className="text-[10px] leading-relaxed text-ink-soft/85">
          数据默认只存本机（IndexedDB）。开了「同步」才会上传；换机器也可以点「备份」导出 JSON。
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 truncate text-[10px] leading-none text-ink-soft/85" title={`构建时间 ${__BUILD_TIME__}`}>
            v0.1 · {__BUILD_ID__}
          </div>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event('nf:help'))}
            title="键盘快捷键（按 ? 也能打开）"
            className="tap shrink-0 rounded border border-line px-1.5 py-0.5 text-[10px] leading-none text-ink-soft/85 transition-[color,background-color,border-color] hover-row"
          >
            ?
          </button>
        </div>
        <div className="flex gap-1.5">
          <Btn variant="outline" className="flex-1 px-1 py-1.5 text-[10px]" onClick={onExport} title="把全库导出成 JSON 备份文件">
            备份
          </Btn>
          <Btn variant="outline" className="flex-1 px-1 py-1.5 text-[10px]" onClick={onImportClick} title="从 JSON 备份恢复（会覆盖当前库）">
            恢复
          </Btn>
        </div>
      </div>
    </div>
  )
}

export function Layout() {
  const currentProjectId = useApp((s) => s.currentProjectId)
  const setCurrentProject = useApp((s) => s.setCurrentProject)
  const setLastExport = useApp((s) => s.setLastExport)
  const lastExportAt = useApp((s) => s.lastExportAt)
  const aiOn = useApp((s) => s.ai.enabled && !!s.ai.apiKey && !!s.ai.model)
  const navigate = useNavigate()
  const location = useLocation()
  const mainRef = useRef<HTMLElement>(null)
  useEffect(() => {
    // 换页回到顶部：否则上一页滚到底，切过去会停在半空
    mainRef.current?.scrollTo({ top: 0 })
  }, [location.pathname])

  // 没有记住的项目（换了浏览器、清了缓存、数据库刚升级完）就落回最近改过的那本，
  // 否则库里有书、页面却说「还没有选择项目」，看着像数据丢了
  useEffect(() => {
    let alive = true
    const pick = async () => {
      const id = useApp.getState().currentProjectId
      if (id != null) {
        const cur = await db.projects.get(id).catch(() => undefined)
        if (cur || !alive) return
      }
      const first = await db.projects.orderBy('updatedAt').reverse().first().catch(() => undefined)
      if (alive && first?.id != null) setCurrentProject(first.id)
    }
    void pick()
    return () => {
      alive = false
    }
  }, [setCurrentProject])
  const [navOpen, setNavOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [theme, setTheme] = useState<Theme>(() => readTheme())
  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  /**
   * 新版本就绪提示：部署后 sw.js 一变，新 Service Worker 立刻接管（skipWaiting + claim），
   * 但页面里跑的还是旧 JS —— 不提醒的话，人可能对着旧逻辑写一整晚。
   * 只提示、不自动刷新：正在打字时被刷一下比旧版本更讨厌。
   */
  const [updateReady, setUpdateReady] = useState(false)
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    // 首次安装也会触发 controllerchange，进来时没有 controller 说明是第一次，跳过它
    let first = !navigator.serviceWorker.controller
    const onCtrl = () => {
      if (first) {
        first = false
        return
      }
      setUpdateReady(true)
    }
    navigator.serviceWorker.addEventListener('controllerchange', onCtrl)
    // GitHub Pages 上 sw.js 会被浏览器缓存约 10 分钟，光等导航不一定及时发现新版本
    const timer = window.setInterval(() => {
      void navigator.serviceWorker.getRegistration().then((r) => r?.update())
    }, 30 * 60 * 1000)
    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', onCtrl)
      window.clearInterval(timer)
    }
  }, [])
  const [pendingImport, setPendingImport] = useState<{
    payload: BackupPayload
    stats: BackupStats
    name: string
  } | null>(null)
  const [importing, setImporting] = useState(false)
  /** 恢复期间一句人话进度：大库要写十几秒，光「导入中…」看着像死了 */
  const [importStep, setImportStep] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const projects = useLiveQuery(() => projectsByRecent(), [])
  const chapterCount = useLiveQuery(() => db.chapters.count(), [], 0)
  const current = projects?.find((p) => p.id === currentProjectId)
  /** 顶栏面包屑的当前页名：直接复用路由表里的中文名，别另起一套 */
  const pageLabel =
    [...STAGES, ...SHORTCUTS].find((s) => s.to === location.pathname)?.label ??
    GROUP_EXTRAS[location.pathname]?.label ??
    (location.pathname === '/projects' ? '项目库' : '总览')

  /** 标签页标题跟着页面走：同时开几个窗口时，能一眼分出哪个是细纲、哪个是正文 */
  useEffect(() => {
    const label =
      [...STAGES, ...SHORTCUTS].find((s) => s.to === location.pathname)?.label ??
      GROUP_EXTRAS[location.pathname]?.label
    const book = current?.title
    document.title = label ? `${label} · ${book || '小说工坊'}` : book || '小说工坊'
  }, [location.pathname, current?.title])
  /**
   * 备份到期提醒：数据只在这台浏览器里，超过 7 天没导出就该说话了。
   * 项目库页自己有一条详细黄条（带「现在导出」），这里只在别的页补一条顶栏提示，
   * 免得同一页出现两次同样的话。
   */
  const backupDays = lastExportAt ? Math.floor((Date.now() - lastExportAt) / 86400000) : null
  const backupDue = !!projects?.length && (backupDays === null || backupDays >= 7)
  const showTopBackup = backupDue && location.pathname !== '/projects'

  /** 侧栏那排小圆点：这一步到底有没有东西，别让人靠记忆猜 */
  const stage = useLiveQuery(async () => {
    if (!currentProjectId) return { words: 0, done: [] as string[] }
    const [project, chars, vols, dir, chs, ops, fs] = await Promise.all([
      db.projects.get(currentProjectId),
      db.characters.where('projectId').equals(currentProjectId).count(),
      db.volumes.where('projectId').equals(currentProjectId).count(),
      db.direction.get(currentProjectId),
      db.chapters.where('projectId').equals(currentProjectId).toArray(),
      db.opsDaily.where('projectId').equals(currentProjectId).count(),
      db.foreshadows.where('projectId').equals(currentProjectId).count(),
    ])
    const words = chs.reduce((s, c) => s + countWords(c.content), 0)
    const done: string[] = []
    if (project?.pitch && project?.topicLine) done.push('/setup')
    if (project?.verdict) done.push('/verify')
    if (dir) done.push('/direction')
    if (chars > 0) done.push('/setting')
    if (vols > 0) done.push('/outline')
    if (chs.length > 0) done.push('/chapters')
    if (words > 0) done.push('/manuscript')
    if (ops > 0) done.push('/ops')
    if (fs > 0) done.push('/foreshadows')
    if (chars > 0) done.push('/characters')
    return { words, done }
  }, [currentProjectId])

  const sidebarProps = {
    projectsCount: projects?.length ?? 0,
    aiOn,
    projectTitle: current?.title,
    projectMeta: current ? `${current.genreGroup} · ${current.channel}` : undefined,
    words: stage?.words ?? 0,
    targetWords: current?.targetWords ?? 0,
    done: stage?.done ?? [],
    onExport: () => void onExport(),
    onImportClick: () => fileRef.current?.click(),
  }


  useEffect(() => {
    if (!navOpen) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setNavOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navOpen])

  /** Ctrl+S：先问过页面再说话 —— 存没存上、有没有冲突，由编辑器回话 */
  const saveViaShortcut = async () => {
    const r = await requestSave()
    if (!r) {
      toast('这一页没有可保存的内容')
      return
    }
    if (r.status === 'saved') toast('已保存', 'ok')
    else if (r.status === 'clean') toast('没有新的改动')
    else if (r.status === 'conflict') toast('另一处已经改过这一章，先处理页面里的冲突提示', 'error')
    else toast(`保存失败：${r.message}`, 'error')
  }

  /** 全局键位。原则：带修饰键的不怕误触，单键只在非输入状态下生效 */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()

      if (mod && key === 'k') {
        e.preventDefault()
        setPaletteOpen((o) => !o)
        return
      }
      if (mod && !e.shiftKey && key === 's') {
        // 不拦的话浏览器会弹「网页另存为」，手一抖就存歪了
        e.preventDefault()
        void saveViaShortcut()
        return
      }
      if (mod && e.shiftKey && key === 'd') {
        e.preventDefault()
        const next = theme === 'dark' ? 'light' : 'dark'
        setTheme(next)
        applyTheme(next)
        saveTheme(next)
        return
      }
      if (e.key === '?' && !typing && !mod) {
        e.preventDefault()
        setHelpOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    // 侧栏「快捷键 ?」按钮也走这里，省得给每个子组件传一遍 setState
    const onHelp = () => setHelpOpen(true)
    window.addEventListener('nf:help', onHelp)
    // 项目库空态那个「导入备份」按钮也走这里：那边没有文件选择器，借这里的隐藏 input
    const onImport = () => fileRef.current?.click()
    window.addEventListener('nf:import', onImport)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('nf:help', onHelp)
      window.removeEventListener('nf:import', onImport)
    }
  }, [theme])
  const onExport = () => {
    exportBackup()
      .then(() => {
        setLastExport(Date.now())
        toast('备份已导出')
      })
      .catch(() => toast('导出失败，刷新后再试'))
  }

  /** 选完文件先不算数：读出内容、算清代价，弹窗让人确认 */
  const onPickFile = async (file: File) => {
    try {
      const payload = await readBackupFile(file)
      setPendingImport({ payload, stats: statsOf(payload), name: file.name })
    } catch (e) {
      toast(e instanceof Error ? e.message : '导入失败')
    }
  }

  const confirmImport = async () => {
    if (!pendingImport) return
    setImporting(true)
    setImportStep('正在把当前库备份一份…')
    try {
      // 先把当前库下成一份 before-import 备份，再清空覆盖
      const backupName = await exportBackup('novel-forge-before-import')
      setLastExport(Date.now())
      setImportStep('正在写入…')
      const res = await applyBackup(pendingImport.payload, (d, t, table) =>
        setImportStep(`正在写入第 ${d}/${t} 张表（${table}）`),
      )
      const first = await db.projects.orderBy('updatedAt').reverse().first()
      setCurrentProject(first?.id ?? null)
      toast(`已导入 ${res.projects} 个项目，原库备份为 ${backupName}`)
      setPendingImport(null)
      setImportStep('')
      navigate('/overview')
      setTimeout(() => window.location.reload(), 600)
    } catch (e) {
      toast(e instanceof Error ? e.message : '导入失败')
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="flex h-full">
      <aside className="tex-panel hidden w-[228px] shrink-0 flex-col bg-paper-deep min-[880px]:flex">
        <SidebarContent {...sidebarProps} />
      </aside>

      {navOpen && (
        <div className="fixed inset-0 z-40 min-[880px]:hidden">
          <div className="absolute inset-0 bg-ink/30" onClick={() => setNavOpen(false)} />
          <aside className="tex-panel relative h-full w-[248px] bg-paper-deep shadow-[var(--elev-3)]">
            <SidebarContent {...sidebarProps} onNavigate={() => setNavOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="hdr-paper sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 px-3 sm:px-7">
          <div className="flex min-w-0 items-center gap-2">
            <button
              onClick={() => setNavOpen(true)}
              className="tap inline-flex h-7 items-center justify-center rounded-md px-1.5 text-base leading-none text-ink-soft hover-solid active:bg-paper-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/60 min-[880px]:hidden"
              aria-label="打开导航"
            >
              ☰
            </button>
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="hidden max-w-[170px] truncate text-[11px] text-ink-soft/85 sm:inline">
                {current?.title ?? '未选择项目'}
              </span>
              <span className="hidden text-[11px] text-ink-soft/85 sm:inline" aria-hidden>
                /
              </span>
              <span className="truncate text-[13.5px] font-semibold tracking-tight">{pageLabel}</span>
            </div>
            {current && (
              <span className="hidden shrink-0 text-[11px] text-ink-soft/85 sm:inline">
                {current.genreGroup} · {current.subGenres.join(' / ')} · {current.channel}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2 text-[11px] text-ink-soft/85">
            <button
              onClick={() => setPaletteOpen(true)}
              className="tap inline-flex h-7 items-center justify-center gap-1 rounded-md px-1.5 leading-none text-ink-soft/85 transition-[color,background-color] hover-solid hover:text-ink active:bg-paper-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/60"
              title="跳转页面 / 章节 / 项目（Ctrl 或 ⌘ + K）"
              aria-label="打开跳转面板"
            >
              <svg
                aria-hidden
                viewBox="0 0 16 16"
                className="h-3.5 w-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              >
                <circle cx="7" cy="7" r="4.2" />
                <path d="M10.2 10.2 13.5 13.5" />
              </svg>
              {/* 用 Kbd 而不是手写 kbd：按住 Ctrl 时这枚也跟着沉下去 */}
              <span className="hidden items-center gap-0.5 min-[880px]:inline-flex">
                <Kbd>Ctrl</Kbd>
                <Kbd>K</Kbd>
              </span>
            </button>
            {current && <span className="hidden sm:inline">目标 {current.targetWords.toLocaleString()} 字</span>}
            {showTopBackup && (
              <>
                <button
                  onClick={() => void onExport()}
                  className="tap inline-flex h-7 items-center justify-center rounded-md border border-amber-300 bg-amber-50/70 px-1.5 text-[10px] leading-none text-amber-800 transition-[background-color,border-color] hover:bg-amber-50 active:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/60 sm:hidden"
                  title={backupDays === null ? '还没导出过备份' : `上次导出是 ${backupDays} 天前`}
                  aria-label="备份到期，点击导出"
                >
                  ⚠
                </button>
                <button
                  onClick={() => void onExport()}
                  className="tap hidden h-7 items-center justify-center gap-1 rounded-md border border-amber-300 bg-amber-50/70 px-2 text-[10px] leading-none text-amber-800 transition-[background-color,border-color] hover:bg-amber-50 active:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/60 sm:inline-flex"
                  title="数据只在这台浏览器里，导出 JSON 才有第二份；点一下直接导"
                >
                  <span aria-hidden>⚠</span>
                  <span>{backupDays === null ? '还没备份' : `${backupDays} 天未备份`}</span>
                </button>
              </>
            )}
            <ThemeMenu />
            <button
              onClick={() => {
                const next = theme === 'dark' ? 'light' : 'dark'
                setTheme(next)
                applyTheme(next)
                saveTheme(next)
              }}
              className="tap inline-flex h-7 items-center justify-center rounded-md px-1.5 text-sm leading-none text-ink-soft hover-solid active:bg-paper-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/60"
              aria-label={theme === 'dark' ? '切到浅色' : '切到深色'}
              title={theme === 'dark' ? '切到浅色' : '切到深色'}
            >
              {theme === 'dark' ? '☀' : '☾'}
            </button>
          </div>
        </header>

        {/* 新版本提示贴在顶栏下沿、占一行高度。原来是 fixed 在右上角的浮层，
            正好压在封面右上角的统计上，每次部署完还必出现一次。 */}
        {updateReady && (
          <div className="flex shrink-0 items-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] leading-none text-amber-900 sm:px-5">
            <span className="min-w-0 flex-1 truncate">
              有新版本了 —— 这一页还是旧的，刷新后才用上新的。
            </span>
            <button
              onClick={() => window.location.reload()}
              className="shrink-0 rounded-md border border-amber-300 bg-surface px-2 py-1 text-[10px] font-medium text-amber-900 transition-[background-color,border-color,color] hover:bg-amber-100"
            >
              刷新
            </button>
            <button
              onClick={() => setUpdateReady(false)}
              className="shrink-0 rounded-md px-1 text-[13px] leading-none text-amber-900/55 transition-colors hover:text-amber-900"
              aria-label="先不刷新"
              title="先不刷新"
            >
              ×
            </button>
          </div>
        )}

        <main ref={mainRef} className="thin-scroll min-h-0 flex-1 overflow-y-auto bg-[radial-gradient(circle_at_16%_-12%,var(--paper-glow)_0%,transparent_58%)] px-3 pb-20 pt-4 sm:px-7 sm:pt-6 min-[880px]:pb-6">
          <div key={location.pathname} className="page-enter mx-auto max-w-[1320px]">
            <Outlet />
          </div>
        </main>
      </div>

      {/* 手机底部导航：只在窄屏出现，桌面靠左侧栏 */}
      <nav className="foot-paper fixed inset-x-0 bottom-0 z-30 flex pb-[env(safe-area-inset-bottom)] min-[880px]:hidden">
        {TABS.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            className={({ isActive }) =>
              `flex flex-1 flex-col items-center gap-0.5 py-2 transition-[color,background-color,border-color,box-shadow,transform,opacity] ${
                isActive ? 'font-medium text-brand' : 'text-ink-soft/85 active:text-ink-soft'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span className={`text-[13px] leading-none ${isActive ? '' : 'opacity-70'}`}>{tab.icon}</span>
                <span className="text-[10px] leading-none">{tab.label}</span>
              </>
            )}
          </NavLink>
        ))}
        <button
          onClick={() => setNavOpen(true)}
          className="flex flex-1 flex-col items-center gap-0.5 py-2 text-ink-soft/85 transition-[color,background-color,border-color,box-shadow,transform,opacity] active:text-ink-soft"
          aria-label="打开全部功能"
        >
          <span className="text-[13px] leading-none opacity-70">☰</span>
          <span className="text-[10px] leading-none">更多</span>
        </button>
      </nav>

      <input
        ref={fileRef}
        type="file"
        accept="application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void onPickFile(f)
          e.target.value = ''
        }}
      />

      {pendingImport && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4">
          <div className="w-full max-w-[460px] rounded-2xl border border-line bg-surface p-5 shadow-xl">
            <div className="text-sm font-semibold">导入会覆盖当前库</div>
            <p className="mt-1 text-[11px] leading-relaxed text-ink-soft">
              这一步是「清空后再灌」，不是合并。为防手滑，点导入时会先把当前库自动下载成一份
              <code className="mx-1 rounded-md bg-paper-deep px-1">novel-forge-before-import-*.json</code>
              ，出事了能从它恢复。
            </p>

            <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
              <div className="rounded-lg border border-line bg-paper/60 px-3 py-2">
                <div className="text-ink-soft">将导入（{pendingImport.name}）</div>
                <div className="mt-1 font-medium">
                  {pendingImport.stats.projects} 个项目 · {pendingImport.stats.chapters} 章 ·{' '}
                  {pendingImport.stats.words.toLocaleString()} 字
                </div>
              </div>
              <div className="rounded-lg border border-line bg-paper/60 px-3 py-2">
                <div className="text-ink-soft">当前库（会被覆盖）</div>
                <div className="mt-1 font-medium">
                  {projects?.length ?? 0} 个项目 · {chapterCount} 章
                </div>
              </div>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <Btn variant="ghost" onClick={() => setPendingImport(null)} disabled={importing}>
                取消
              </Btn>
              <Btn variant="primary" onClick={confirmImport} disabled={importing}>
                {importing ? importStep || '导入中…' : '先备份再导入'}
              </Btn>
            </div>
          </div>
        </div>
      )}


      {/* 按住修饰键时，全站键帽跟着沉 —— 挂在这里，任何页面都吃得到 */}
      <KeyCaps />

      {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)} />}
      {helpOpen && <ShortcutsHelp onClose={() => setHelpOpen(false)} />}

    </div>
  )
}

