import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { projectsByRecent } from '../db/queries'
import { getSyncState, subscribeSync, syncNow, type AutoSyncState } from '../lib/autosync'
import { seedWordTally, useProjectWords } from '../lib/wordTally'
import { applyTheme, readTheme, saveTheme, type Theme } from '../lib/theme'
import { useApp } from '../store/app'
import { requestSave } from '../lib/save'
import { toast } from '../lib/toast'
import { GROUP_EXTRAS, NAV_GROUPS, SHORTCUTS, STAGES, TOOL_PAGES } from '../lib/stages'
import { getStageStatuses } from '../lib/stageStatus'
import { settingStatus } from '../lib/settingStatus'
import { cloudStatus, type CloudStatus, type CloudTone } from '../lib/syncStatus'
import { syncActiveRole } from '../lib/sync'
import { getDirectionStatus } from '../lib/direction'
import { styleOfContent } from '../lib/textSignals'
import { computeAlarms, DEFAULT_ALARMS } from '../lib/rules'
import { volumeLint } from '../lib/volumes'

import { exportBackup } from '../lib/backup'
import { todayStatus, todayStr } from '../lib/ops'
import { CommandPalette } from './CommandPalette'
import { AccountMenu } from './AccountMenu'
import { CollabSlot } from './CollabSlot'
import type { Collaborator } from '../lib/collab'
import { UpdateBanner } from './UpdateBanner'
import { AppearanceMenu } from './AppearanceMenu'
import { NotificationBell, type NotifItem } from './NotificationBell'
import { useSaveStatus } from '../lib/saveStatus'
import { ProjectSwitcher } from './ProjectSwitcher'
import { ShortcutsHelp } from './ShortcutsHelp'
import { Popover } from './Popover'
import { Kbd } from './ui'
import { KeyCaps } from './KeyCaps'
import { NavIcon } from './icons'



/** 「已存到云端 · 12 秒前」这类人话，别让人盯着一个图标猜 */
function syncLabel(s: AutoSyncState): { text: string; tone: string } {
  if (s.phase === 'off') return { text: '未登录，登录后写下的每一笔都存到账号里', tone: 'bg-line' }
  if (s.phase === 'syncing') return { text: '正在存到云端…', tone: 'bg-brand animate-pulse' }
  if (s.phase === 'offline') return { text: '暂时离线，改动先攒着，联网后自动补上', tone: 'bg-warn-bg0' }
  if (s.error) return { text: '同步失败：改动仍在本机，没丢（点开同步页看明细）', tone: 'bg-warn-bg0' }
  if (s.truncated > 0) {
    return { text: `还有 ${s.truncated} 本没拉完，点一次「立即对齐云端」继续`, tone: 'bg-warn-bg0' }
  }
  if (s.merges.length > 0 || s.blocked > 0) {
    const parts: string[] = []
    if (s.merges.length > 0) parts.push(`${s.merges.length} 处改动被云端新版本覆盖，原稿已留档`)
    if (s.blocked > 0) parts.push(`${s.blocked} 条旧稿因云端已删除而作废`)
    return { text: `${parts.join('；')}，可到设置·同步查看明细`, tone: 'bg-warn-bg0' }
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

/** 壳层三档：wide=固定侧栏 / compact=窄条+抽屉 / mobile=纯抽屉 */
type ShellMode = 'wide' | 'compact' | 'mobile'

function readShellMode(): ShellMode {
  if (typeof window === 'undefined' || window.matchMedia('(min-width: 1024px)').matches) return 'wide'
  return window.matchMedia('(min-width: 768px)').matches ? 'compact' : 'mobile'
}

function useShellMode(): ShellMode {
  const [mode, setMode] = useState<ShellMode>(readShellMode)
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 1024px)')
    const compact = window.matchMedia('(min-width: 768px)')
    const onChange = () => setMode(readShellMode())
    wide.addEventListener('change', onChange)
    compact.addEventListener('change', onChange)
    return () => {
      wide.removeEventListener('change', onChange)
      compact.removeEventListener('change', onChange)
    }
  }, [])
  return mode
}

