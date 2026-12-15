import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { projectsByRecent } from '../db/queries'
import { getSyncState, subscribeSync, syncNow, type AutoSyncState } from '../lib/autosync'
import { seedWordTally, useProjectWords } from '../lib/wordTally'
import { applyTheme, readTheme, saveTheme, type Theme } from '../lib/theme'
import { useApp } from '../store/app'
import { requestSave } from '../lib/save'
import { toast } from '../lib/toast'
import { GROUP_EXTRAS, SHORTCUTS, STAGES } from '../lib/stages'
import { getStageStatuses } from '../lib/stageStatus'
import { cloudStatus, type CloudStatus, type CloudTone } from '../lib/syncStatus'
import { getDirectionStatus } from '../lib/direction'
import { styleOfContent } from '../lib/textSignals'
import { useAuth } from '../lib/useAuth'
import { APP_VERSION } from '../lib/appInfo'
import { exportBackup } from '../lib/backup'
import { CommandPalette } from './CommandPalette'
import { AccountMenu } from './AccountMenu'
import { CollabSlot } from './CollabSlot'
import { UpdateBanner } from './UpdateBanner'
import { ThemeMenu } from './ThemeMenu'
import { ShortcutsHelp } from './ShortcutsHelp'
import { Kbd } from './ui'
import { KeyCaps } from './KeyCaps'
import { NavIcon } from './icons'

/** 侧栏按「这件事在什么阶段」分组，比九个数排成一条更像工作流 */
const GROUPS: { label: string; items: string[] }[] = [
  { label: '立项', items: ['/setup', '/direction'] },
  { label: '成书', items: ['/setting', '/characters', '/outline', '/foreshadows', '/timeline', '/materials', '/chapters'] },
  { label: '成稿', items: ['/manuscript', '/ops', '/revision', '/ai'] },
  // 对标榜单是可选调研，不占立项主流程，沉到末尾「可选」；平时从方向页或 Ctrl+K 进入
  { label: '可选', items: ['/verify'] },
]

/** 窄屏底部 4 个高频入口 + 「更多」开抽屉：手机上拇指够得着的地方只放真正每天用的 */
const TABS = [
  { to: '/overview', label: '总览' },
  { to: '/chapters', label: '细纲' },
  { to: '/manuscript', label: '正文' },
  { to: '/ops', label: '运营' },
]

/** 「已存到云端 · 12 秒前」这类人话，别让人盯着一个图标猜 */
function syncLabel(s: AutoSyncState): { text: string; tone: string } {
  if (__SINGLE_FILE__) return { text: '离线版：改动只存在这台电脑', tone: 'bg-line' }
  if (s.phase === 'off') return { text: '未登录，登录后写下的每一笔都存到账号里', tone: 'bg-line' }
  if (s.phase === 'syncing') return { text: '正在存到云端…', tone: 'bg-brand animate-pulse' }
  if (s.phase === 'offline') return { text: '暂时离线，改动先攒着，联网后自动补上', tone: 'bg-amber-500' }
  if (s.error) return { text: `云端提示：${s.error}`, tone: 'bg-amber-500' }
  if (s.merges.length > 0 || s.blocked > 0) {
    const parts: string[] = []
    if (s.merges.length > 0) parts.push(`${s.merges.length} 处改动被云端新版本覆盖，原稿已留档`)
    if (s.blocked > 0) parts.push(`${s.blocked} 条旧稿因云端已删除而作废`)
    return { text: `${parts.join('；')}，可到设置·同步查看明细`, tone: 'bg-amber-500' }
  }
  if (!s.at) return { text: '书都在云端，改完自动存', tone: 'bg-brand' }
  const sec = Math.max(0, Math.floor((Date.now() - s.at) / 1000))
  const ago = sec < 10 ? '刚刚' : sec < 60 ? `${sec} 秒前` : sec < 3600 ? `${Math.floor(sec / 60)} 分钟前` : `${Math.floor(sec / 3600)} 小时前`
  return { text: `已存到云端 · ${ago}`, tone: 'bg-brand' }
}

function useSyncState(): AutoSyncState {
  const [s, setS] = useState<AutoSyncState>(() => getSyncState())
  useEffect(() => subscribeSync(setS), [])
  return s
}