function SidebarContent({
  projectsCount,
  projectTitle,
  projectMeta,
  words,
  targetWords,
  done,
  sync,
  onOpenPalette,
  backup,
  collapsed,
  onToggleCollapse,
  drawer,
  projectsList,
  currentProjectId,
  onSwitchProject,
  todos,
}: {
  projectsCount: number
  projectTitle?: string
  projectMeta?: string
  words: number
  targetWords: number
  done: string[]
  sync: AutoSyncState
  onOpenPalette?: () => void
  collapsed?: boolean
  onToggleCollapse?: () => void
  /** 抽屉里的侧栏：折叠键改成关闭键，不再写 localStorage 偏好 */
  drawer?: boolean
  projectsList?: { id: number; title: string }[]
  currentProjectId?: number | null
  onSwitchProject?: (id: number) => void
  todos?: { openForeshadows: number; openAnnotations: number }
  /** 该整库导出了：数据只在本机，浏览器清一次站点数据就全没 */
  backup?: { days: number | null; busy: boolean; go: () => void; later: () => void }
}) {
  /** 选中态不在这里写：NavLink 会带 aria-current="page"，由 .nav-link 在 CSS 里画左侧竖条与底色 */
  const link =
    'nav-link flex items-center gap-2.5 rounded-lg py-[7px] pl-3 pr-2.5 text-body text-ink-soft transition-colors duration-150 hover:bg-surface/70 hover:text-ink'
  const pct = targetWords > 0 ? Math.min(100, (words / targetWords) * 100) : 0
  const { text: syncText, tone: syncTone } = syncLabel(sync)
  // E5：分组可收起，记忆在本机；closedGroups 存被收起的组名
  const [closedGroups, setClosedGroups] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem('nf:nav-closed-groups') || '[]') as string[])
    } catch {
      return new Set<string>()
    }
  })
  const toggleGroup = (label: string) =>
    setClosedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(label)) next.delete(label)
      else next.add(label)
      localStorage.setItem('nf:nav-closed-groups', JSON.stringify([...next]))
      return next
    })

  return (
    <div className="flex h-full flex-col">
      <div className={`mx-2 mt-2 flex items-center gap-2 rounded-lg px-1.5 py-1.5 ${collapsed ? 'justify-center' : ''}`}>
        <Link to="/overview" title="回到总览" className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-brand text-h2 font-semibold text-surface shadow-[0_8px_18px_-10px_rgba(0,0,0,.55)]">
            墨
          </span>
          {!collapsed && (
            <span className="min-w-0">
              <span className="block truncate text-body font-semibold leading-tight tracking-tight">墨稿</span>
              <span className="mt-0.5 block truncate text-small leading-none text-ink-soft/85">创作管理系统</span>
            </span>
          )}
        </Link>
        <button
          type="button"
          onClick={onToggleCollapse}
          title={drawer ? '关闭导航' : collapsed ? '展开侧栏' : '折叠侧栏（窄条只留图标）'}
          aria-label={drawer ? '关闭导航' : collapsed ? '展开侧栏' : '折叠侧栏'}
          className="shrink-0 rounded px-1 py-0.5 text-small leading-none text-ink-soft/70 hover:text-ink"
        >
          {drawer ? '×' : collapsed ? '›' : '‹'}
        </button>
      </div>

      {projectTitle && !collapsed && (
        <div className="mx-2.5 mb-2.5 rounded-xl border border-line/70 bg-surface/55 px-3 py-2.5 transition-colors duration-150 hover:border-line hover:bg-surface">
          <div className="flex items-start gap-2">
            <Link to="/overview" className="min-w-0 flex-1">
              <div className="truncate text-body font-medium leading-snug text-ink">{projectTitle}</div>
              {projectMeta && <div className="mt-0.5 truncate text-small text-ink-soft/85">{projectMeta}</div>}
            </Link>
            <Popover
              align="right"
              label="切换项目"
              panelClassName="w-[200px] p-1.5"
              trigger={({ toggle }) => (
                <button
                  type="button"
                  onClick={toggle}
                  className="shrink-0 rounded px-1.5 py-0.5 text-small leading-none text-ink-soft/85 hover:text-brand hover:underline underline-offset-2"
                  title="切换到其他项目"
                >
                  切换
                </button>
              )}
            >
              {(close) => (
                <div className="max-h-48 space-y-0.5 overflow-y-auto thin-scroll">
                  {(projectsList ?? []).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onSwitchProject?.(p.id)
                        close()
                      }}
                      className={`menu-item flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left text-small ${
                        p.id === currentProjectId ? 'text-brand' : 'text-ink-soft'
                      }`}
                    >
                      <span className="truncate">{p.title}</span>
                      {p.id === currentProjectId && <span aria-hidden>✓</span>}
                    </button>
                  ))}
                  <Link
                    to="/projects"
                   
                    className="menu-item flex w-full items-center px-2 py-1.5 text-left text-small text-ink-soft/85"
                  >
                    项目库…
                  </Link>
                </div>
              )}
            </Popover>
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-line">
            <div
              className={`bar-grow h-full rounded-full bg-brand ${targetWords > 0 ? 'min-w-[2px]' : ''}`}
              style={{ width: `${targetWords > 0 ? Math.max(pct, 0.6) : 0}%` }}
            />
          </div>
          <div className="mt-1 flex items-center justify-between text-small text-ink-soft/85">
            <span data-testid="sidebar-words">{words.toLocaleString()} 字</span>
            <span>{targetWords > 0 ? (pct < 0.1 && words > 0 ? '刚起头' : `${pct.toFixed(1)}%`) : '未设目标'}</span>
          </div>
        </div>
      )}

      <div className={`space-y-0.5 px-2 pb-2 ${collapsed ? 'hidden' : ''}`}>
        <NavLink to="/overview" className={link}>
          <NavIcon to="/overview" className="w-3.5 h-3.5 shrink-0 text-ink-soft/85" />
          <span>总览</span>
        </NavLink>
        <NavLink to="/projects" className={`${link} justify-between`}>
          <span className="flex items-center gap-2">
            <NavIcon to="/projects" className="w-3.5 h-3.5 shrink-0 text-ink-soft/85" />
            <span>项目库</span>
          </span>
          <span className="text-small text-ink-soft/85">{projectsCount}</span>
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

      <nav aria-label="主导航" className="flex-1 overflow-y-auto px-2 py-1 thin-scroll">
        {NAV_GROUPS.map((g) => (
          <div key={g.label} role="group" aria-label={g.label} className="mb-1.5">
            {!collapsed && (
              <button
                type="button"
                onClick={() => toggleGroup(g.label)}
                aria-expanded={!closedGroups.has(g.label)}
                className="flex w-full items-center gap-1.5 px-3 pb-1 pt-2.5 text-small font-semibold tracking-[0.14em] text-ink-soft/85 hover:text-ink"
              >
                <span aria-hidden="true" className="text-micro leading-none">
                  {closedGroups.has(g.label) ? '▸' : '▾'}
                </span>
                <span>{g.label}</span>
                <span className="h-px flex-1 bg-line/70" />
                <span className="text-micro font-normal tabular-nums text-ink-soft/70">
                  {g.items.filter((to) => done.includes(to)).length}/{g.items.length}
                </span>
              </button>
            )}
            <div className={`space-y-0.5 ${closedGroups.has(g.label) ? 'hidden' : ''}`}>
              {g.items.map((to) => {
                const s = STAGES.find((x) => x.to === to) ?? GROUP_EXTRAS[to]
                const isStage = STAGES.some((x) => x.to === to)
                const filled = done.includes(to)
                // E6 待办角标：伏笔簿挂未回收数，修订页挂待处理批注数
                const todoCount =
                  to === '/foreshadows'
                    ? todos?.openForeshadows ?? 0
                    : to === '/revision'
                      ? todos?.openAnnotations ?? 0
                      : 0
                // 阶段页画空/满圆点（修订除外）；资料页有内容才点亮；工具/调研页不画点，免得灰点被读成「还空着」
                const showDot = isStage
                  ? to !== '/revision'
                  : filled && !TOOL_PAGES.includes(to)
                return (
                  <NavLink
                    key={to}
                    to={to}
                   
                    title={s.label}
                    className={`${link} ${collapsed ? 'justify-center px-2' : ''}`}
                  >
                    {!collapsed && isStage && (
                      <span className="w-4 shrink-0 text-center text-small text-ink-soft/70">{s.n}</span>
                    )}
                    <NavIcon to={to} className="w-3.5 h-3.5 shrink-0 text-ink-soft/85" />
                    {!collapsed && <span>{s.label}</span>}
                    {!collapsed && todoCount > 0 ? (
                      <span
                        className="ml-auto flex h-4 min-w-4 items-center justify-center rounded-full bg-warn-bg0 px-1 text-micro font-semibold leading-none text-white"
                        title={to === '/foreshadows' ? `还有 ${todoCount} 条伏笔待回收` : `还有 ${todoCount} 条批注待处理`}
                      >
                        {todoCount > 99 ? '99+' : todoCount}
                      </span>
                    ) : (
                      !collapsed &&
                      showDot && (
                        <span
                          aria-hidden="true"
                          className={`ml-auto h-1.5 w-1.5 rounded-full transition-[color,background-color,border-color,box-shadow,transform,opacity] ${filled ? 'bg-brand' : 'bg-line'}`}
                          title={filled ? '已有内容' : '还是空的'}
                        />
                      )
                    )}
                  </NavLink>
                )
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* 侧栏不再放「设置」：它是偶尔改一次的地方，入口移到右上角头像菜单 + Ctrl+, */}

      {backup && !collapsed && (
        <div className="mx-2 mb-2 rounded-lg border border-brand/35 bg-brand/[0.06] px-2.5 py-2">
          <div className="text-small leading-relaxed text-ink">
            {backup.days === null ? '这本书还没整库导出过' : `上次整库导出在 ${backup.days} 天前`}
            <span className="text-ink-soft/85"> · 数据只在本机</span>
          </div>
          <div className="mt-1.5 flex items-center gap-1.5">
            <button
              type="button"
              onClick={backup.go}
              disabled={backup.busy}
              className="rounded border border-brand/45 px-1.5 py-0.5 text-small leading-none text-brand transition-colors hover:bg-brand/10 disabled:opacity-60"
            >
              {backup.busy ? '导出中…' : '导出一份'}
            </button>
            <button
              type="button"
              onClick={backup.later}
              className="rounded px-1 py-0.5 text-small leading-none text-ink-soft/85 hover:text-ink"
            >
              七天后再说
            </button>
          </div>
        </div>
      )}

      <div className={`space-y-2 border-t border-line p-3 ${collapsed ? 'hidden' : ''}`}>
        <div className="flex items-start gap-1.5 text-small leading-relaxed text-ink-soft/85">
          <span className={`mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full ${syncTone}`} />
          <span>{syncText}</span>
        </div>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event('nf:help'))}
            title="键盘快捷键（按 ? 也能打开）"
            className="tap shrink-0 rounded border border-line px-1.5 py-0.5 text-small leading-none text-ink-soft/85 transition-[color,background-color,border-color] hover-row"
          >
            ?
          </button>
        </div>
          <button
            type="button"
            onClick={() => syncNow()}
            className="w-full rounded border border-line px-2 py-1.5 text-small leading-none text-ink-soft/85 transition-[color,background-color,border-color] hover-row"
            title="不必等自动同步，立刻跟云端对一次"
          >
            立即对齐云端
          </button>
      </div>
    </div>
  )
}

/** 顶栏状态只借颜色分轻重，不靠红黄绿三盏灯吓人：琥珀点 = 有一批字还压在本机 */
const CLOUD_TONE: Record<CloudTone, { text: string; dot: string }> = {
  ok: { text: 'text-brand', dot: 'bg-brand' },
  warn: { text: 'text-ink', dot: 'bg-warn-bg0' },
  muted: { text: 'text-ink-soft/85', dot: 'bg-line' },
  busy: { text: 'text-brand', dot: 'bg-brand animate-pulse' },
}

export function Layout() {
  const currentProjectId = useApp((s) => s.currentProjectId)
  const setCurrentProject = useApp((s) => s.setCurrentProject)

  // 当前书的云端角色决定本机权限上限（reader → 只读）。换书就重绑，别拿上一本的权限管这一本。
  useEffect(() => {
    let alive = true
    void syncActiveRole(currentProjectId).then(() => {
      if (alive) window.dispatchEvent(new Event('nf:role'))
    })
    return () => {
      alive = false
    }
  }, [currentProjectId])

  const location = useLocation()
  const navigate = useNavigate()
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
  const [paletteOpen, setPaletteOpen] = useState(false)
  // 侧栏折叠：窄条只留图标，记忆在本机。旧品牌键读一次就迁走，别再留 mugong 字样。
  const [collapsed, setCollapsed] = useState(() => {
    try {
      const cur = localStorage.getItem('nf:nav-collapsed')
      if (cur != null) return cur === '1'
      const old = localStorage.getItem('mugong-nav-collapsed')
      if (old != null) {
        localStorage.setItem('nf:nav-collapsed', old === '1' ? '1' : '0')
        localStorage.removeItem('mugong-nav-collapsed')
        return old === '1'
      }
    } catch {
      /* 隐私模式读不到，按展开处理 */
    }
    return false
  })
  const toggleCollapse = () =>
    setCollapsed((c) => {
      const next = !c
      try {
        localStorage.setItem('nf:nav-collapsed', next ? '1' : '0')
      } catch {
        /* 存不下也不挡住折叠 */
      }
      return next
    })

  // 窄屏导航：宽屏走固定侧栏；中屏留 52px 图标条 + 抽屉；手机只留抽屉。
  // 抽屉不占正文宽度，关掉后焦点还给打开它的人（和 Ctrl+K 同一套规矩）。
  const shellMode = useShellMode()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const drawerInvoker = useRef<HTMLElement | null>(null)
  const openDrawer = () => {
    drawerInvoker.current = document.activeElement as HTMLElement | null
    setDrawerOpen(true)
  }
  const closeDrawer = () => {
    setDrawerOpen(false)
    requestAnimationFrame(() => {
      const el = drawerInvoker.current
      if (el?.isConnected) el.focus()
    })
  }
  useEffect(() => {
    if (shellMode === 'wide') setDrawerOpen(false)
  }, [shellMode])
  useEffect(() => {
    setDrawerOpen(false)
  }, [location.pathname])
  useEffect(() => {
    if (!drawerOpen) return
    const drawer = document.getElementById('shell-nav-drawer')
    const background = () => Array.from(document.querySelectorAll<HTMLElement>('[data-shell-bg]'))
    // 背景整块 inert：Tab、鼠标、读屏都进不去；关掉时统一还回来，别把正文永久锁死
    background().forEach((el) => el.setAttribute('inert', ''))
    const focusables = () =>
      Array.from(
        drawer?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])') ?? [],
      ).filter((el) => el.getClientRects().length > 0)
    // 焦点进抽屉的第一个可聚焦项，Tab 就不会先跑回正文
    requestAnimationFrame(() => focusables()[0]?.focus())
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeDrawer()
        return
      }
      if (e.key !== 'Tab') return
      const items = focusables()
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (e.shiftKey && (active === first || !drawer?.contains(active))) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && (active === last || !drawer?.contains(active))) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      background().forEach((el) => el.removeAttribute('inert'))
    }
  }, [drawerOpen])

  /* 面板关掉后把光标还给打开它的人：从正文 Ctrl+K 查完，Esc 回到正文接着写 */
  const paletteInvoker = useRef<HTMLElement | null>(null)
  const paletteOpenRef = useRef(false)
  // E8：g 前缀 + 数字直达阶段页，1.5s 内未按数字自动取消
  const navPrefixRef = useRef<{ active: boolean; timer: number }>({ active: false, timer: 0 })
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

  const sync = useSyncState()
  /* 全库待推条数：不区分项目 —— 顶栏回答的是「这台机器还有多少字没上去」 */
  const pendingWrites = useLiveQuery(() => db.outbox.count(), [])
  const cloud: CloudStatus = cloudStatus({
    phase: sync.phase,
    error: sync.error,
    pending: pendingWrites ?? null,
    online: typeof navigator === 'undefined' ? undefined : navigator.onLine,
  })

  const projects = useLiveQuery(() => projectsByRecent(), [])
  // X4：本机台账登记的项目成员接进顶栏协作头像槽；在线/冲突无后端，一律按离线展示，不编造绿点
  const members = useLiveQuery(
    () =>
      currentProjectId != null
        ? db.members.where('projectId').equals(currentProjectId).toArray()
        : Promise.resolve([] as { id?: number; name: string }[]),
    [currentProjectId],
  )
  const collaborators: Collaborator[] = (members ?? []).map((m) => ({ id: String(m.id), name: m.name }))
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
    if (!currentProjectId)
      return {
        statuses: [] as ReturnType<typeof getStageStatuses>,
        extras: [] as string[],
        todos: { openForeshadows: 0, openAnnotations: 0 },
        lastWrite: 0,
      }
    const [project, chars, vols, dir, ops, fs, dims, tls, fingers, powers, terms, cons, nums, retention, chapters, mats, openFs, openAn, factions] = await Promise.all([
      db.projects.get(currentProjectId),
      db.characters.where('projectId').equals(currentProjectId).toArray(),
      db.volumes.where('projectId').equals(currentProjectId).toArray(),
      db.direction.get(currentProjectId),
      db.opsDaily.where('projectId').equals(currentProjectId).count(),
      db.foreshadows.where('projectId').equals(currentProjectId).count(),
      db.worldDims.where('projectId').equals(currentProjectId).toArray(),
      db.timeline.where('projectId').equals(currentProjectId).count(),
      db.goldenFingers.where('projectId').equals(currentProjectId).toArray(),
      db.powerSystems.get(currentProjectId),
      db.terms.where('projectId').equals(currentProjectId).toArray(),
      db.constraints.where('projectId').equals(currentProjectId).toArray(),
      db.numericFacts.where('projectId').equals(currentProjectId).toArray(),
      db.retention.where('projectId').equals(currentProjectId).count(),
      // 章节只取元数据判断有没有内容；正文一个字都不读：字数走 wordTally 的增量账本
      db.chapters.where('projectId').equals(currentProjectId).toArray(),
      db.materials.where('projectId').equals(currentProjectId).count(),
      // E6 待办：未回收伏笔数、待处理批注/评审数
      db.foreshadows.where('projectId').equals(currentProjectId).filter((r) => !r.resolved).count(),
      db.annotations.where('projectId').equals(currentProjectId).filter((r) => r.status !== 'resolved').count(),
      db.factions.where('projectId').equals(currentProjectId).toArray(),
    ])
    // 侧栏与方向页同一个函数：填满且有红线，这一步不算完成
    const dirP = getDirectionStatus(dir, project, chapters, [], styleOfContent(chapters))
    // 大纲 / 细纲的红线也传进去：侧栏不能说“完成”而页面收口条说“还有矛盾”
    const alarmCfg = { ...DEFAULT_ALARMS, ...useApp.getState().alarms, ...(project?.alarms ?? {}) }
    const chapterRed = computeAlarms(chapters, chars, alarmCfg).filter((a) => a.level === 'red').length
    const volumeRed = volumeLint(vols, chapters, {
      targetWords: project?.targetWords ?? 0,
      chapterWords: project?.chapterWords ?? 0,
    }).filter((i) => i.level === 'red').length
    // 设定完成度与设定页 / 总览同一个纯函数：侧栏不再自己数「有行的栏位」
    const settingFilled = settingStatus({
      world: dims,
      factions,
      goldenFingers: fingers,
      characters: chars,
      tiers: powers?.tiers ?? [],
      terms,
      constraints: cons,
      numerics: nums,
    }).score
    const statuses = getStageStatuses({
      project,
      chapters,
      characterCount: chars.length,
      volumes: vols,
      dirDone: dirP.completion.done,
      dirTotal: dirP.completion.total,
      dirBlocking: dirP.blocking.length,
      chapterBlocking: chapterRed,
      volumeBlocking: volumeRed,
      opsDays: ops,
      retentionCount: retention,
      foreshadowCount: fs,
      settingFilled,
    })
    // 九阶段之外的附加项（人物/伏笔/年表/素材）：有记录就点亮圆点
    const extras = [
      ...(chars.length > 0 ? ['/characters'] : []),
      ...(fs > 0 ? ['/foreshadows'] : []),
      ...(tls > 0 ? ['/timeline'] : []),
      ...(mats > 0 ? ['/materials'] : []),
    ]
    // 章节最后一次改动：顶栏「搁置 N 天」与今日缺口都靠它，别再为这一个数字多读一遍库
    const lastWrite = chapters.reduce((m, c) => Math.max(m, c.updatedAt ?? 0), 0)
    return { statuses, extras, todos: { openForeshadows: openFs, openAnnotations: openAn }, lastWrite }
  }, [currentProjectId])

  // 字数由增量账本供，不再随每次保存重扫全书
  useEffect(() => {
    if (currentProjectId != null) seedWordTally(currentProjectId)
  }, [currentProjectId])
  const words = useProjectWords(currentProjectId)

  /** 今日字数：顶栏回答「今天写了多少」，全书目标那件事留给总览 */
  const todayWordsQuery = useLiveQuery(async () => {
    if (currentProjectId == null) return 0
    const rows = await db.opsDaily.where('projectId').equals(currentProjectId).toArray()
    const d = todayStr()
    return rows.filter((r) => r.date === d).reduce((n, r) => n + (r.words || 0), 0)
  }, [currentProjectId])
  // 首次查询还没回来时先当 0，别让「今日」后面出现 undefined
  const todayWords = todayWordsQuery ?? 0
  const savePhase = useSaveStatus((s) => s.phase)
  const saveAt = useSaveStatus((s) => s.at)
  const saveLabel =
    savePhase === 'saving'
      ? '保存中…'
      : savePhase === 'failed'
        ? '没存上'
        : savePhase === 'saved' && saveAt
          ? `已存 ${new Date(saveAt).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })}`
          : ''
  const dailyGoal = current?.dailyWords ?? 0
  // aria-label 必须把可见文字原样吐出来（axe: label-content-name-mismatch），
  // 所以这里比 todayLabel 更「字面」，但不丢信息
  const todayAria =
    dailyGoal > 0
      ? `今日 ${todayWords.toLocaleString()} / ${dailyGoal.toLocaleString()} 字，日更目标 ${dailyGoal.toLocaleString()} 字；点开看运营台账`
      : `今日 ${todayWords.toLocaleString()} 字；点开看运营台账`
  const todayLabel =
    dailyGoal > 0
      ? `今日已写 ${todayWords.toLocaleString()} 字，日更目标 ${dailyGoal.toLocaleString()} 字；点开看运营台账`
      : '今天还没设日更目标，点开可去运营台账核对计划'

  /**
   * 顶栏提醒：只收这本书今天真要动手的事。跨书的红灯已经在项目库摊开，
   * 再收进来就变成第二个待办清单。已读判断交给 NotificationBell（存本机）。
   */
  const notifItems: NotifItem[] = []
  if (sync.truncated > 0) {
    notifItems.push({
      key: 'sync|truncated',
      tone: 'warn',
      text: `还有 ${sync.truncated} 本没拉完`,
      hint: '大书一次拉不完，点「立即对齐云端」继续',
      to: '/settings?tab=sync',
    })
  }
  if (sync.merges.length > 0 || sync.blocked > 0) {
    notifItems.push({
      key: `${currentProjectId}|sync`,
      tone: 'danger',
      text: '云端有冲突，原稿已留档',
      hint: '去设置·同步看逐条明细',
      to: '/settings?tab=sync',
    })
  }
  const todayState = todayStatus({
    dailyWords: dailyGoal,
    todayWords,
    lastWrite: stage?.lastWrite ?? 0,
  })
  if (todayState.tone === 'danger' || (todayState.tone === 'warn' && todayState.gap > 0)) {
    notifItems.push({
      key: `${currentProjectId}|today|${todayStr()}`,
      tone: todayState.tone === 'danger' ? 'danger' : 'warn',
      text: todayState.tone === 'danger' ? todayState.label : `今日还差 ${todayState.gap.toLocaleString()} 字`,
      hint: `日更 ${dailyGoal.toLocaleString()} 字 · 点开接着写`,
      to: '/manuscript',
    })
  }
  if ((stage?.todos.openForeshadows ?? 0) > 0) {
    notifItems.push({
      key: `${currentProjectId}|foreshadow`,
      tone: 'warn',
      text: `${stage?.todos.openForeshadows} 条伏笔过了回收章`,
      hint: '点开看是哪几条',
      to: '/foreshadows',
    })
  }
  if ((stage?.todos.openAnnotations ?? 0) > 0) {
    notifItems.push({
      key: `${currentProjectId}|annot`,
      tone: 'warn',
      text: `${stage?.todos.openAnnotations} 条批注待处理`,
      hint: '正文里的批注还没回',
      to: '/manuscript',
    })
  }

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
    collapsed,
    onToggleCollapse: toggleCollapse,
    projectsList: (projects ?? []).map((p) => ({ id: p.id!, title: p.title })),
    currentProjectId,
    onSwitchProject: (id: number) => {
      setCurrentProject(id)
      navigate('/overview')
    },
    projectsCount: projects?.length ?? 0,
    projectTitle: current?.title,
    projectMeta: current ? `${current.genreGroup} · ${current.channel}` : undefined,
    words,
    targetWords: current?.targetWords ?? 0,
    done,
    todos: stage?.todos ?? { openForeshadows: 0, openAnnotations: 0 },
    sync,
    onOpenPalette: openPalette,
    backup: needBackup
      ? { days: backupDays, busy: backupBusy, go: () => void doBackup(), later: snoozeBackup }
      : undefined,
  }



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
      if (mod && e.key === ',') {
        // 偏好设置的标准键位。带修饰键，输入框里也认（和浏览器/编辑器一致）
        e.preventDefault()
        navigate('/settings')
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
      // E8：g 前缀 + 数字直达阶段页（非输入、无修饰键）
      if (!typing && !mod && key === 'g') {
        navPrefixRef.current.active = true
        window.clearTimeout(navPrefixRef.current.timer)
        navPrefixRef.current.timer = window.setTimeout(() => {
          navPrefixRef.current.active = false
        }, 1500)
        return
      }
      if (navPrefixRef.current.active && !mod && /^[1-8]$/.test(e.key)) {
        window.clearTimeout(navPrefixRef.current.timer)
        navPrefixRef.current.active = false
        const stage = STAGES[Number(e.key) - 1]
        if (stage) {
          e.preventDefault()
          navigate(stage.to)
        }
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
      {/* 键盘第一个 Tab 落在这里：一次跳过 15 项侧栏 + 9 项顶栏，直达正文 */}
      <a
        href="#main"
        data-shell-bg
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:border focus:border-line focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-ink focus:shadow-[var(--elev-3)] focus:outline-2 focus:outline-offset-2 focus:outline-brand/60"
      >
        跳到主要内容
      </a>
      <div data-shell-bg className="flex min-w-0 flex-1 flex-col">
        <header className="hdr-paper sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 px-3 print:hidden sm:px-7">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={openDrawer}
              aria-label="打开导航"
              aria-expanded={drawerOpen}
              aria-controls="shell-nav-drawer"
              title="打开导航"
              className="tap -ml-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-soft/85 transition-colors hover:bg-surface/70 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/60 lg:hidden"
            >
              <svg aria-hidden viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
                <path d="M3 5h14M3 10h14M3 15h14" />
              </svg>
            </button>

            <nav aria-label="面包屑" className="flex min-w-0 items-center gap-1.5">
              <ol className="flex min-w-0 items-center gap-1.5">
                <li className="flex min-w-0 items-center gap-0.5">
                  {current ? (
                    <>
                      <Link
                        to="/overview"
                        title={current.title || '未命名作品'}
                        className="hidden max-w-[60px] truncate rounded-md px-1 py-0.5 text-small leading-none text-ink-soft/85 transition-colors hover-solid hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/60 min-[360px]:block min-[380px]:max-w-[88px] sm:max-w-[170px] min-[1180px]:shrink-0"
                      >
                        {current.title || '未命名作品'}
                      </Link>
                      <ProjectSwitcher projects={projects ?? []} currentId={currentProjectId} />
                    </>
                  ) : (
                    <span className="truncate px-1 text-small text-ink-soft/85">未选择项目</span>
                  )}
                </li>
                <li aria-hidden className="select-none text-small text-ink-soft/40">
                  /
                </li>
                <li className="min-w-0">
                  <span aria-current="page" className="block truncate text-body font-semibold tracking-tight">
                    {pageLabel}
                  </span>
                </li>
              </ol>
            </nav>
            {current && (
              <span className="hidden max-w-[230px] shrink-0 truncate border-l border-line pl-2.5 text-small text-ink-soft/85 min-[1180px]:inline">
                {[current.genreGroup, (current.subGenres ?? []).join(' / '), current.channel].filter(Boolean).join(' · ')}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2.5 text-small text-ink-soft/85">
            <button
              onClick={openPalette}
              className="tap inline-flex h-7 items-center justify-center gap-1 rounded-md px-1.5 leading-none text-ink-soft/85 transition-[color,background-color] hover-solid hover:text-ink active:bg-paper-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/60"
              title="跳转页面 / 章节 / 项目（Ctrl 或 ⌘ + K）"
            >
              <span className="sr-only">打开跳转面板</span>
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
              {/* 用 Kbd 而不是手写 kbd：按住 Ctrl 时这枚也跟着沉下去
                  这几个键帽只是视觉提示，读屏走按钮自己的 aria-label，不然两套读法打架 */}
              <span aria-hidden className="hidden items-center gap-0.5 min-[880px]:inline-flex">
                <Kbd>Ctrl</Kbd>
                <Kbd>K</Kbd>
              </span>
            </button>
            <NotificationBell items={notifItems} go={(to) => navigate(to)} />
            <Link
              to="/sync"
              data-testid="cloud-status"
              data-tone={cloud.tone}
              title={cloud.title}
              aria-label={`云端状态：${cloud.text}。${cloud.title}`}
              className={`tap inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 leading-none transition-[color,background-color] hover-solid active:bg-paper-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/60 max-[479px]:hidden ${CLOUD_TONE[cloud.tone].text}`}
            >
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${CLOUD_TONE[cloud.tone].dot}`} aria-hidden />
              <span className="hidden sm:inline">{cloud.short}</span>
            </Link>
            {current && (
              <Link
                to="/ops?focus=today"
                title={todayLabel}
                aria-label={todayAria}
                className="hidden items-baseline gap-1.5 rounded-md px-1.5 py-0.5 tabular-nums transition-colors hover-solid hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/60 min-[1024px]:inline-flex"
              >
                <span className="text-ink-soft/85">今日</span>
                <span className="text-body font-medium leading-none text-ink">{todayWords.toLocaleString()}</span>
                {dailyGoal > 0 && (
                  <>
                    <span className="text-ink-soft/40">/</span>
                    <span>{dailyGoal.toLocaleString()}</span>
                  </>
                )}
                <span className="text-ink-soft/85">字</span>
                {dailyGoal > 0 && todayWords >= dailyGoal && (
                  <span className="text-brand" aria-hidden>
                    ✓
                  </span>
                )}
              </Link>
            )}

            {saveLabel && (
              <span
                role="status"
                aria-live={savePhase === 'failed' ? 'assertive' : 'off'}
                className={`hidden items-center gap-1.5 tabular-nums min-[1280px]:inline-flex ${
                  savePhase === 'failed' ? 'text-accent' : savePhase === 'saving' ? 'text-ink-soft/85' : 'text-ink-soft/85'
                }`}
                title={
                  savePhase === 'failed'
                    ? '这一笔没落盘，改动还在本机内存里；先别关窗口，去正文页重试'
                    : savePhase === 'saving'
                      ? '正在写进本机数据库'
                      : '最近一次落盘时间；顶栏只报最近一次，不代替正文页的存档历史'
                }
              >
                {savePhase === 'saving' && <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-brand" aria-hidden />}
                {saveLabel}
              </span>
            )}
            <AppearanceMenu
              theme={theme}
              onTheme={(next) => {
                setTheme(next)
                applyTheme(next)
              }}
            />
            {/* 协作位：本机台账登记的项目成员出头像堆叠；在线绿点 / 冲突红点待云端协作后端接入 */}
            <CollabSlot collaborators={collaborators} />
            <AccountMenu />
          </div>
        </header>


        <UpdateBanner />

        <main
          id="main"
          tabIndex={-1}
          ref={mainRef}
          className="thin-scroll min-h-0 flex-1 overflow-y-auto outline-none bg-[radial-gradient(circle_at_16%_-12%,var(--paper-glow)_0%,transparent_58%)] px-[var(--main-pad)] pb-6 pt-4 print:h-auto print:overflow-visible print:bg-white print:p-0 sm:pt-6">
          <div key={location.pathname} className="page-enter mx-auto max-w-[1320px]">
            <Outlet />
          </div>
        </main>
      </div>

      {shellMode !== 'mobile' && (
        <aside
          data-shell-bg
          className={`tex-panel order-first ${shellMode === 'compact' || collapsed ? 'w-[52px]' : 'w-[228px]'} shrink-0 flex-col bg-paper-deep print:hidden`}
        >
          <SidebarContent
            {...sidebarProps}
            collapsed={shellMode === 'compact' || collapsed}
            onToggleCollapse={shellMode === 'compact' ? openDrawer : toggleCollapse}
          />
        </aside>
      )}

      {drawerOpen && shellMode !== 'wide' && (
        <div className="fixed inset-0 z-40 print:hidden" role="presentation">
          <div className="absolute inset-0 bg-ink/30" onClick={closeDrawer} aria-hidden />
          <aside
            id="shell-nav-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="导航"
            className="tex-panel absolute inset-y-0 left-0 flex w-[min(84vw,288px)] flex-col bg-paper-deep shadow-[var(--elev-3)]"
          >
            <SidebarContent {...sidebarProps} collapsed={false} drawer onToggleCollapse={closeDrawer} />
          </aside>
        </div>
      )}





      {/* 按住修饰键时，全站键帽跟着沉 —— 挂在这里，任何页面都吃得到 */}
      <KeyCaps />

      {paletteOpen && <CommandPalette onClose={closePalette} />}
      {helpOpen && <ShortcutsHelp onClose={() => setHelpOpen(false)} />}

    </div>
  )
}