function SidebarContent({
  projectsCount,
  projectTitle,
  projectMeta,
  words,
  targetWords,
  done,
  sync,
  onNavigate,
  onOpenPalette,
  backup,
}: {
  projectsCount: number
  projectTitle?: string
  projectMeta?: string
  words: number
  targetWords: number
  done: string[]
  sync: AutoSyncState
  onNavigate?: () => void
  onOpenPalette?: () => void
  /** 该整库导出了：数据只在本机，浏览器清一次站点数据就全没 */
  backup?: { days: number | null; busy: boolean; go: () => void; later: () => void }
}) {
  /** 选中态不在这里写：NavLink 会带 aria-current="page"，由 .nav-link 在 CSS 里画左侧竖条与底色 */
  const link =
    'nav-link flex items-center gap-2.5 rounded-lg py-[7px] pl-3 pr-2.5 text-body text-ink-soft transition-colors duration-150 hover:bg-surface/70 hover:text-ink'
  const pct = targetWords > 0 ? Math.min(100, (words / targetWords) * 100) : 0
  const { signed, who } = useAuth()
  const { text: syncText, tone: syncTone } = syncLabel(sync)

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-4 pb-3.5 pt-4">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-brand text-[15px] font-semibold text-surface shadow-[0_8px_18px_-10px_rgba(0,0,0,.55)]">
          墨
        </span>
        <span className="min-w-0">
          <span className="block truncate text-body font-semibold leading-tight tracking-tight">墨稿</span>
          <span className="mt-0.5 block truncate text-xs leading-none text-ink-soft/85">创作管理系统</span>
        </span>
      </div>

      {projectTitle && (
        <NavLink
          to="/overview"
          onClick={onNavigate}
          className="mx-2.5 mb-2.5 block rounded-xl border border-line/70 bg-surface/55 px-3 py-2.5 transition-colors duration-150 hover:border-line hover:bg-surface"
        >
          <div className="truncate text-body font-medium leading-snug text-ink">{projectTitle}</div>
          {projectMeta && <div className="mt-0.5 truncate text-xs text-ink-soft/85">{projectMeta}</div>}
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-line">
            <div
              className={`bar-grow h-full rounded-full bg-brand ${targetWords > 0 ? 'min-w-[2px]' : ''}`}
              style={{ width: `${targetWords > 0 ? Math.max(pct, 0.6) : 0}%` }}
            />
          </div>
          <div className="mt-1 flex items-center justify-between text-xs text-ink-soft/85">
            <span>{words.toLocaleString()} 字</span>
            <span>{targetWords > 0 ? (pct < 0.1 && words > 0 ? '刚起头' : `${pct.toFixed(1)}%`) : '未设目标'}</span>
          </div>
        </NavLink>
      )}

      <div className="space-y-0.5 px-2 pb-2">
        <NavLink to="/overview" onClick={onNavigate} className={link}>
          <NavIcon to="/overview" className="w-3.5 h-3.5 shrink-0 text-ink-soft/85" />
          <span>总览</span>
        </NavLink>
        <NavLink to="/projects" onClick={onNavigate} className={`${link} justify-between`}>
          <span className="flex items-center gap-2">
            <NavIcon to="/projects" className="w-3.5 h-3.5 shrink-0 text-ink-soft/85" />
            <span>项目库</span>
          </span>
          <span className="text-xs text-ink-soft/85">{projectsCount}</span>
        </NavLink>
        <button
          type="button"
          onClick={onOpenPalette}
          className={`${link} justify-between`}
          title="跳转页面 / 章节 / 项目（Ctrl 或 ⌘ + K）"
        >
          <span className="flex items-center gap-2">
            <svg
              aria-hidden
              viewBox="0 0 16 16"
              className="w-3.5 h-3.5 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            >
              <circle cx="7" cy="7" r="4.2" />
              <path d="M10.2 10.2 13.5 13.5" />
            </svg>
            <span>搜索</span>
          </span>
          <span className="flex items-center gap-0.5">
            <Kbd>Ctrl</Kbd>
            <Kbd>K</Kbd>
          </span>
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-2 py-1 thin-scroll">
        {GROUPS.map((g) => (
          <div key={g.label} className="mb-1.5">
            <div className="flex items-center gap-2 px-3 pb-1 pt-2.5 text-xs font-semibold tracking-[0.14em] text-ink-soft/85">
              <span>{g.label}</span>
              <span className="h-px flex-1 bg-line/70" />
            </div>
            <div className="space-y-0.5">
              {g.items.map((to) => {
                const s = STAGES.find((x) => x.to === to) ?? GROUP_EXTRAS[to]
                const filled = done.includes(to)
                return (
                  <NavLink key={to} to={to} onClick={onNavigate} className={link}>
                    <NavIcon to={to} className="w-3.5 h-3.5 shrink-0 text-ink-soft/85" />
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
        <NavLink to="/settings" onClick={onNavigate} className={`${link} justify-between`}>
          <span className="flex items-center gap-2">
            <NavIcon to="/settings" className="w-3.5 h-3.5 shrink-0 text-ink-soft/85" />
            <span>设置</span>
          </span>
          <span className={`text-xs ${signed ? 'text-brand' : 'text-ink-soft/85'}`}>
            {__SINGLE_FILE__ ? '离线版' : signed ? who || '已登录' : '未登录'}
          </span>
        </NavLink>
      </div>

      {backup && (
        <div className="mx-2 mb-2 rounded-lg border border-brand/35 bg-brand/[0.06] px-2.5 py-2">
          <div className="text-xs leading-relaxed text-ink">
            {backup.days === null ? '这本书还没整库导出过' : `上次整库导出在 ${backup.days} 天前`}
            <span className="text-ink-soft/85"> · 数据只在本机</span>
          </div>
          <div className="mt-1.5 flex items-center gap-1.5">
            <button
              type="button"
              onClick={backup.go}
              disabled={backup.busy}
              className="rounded border border-brand/45 px-1.5 py-0.5 text-xs leading-none text-brand transition-colors hover:bg-brand/10 disabled:opacity-60"
            >
              {backup.busy ? '导出中…' : '导出一份'}
            </button>
            <button
              type="button"
              onClick={backup.later}
              className="rounded px-1 py-0.5 text-xs leading-none text-ink-soft/85 hover:text-ink"
            >
              七天后再说
            </button>
          </div>
        </div>
      )}

      <div className="space-y-2 border-t border-line p-3">
        <div className="flex items-start gap-1.5 text-xs leading-relaxed text-ink-soft/85">
          <span className={`mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full ${syncTone}`} />
          <span>{syncText}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 truncate text-xs leading-none text-ink-soft/85" title={`构建时间 ${__BUILD_TIME__}`}>
            v{APP_VERSION} · {__BUILD_ID__}
          </div>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event('nf:help'))}
            title="键盘快捷键（按 ? 也能打开）"
            className="tap shrink-0 rounded border border-line px-1.5 py-0.5 text-xs leading-none text-ink-soft/85 transition-[color,background-color,border-color] hover-row"
          >
            ?
          </button>
        </div>
{!__SINGLE_FILE__ && (
          <button
            type="button"
            onClick={() => syncNow()}
            className="w-full rounded border border-line px-2 py-1.5 text-xs leading-none text-ink-soft/85 transition-[color,background-color,border-color] hover-row"
            title="不必等自动同步，立刻跟云端对一次"
          >
            立即对齐云端
          </button>
        )}
      </div>
    </div>
  )
}

/** 顶栏状态只借颜色分轻重，不靠红黄绿三盏灯吓人：琥珀点 = 有一批字还压在本机 */
const CLOUD_TONE: Record<CloudTone, { text: string; dot: string }> = {
  ok: { text: 'text-brand', dot: 'bg-brand' },
  warn: { text: 'text-ink', dot: 'bg-amber-500' },
  muted: { text: 'text-ink-soft/85', dot: 'bg-line' },
  busy: { text: 'text-brand', dot: 'bg-brand animate-pulse' },
}

export function Layout() {
  const currentProjectId = useApp((s) => s.currentProjectId)
  const setCurrentProject = useApp((s) => s.setCurrentProject)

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
      // 选最近写作的那本，不用 updatedAt：否则改个标签就可能把当前书换掉
      const first = (await projectsByRecent().catch(() => []))[0]
      if (alive && first?.id != null) setCurrentProject(first.id)
    }
    void pick()
    return () => {
      alive = false
    }
  }, [setCurrentProject])
  const [navOpen, setNavOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  /* 面板关掉后把光标还给打开它的人：从正文 Ctrl+K 查完，Esc 回到正文接着写 */
  const paletteInvoker = useRef<HTMLElement | null>(null)
  const paletteOpenRef = useRef(false)
  const openPalette = () => {
    paletteInvoker.current = document.activeElement as HTMLElement | null
    paletteOpenRef.current = true
    setPaletteOpen(true)
  }
  const closePalette = () => {
    paletteOpenRef.current = false
    setPaletteOpen(false)
    const el = paletteInvoker.current
    // 等面板真正卸掉再还焦点，否则焦点会跟着卸载动作一起丢
    requestAnimationFrame(() => {
      if (el?.isConnected) el.focus()
    })
  }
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
  const sync = useSyncState()
  /* 全库待推条数：不区分项目 —— 顶栏回答的是「这台机器还有多少字没上去」 */
  const pendingWrites = useLiveQuery(() => db.outbox.count(), [])
  // 单文件离线版：没有云端也没有账号，顶栏不摆「本机 / 待推」，直接说清楚数据在哪
  const cloud: CloudStatus = __SINGLE_FILE__
    ? {
        text: '离线版',
        short: '离线',
        title: '单文件离线版：所有内容只存在这台电脑的浏览器里，不上云、不用登录；换电脑请用设置页的整库导出',
        tone: 'muted',
      }
    : cloudStatus({
        phase: sync.phase,
        error: sync.error,
        pending: pendingWrites ?? null,
        online: typeof navigator === 'undefined' ? undefined : navigator.onLine,
      })

  const projects = useLiveQuery(() => projectsByRecent(), [])
  const current = projects?.find((p) => p.id === currentProjectId)

  // 云端刚拉下来的书：库里一有书就落回最近那本，别停在上面的「未选择项目」
  useEffect(() => {
    if (!currentProjectId && projects?.length && projects[0].id != null) setCurrentProject(projects[0].id)
  }, [currentProjectId, projects, setCurrentProject])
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
    document.title = label ? `${label} · ${book || '墨稿'}` : book || '墨稿'
  }, [location.pathname, current?.title])


  /** 侧栏那排小圆点：这一步到底有没有东西，别让人靠记忆猜；口径统一走 stageStatus 纯函数 */
  const stage = useLiveQuery(async () => {
    if (!currentProjectId) return { statuses: [] as ReturnType<typeof getStageStatuses>, extras: [] as string[] }
    const [project, chars, vols, dir, ops, fs, dims, tls, fingers, powers, terms, cons, nums, retention, chapters] = await Promise.all([
      db.projects.get(currentProjectId),
      db.characters.where('projectId').equals(currentProjectId).count(),
      db.volumes.where('projectId').equals(currentProjectId).count(),
      db.direction.get(currentProjectId),
      db.opsDaily.where('projectId').equals(currentProjectId).count(),
      db.foreshadows.where('projectId').equals(currentProjectId).count(),
      db.worldDims.where('projectId').equals(currentProjectId).count(),
      db.timeline.where('projectId').equals(currentProjectId).count(),
      db.goldenFingers.where('projectId').equals(currentProjectId).count(),
      db.powerSystems.get(currentProjectId),
      db.terms.where('projectId').equals(currentProjectId).count(),
      db.constraints.where('projectId').equals(currentProjectId).count(),
      db.numericFacts.where('projectId').equals(currentProjectId).count(),
      db.retention.where('projectId').equals(currentProjectId).count(),
      // 章节只取元数据判断有没有内容；正文一个字都不读：字数走 wordTally 的增量账本
      db.chapters.where('projectId').equals(currentProjectId).toArray(),
    ])
    // 侧栏与方向页同一个函数：填满且有红线，这一步不算完成
    const dirP = getDirectionStatus(dir, project, chapters, [], styleOfContent(chapters))
    const settingFilled = [dims, tls, fingers, chars, powers?.tiers?.length ?? 0, terms, cons, nums].filter((n) => n > 0).length
    const statuses = getStageStatuses({
      project,
      chapters,
      characterCount: chars,
      volumeCount: vols,
      dirDone: dirP.completion.done,
      dirTotal: dirP.completion.total,
      dirBlocking: dirP.blocking.length,
      opsDays: ops,
      retentionCount: retention,
      foreshadowCount: fs,
      settingFilled,
    })
    // 九阶段之外的附加项（人物/伏笔/年表）：有记录就点亮圆点
    const extras = [
      ...(chars > 0 ? ['/characters'] : []),
      ...(fs > 0 ? ['/foreshadows'] : []),
      ...(tls > 0 ? ['/timeline'] : []),
    ]
    return { statuses, extras }
  }, [currentProjectId])

  // 字数由增量账本供，不再随每次保存重扫全书
  useEffect(() => {
    if (currentProjectId != null) seedWordTally(currentProjectId)
  }, [currentProjectId])
  const words = useProjectWords(currentProjectId)
  const done = [
    ...(stage?.statuses ?? []).filter((s) => s.started).map((s) => s.to),
    ...(stage?.extras ?? []),
  ]
  if (words > 0 && !done.includes('/manuscript')) done.push('/manuscript')

  /**
   * 该整库导出了。数据只在本机，浏览器清一次站点数据就全没，而这三年里
   * 唯一不可逆的失败就是「库没了」。所以不催别的，只催这一件事。
   * now 取挂载时刻：这是「打开应用时」的判断，不需要秒级刷新。
   */
  const lastExportAt = useApp((s) => s.lastExportAt)
  const [nowAt] = useState(() => Date.now())
  const [backupBusy, setBackupBusy] = useState(false)
  const [nudgeLater, setNudgeLater] = useState(() => {
    const t = Number(localStorage.getItem('nf:backupNudgeAt') || 0)
    return t > 0 && Date.now() - t < 7 * 864e5
  })
  const backupDays = lastExportAt ? Math.floor((nowAt - lastExportAt) / 864e5) : null
  // 从没导出过的书：写到 1000 字就先提醒留一份本机备份；已导出过的：满 5000 字且距上次导出满 7 天再催。
  const needBackup = !nudgeLater && (backupDays === null ? words >= 1000 : words >= 5000 && backupDays >= 7)
  const doBackup = async () => {
    if (backupBusy) return
    setBackupBusy(true)
    try {
      const name = await exportBackup()
      toast(`已导出 ${name}`, 'ok')
    } catch (e) {
      toast(e instanceof Error ? e.message : '导出失败', 'error')
    } finally {
      setBackupBusy(false)
    }
  }
  const snoozeBackup = () => {
    localStorage.setItem('nf:backupNudgeAt', String(Date.now()))
    setNudgeLater(true)
  }

  const sidebarProps = {
    projectsCount: projects?.length ?? 0,
    projectTitle: current?.title,
    projectMeta: current ? `${current.genreGroup} · ${current.channel}` : undefined,
    words,
    targetWords: current?.targetWords ?? 0,
    done,
    sync,
    onOpenPalette: openPalette,
    backup: needBackup
      ? { days: backupDays, busy: backupBusy, go: () => void doBackup(), later: snoozeBackup }
      : undefined,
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
    else if (r.status === 'clean') toast(r.snapshotted ? '内容没变，已留一个存档点' : '没有新的改动')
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
        if (paletteOpenRef.current) closePalette()
        else openPalette()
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
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('nf:help', onHelp)
    }
  }, [theme])


  return (
    <div className="flex h-full print:block print:h-auto">
      <aside className="tex-panel hidden w-[228px] shrink-0 flex-col bg-paper-deep print:hidden min-[880px]:flex">
        <SidebarContent {...sidebarProps} />
      </aside>

      {navOpen && (
        <div className="fixed inset-0 z-40 print:hidden min-[880px]:hidden">
          <div className="absolute inset-0 bg-ink/30" onClick={() => setNavOpen(false)} />
          <aside className="tex-panel relative h-full w-[248px] bg-paper-deep shadow-[var(--elev-3)]">
            <SidebarContent {...sidebarProps} onNavigate={() => setNavOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="hdr-paper sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 px-3 print:hidden sm:px-7">
          <div className="flex min-w-0 items-center gap-2">
            <button
              onClick={() => setNavOpen(true)}
              className="tap inline-flex h-7 items-center justify-center rounded-md px-1.5 text-[14px] leading-none text-ink-soft hover-solid active:bg-paper-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/60 min-[880px]:hidden"
              aria-label="打开导航"
            >
              ☰
            </button>
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="hidden max-w-[170px] truncate text-xs text-ink-soft/85 sm:inline">
                {current?.title ?? '未选择项目'}
              </span>
              <span className="hidden text-xs text-ink-soft/85 sm:inline" aria-hidden>
                /
              </span>
              <span className="truncate text-body font-semibold tracking-tight">{pageLabel}</span>
            </div>
            {current && (
              <span className="hidden max-w-[230px] shrink-0 truncate text-xs text-ink-soft/85 min-[1180px]:inline">
                {current.genreGroup} · {(current.subGenres ?? []).join(' / ')} · {current.channel}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2 text-xs text-ink-soft/85">
            <button
              onClick={openPalette}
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
            <Link
              to={__SINGLE_FILE__ ? '/settings' : '/sync'}
              data-testid="cloud-status"
              data-tone={cloud.tone}
              title={cloud.title}
              aria-label={`云端状态：${cloud.text}。${cloud.title}`}
              className={`tap inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 leading-none transition-[color,background-color] hover-solid active:bg-paper-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/60 ${CLOUD_TONE[cloud.tone].text}`}
            >
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${CLOUD_TONE[cloud.tone].dot}`} aria-hidden />
              <span className="hidden sm:inline">{cloud.text}</span>
              <span className="sm:hidden">{cloud.short}</span>
            </Link>
            {current && (
              <span className="hidden min-[960px]:inline">
                {current.targetWords ? `目标 ${current.targetWords.toLocaleString()} 字` : '目标未设'}
              </span>
            )}

            <ThemeMenu />
            {/* 协作位：当前单人，协作者列表预留为空；接入邀请 / 在线 / 冲突后由 CollabSlot 出头像 */}
            <CollabSlot collaborators={[]} />
            <AccountMenu />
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
          <div className="flex shrink-0 items-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-xs leading-none text-amber-900 sm:px-5">
            <span className="min-w-0 flex-1 truncate">
              有新版本了 —— 这一页还是旧的，刷新后才用上新的。
            </span>
            <button
              onClick={() => window.location.reload()}
              className="shrink-0 rounded-md border border-amber-300 bg-surface px-2 py-1 text-xs font-medium text-amber-900 transition-[background-color,border-color,color] hover:bg-amber-100"
            >
              刷新
            </button>
            <button
              onClick={() => setUpdateReady(false)}
              className="shrink-0 rounded-md px-1 text-xs leading-none text-amber-900/55 transition-colors hover:text-amber-900"
              aria-label="先不刷新"
              title="先不刷新"
            >
              ×
            </button>
          </div>
        )}

        <UpdateBanner />

        <main ref={mainRef} className="thin-scroll min-h-0 flex-1 overflow-y-auto bg-[radial-gradient(circle_at_16%_-12%,var(--paper-glow)_0%,transparent_58%)] px-3 pb-20 pt-4 print:h-auto print:overflow-visible print:bg-white print:p-0 sm:px-7 sm:pt-6 min-[880px]:pb-6">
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
                <NavIcon to={tab.to} className={`w-4 h-4 ${isActive ? '' : 'opacity-70'}`} />
                <span className="text-xs leading-none">{tab.label}</span>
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
          <span className="text-xs leading-none">更多</span>
        </button>
      </nav>



      {/* 按住修饰键时，全站键帽跟着沉 —— 挂在这里，任何页面都吃得到 */}
      <KeyCaps />

      {paletteOpen && <CommandPalette onClose={closePalette} />}
      {helpOpen && <ShortcutsHelp onClose={() => setHelpOpen(false)} />}

    </div>
  )
}
