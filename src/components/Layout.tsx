import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { projectsByRecent } from '../db/queries'
import { getSyncState, subscribeSync, type AutoSyncState } from '../lib/autosync'
import { seedWordTally, useProjectWords } from '../lib/wordTally'
import { applyTheme, readTheme, saveTheme, type Theme } from '../lib/theme'
import { useApp } from '../store/app'
import { requestSave } from '../lib/save'
import { toast } from '../lib/toast'
import { GROUP_EXTRAS, SHORTCUTS, STAGES } from '../lib/stages'
import { hiddenGroupKeys, navGroupsFor, pageVisible, profileOf, worldDimsFor } from '../lib/genreProfile'
import { useGenreProfile } from '../lib/useGenreProfile'
import { getStageStatuses } from '../lib/stageStatus'
import { FestivalBadge } from './FestivalOverlay'
import { settingStatus } from '../lib/settingStatus'
import { cloudStatus, type CloudStatus, type CloudTone } from '../lib/syncStatus'
import { syncActiveRole } from '../lib/sync'
import { getDirectionStatus } from '../lib/direction'
import { styleOfContent } from '../lib/textSignals'
import { computeAlarms, DEFAULT_ALARMS } from '../lib/rules'
import { volumeLint } from '../lib/volumes'

import { exportBackup } from '../lib/backup'
import { todayStatus } from '../lib/ops'
import { useDayKey } from '../lib/useDayKey'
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
import { Kbd } from './ui'
import { useRole } from '../lib/useRole'
import { KeyCaps } from './KeyCaps'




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
  backup,
  collapsed,
  onToggleCollapse,
  todos,
}: {
  projectsCount: number
  projectTitle?: string
  projectMeta?: string
  words: number
  targetWords: number
  done: string[]
  collapsed?: boolean
  onToggleCollapse?: () => void
  todos?: { openForeshadows: number; openAnnotations: number }
  /** 该整库导出了：数据只在本机，浏览器清一次站点数据就全没 */
  backup?: { days: number | null; busy: boolean; go: () => void; later: () => void }
}) {
  /** 选中态不在这里写：NavLink 会带 aria-current="page"，由 .nav-link 在 CSS 里画左侧竖条与底色 */
  const link =
    'nav-link flex items-center gap-2.5 rounded-lg py-[7px] pl-3 pr-2.5 text-body text-ink-soft transition-colors duration-150 hover:bg-surface/70 hover:text-ink'
  /** 某一项压着几件待办：伏笔簿挂未回收数，修订页挂待处理批注数；组头那枚点跟它同一个口径 */
  const todoOf = (to: string) =>
    to === '/foreshadows' ? todos?.openForeshadows ?? 0 : to === '/revision' ? todos?.openAnnotations ?? 0 : 0

  const pct = targetWords > 0 ? Math.min(100, (words / targetWords) * 100) : 0
  // 侧栏条目跟着本书题材走：言情不挂「年表」，都市日常不挂年表也不挂势力类页
  const groups = navGroupsFor(useGenreProfile())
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
          <span data-fest="mark" className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-brand text-h2 font-semibold text-surface shadow-[0_8px_18px_-10px_rgba(0,0,0,.55)]">
            墨
          </span>
          {!collapsed && (
            <span className="min-w-0">
              <span className="block truncate text-body font-semibold leading-tight tracking-tight">墨稿</span>
              <span className="mt-0.5 block truncate text-small leading-none text-ink-soft">长篇写作台</span>
            </span>
          )}
        </Link>
        <button
          type="button"
          onClick={onToggleCollapse}
          title={collapsed ? '展开侧栏' : '折叠侧栏（窄条只留八步编号）'}
          aria-label={collapsed ? '展开侧栏' : '折叠侧栏'}
          className="grid min-h-7 min-w-7 shrink-0 place-items-center rounded px-1 py-0.5 text-small leading-none text-ink-soft/85 hover:text-ink"
        >
          {collapsed ? '›' : '‹'}
        </button>
      </div>

      {projectTitle && !collapsed && (
        <Link
          to="/projects"
          title="打开项目库（换书、新建都在这里）"
          className="mx-2.5 mb-2.5 block rounded-xl border border-line/70 bg-surface/55 px-3 py-2.5 transition-colors duration-150 hover:border-line hover:bg-surface"
        >
          <div className="truncate text-body font-medium leading-snug text-ink">{projectTitle}</div>
          {projectMeta && <div className="mt-0.5 truncate text-small text-ink-soft">{projectMeta}</div>}
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-line">
            <div
              className={`bar-grow h-full rounded-full bg-brand ${targetWords > 0 ? 'min-w-[2px]' : ''}`}
              style={{ width: `${targetWords > 0 ? Math.max(pct, 0.6) : 0}%` }}
            />
          </div>
          <div className="mt-1 flex items-center justify-between text-small text-ink-soft">
            <span data-testid="sidebar-words">{words.toLocaleString()} 字</span>
            <span>{targetWords > 0 ? (pct < 0.1 && words > 0 ? '刚起头' : `${pct.toFixed(1)}%`) : '未设目标'}</span>
          </div>
        </Link>
      )}

      <div className={`space-y-0.5 px-2 pb-2 ${collapsed ? 'hidden' : ''}`}>
        <NavLink to="/overview" className={link}>
          <span>总览</span>
        </NavLink>
        <NavLink to="/projects" className={`${link} justify-between`}>
          <span className="flex items-center gap-2">
            <span>项目库</span>
          </span>
          <span className="text-small text-ink-soft/85">{projectsCount}</span>
        </NavLink>
      </div>

      <nav aria-label="主导航" className="flex-1 overflow-y-auto px-2 py-1 thin-scroll">
        {groups.map((g) => (
          <div key={g.label} role="group" aria-label={g.label} className="mb-1.5">
            {!collapsed && (
              <button
                type="button"
                onClick={() => toggleGroup(g.label)}
                aria-expanded={!closedGroups.has(g.label)}
                className="min-h-7 flex w-full items-center gap-1.5 px-3 pb-1 pt-2.5 text-small font-semibold tracking-[0.14em] text-ink-soft hover:text-ink"
              >
                <span aria-hidden="true" className="text-micro leading-none">
                  {closedGroups.has(g.label) ? '▸' : '▾'}
                </span>
                <span>{g.label}</span>
                <span className="h-px flex-1 bg-line/70" />
                {/* 组收起时，组里的待办也得留个记号：伏笔过了回收章而这一组正好收着，不能一声不响 */}
                {closedGroups.has(g.label) && g.items.reduce((n, to) => n + todoOf(to), 0) > 0 && (
                  <>
                    <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-warn-dot" />
                    <span className="sr-only">本组还有 {g.items.reduce((n, to) => n + todoOf(to), 0)} 件待办</span>
                  </>
                )}
                {g.count ? (
                  <span className="text-micro font-normal tabular-nums text-ink-soft">
                    {g.items.filter((to) => done.includes(to)).length}/{g.items.length}
                  </span>
                ) : null}
              </button>
            )}
            <div className={`space-y-0.5 ${closedGroups.has(g.label) ? 'hidden' : ''}`}>
              {g.items.map((to) => {
                const s = STAGES.find((x) => x.to === to) ?? GROUP_EXTRAS[to]
                const isStage = STAGES.some((x) => x.to === to)
                // 折叠态只留八步：52px 一列塞 13 个图标认不出来；资料页展开回来或用 Ctrl+K
                if (collapsed && !isStage) return null
                const todoCount = todoOf(to)
                return (
                  <NavLink
                    key={to}
                    to={to}
                    title={s.label}
                    aria-label={s.label}
                    className={`${link} ${collapsed ? 'justify-center px-1.5' : ''}`}
                  >
                    {isStage && (
                      <span className={`shrink-0 text-center text-small text-ink-soft ${collapsed ? '' : 'w-4'}`}>{s.n}</span>
                    )}
                    {!collapsed && <span>{s.label}</span>}
                    {!collapsed && todoCount > 0 && (
                      <span
                        className="ml-auto flex h-4 min-w-4 items-center justify-center rounded-full bg-warn-dot px-1 text-micro font-semibold leading-none text-white"
                        title={to === '/foreshadows' ? `还有 ${todoCount} 条伏笔待回收` : `还有 ${todoCount} 条批注待处理`}
                      >
                        {todoCount > 99 ? '99+' : todoCount}
                      </span>
                    )}
                  </NavLink>
                )
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* 侧栏不再放「设置」：它是偶尔改一次的地方，入口移到右上角头像菜单 + Ctrl+, */}


      {/* D-07：这里原来还有第三条同步文案（「已存到云端 · 12 秒前」），是顶栏同一份 syncLabel 的第二遍渲染；
          同一件事说三遍，作者只会怀疑到底哪个是真的。同步只在顶栏说一次，侧栏留给「导出」和「?」。 */}
      <div className={`mt-auto flex items-center gap-2 border-t border-line px-3 py-2 text-small leading-none text-ink-soft ${backup ? 'justify-between' : 'justify-end'} ${collapsed ? 'hidden' : ''}`}>
        {backup && (
          <button
            type="button"
            onClick={backup.go}
            disabled={backup.busy}
            className="min-h-7 shrink-0 rounded px-1 py-0.5 text-brand hover:underline disabled:opacity-60"
            title={backup.days === null ? '还没整库导出过，存一份到本地' : `上次整库导出 ${backup.days} 天前，再存一份`}
          >
            {backup.busy ? '导出中…' : '导出一份'}
          </button>
        )}
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event('nf:help'))}
          title="键盘快捷键（按 ? 也能打开）"
          aria-label="键盘快捷键"
          className="grid min-h-7 min-w-7 shrink-0 place-items-center rounded px-1 py-0.5 text-ink-soft hover:text-ink"
        >
          ?
        </button>
      </div>
    </div>
  )
}

/** 顶栏状态只借颜色分轻重，不靠红黄绿三盏灯吓人：琥珀点 = 有一批字还压在本机 */
const CLOUD_TONE: Record<CloudTone, { text: string; dot: string }> = {
  ok: { text: 'text-brand', dot: 'bg-brand' },
  warn: { text: 'text-ink', dot: 'bg-warn-dot' },
  muted: { text: 'text-ink-soft', dot: 'bg-line' },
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
  const toggleCollapse = useCallback(() => {
    setCollapsed((c) => {
      const next = !c
      try {
        localStorage.setItem('nf:nav-collapsed', next ? '1' : '0')
      } catch {
        /* 存不下也不挡住折叠 */
      }
      return next
    })
  }, [])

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
  /** 速查面板关掉后把光标还给打开它的人（? 键或侧栏帮助按钮），与命令面板同一套契约 */
  const helpInvoker = useRef<HTMLElement | null>(null)
  const openHelp = () => {
    helpInvoker.current = document.activeElement as HTMLElement | null
    setHelpOpen(true)
  }
  const closeHelp = () => {
    setHelpOpen(false)
    const el = helpInvoker.current
    requestAnimationFrame(() => {
      if (el?.isConnected) el.focus()
    })
  }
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
  /* 只读身份每页都要看见：页内横幅只在年表/素材库有，顶栏每页都在 */
  const readOnly = useRole() === '只读'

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
    // 分母按题材收：言情不写金手指，就不能让侧栏一直停在 6/8
    const gp = profileOf(project)
    const settingFilled = settingStatus({
      world: dims,
      factions,
      goldenFingers: fingers,
      characters: chars,
      tiers: powers?.tiers ?? [],
      terms,
      constraints: cons,
      numerics: nums,
    }, { dims: worldDimsFor(gp), hideGroups: hiddenGroupKeys(gp) }).score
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
      ...(tls > 0 && pageVisible(gp, '/timeline') ? ['/timeline'] : []),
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
  /* 跨零点要自己归零：顶栏是常驻的，熬夜到 0 点后不能还挂着昨天那一笔（定时器见 lib/useDayKey） */
  const dayKey = useDayKey()
  const todayWordsQuery = useLiveQuery(async () => {
    if (currentProjectId == null) return 0
    const rows = await db.opsDaily.where('projectId').equals(currentProjectId).toArray()
    const d = dayKey
    return rows.filter((r) => r.date === d).reduce((n, r) => n + (r.words || 0), 0)
  }, [currentProjectId, dayKey])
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
      hint: '大书一次拉不完，去同步页可以接着拉',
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
      key: `${currentProjectId}|today|${dayKey}`,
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
    projectsCount: projects?.length ?? 0,
    projectTitle: current?.title,
    // 题材/频道任一没填就别留一个孤零零的「·」
    projectMeta: current ? [current.genreGroup, current.channel].filter(Boolean).join(' · ') || undefined : undefined,
    words,
    targetWords: current?.targetWords ?? 0,
    done,
    todos: stage?.todos ?? { openForeshadows: 0, openAnnotations: 0 },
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
      if (mod && key === '\\') {
        // 折叠 / 展开侧栏。和按钮同一套状态与持久化，长文写作时多给一点正文宽度
        e.preventDefault()
        toggleCollapse()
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
        openHelp()
      }
    }
    window.addEventListener('keydown', onKey)
    // 侧栏「快捷键 ?」按钮也走这里，省得给每个子组件传一遍 setState
    const onHelp = () => openHelp()
    window.addEventListener('nf:help', onHelp)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('nf:help', onHelp)
    }
  }, [theme, navigate, toggleCollapse])


  return (
    <div className="grid h-full grid-cols-[auto_minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] print:block print:h-auto">
      {/* 键盘第一个 Tab 落在这里，一下跳进正文；顶栏排在侧栏之前，Tab 第二站就是书名。
          用 button 而不是 href="#main"：这一站走的是 hash 路由，锚点会把 #/settings 抢成 #main，
          跳完焦点也没落进 main（再按 Tab 又弹回面包屑）。这里显式 focus + 回到顶部。 */}
      <button
        type="button"
        onClick={() => {
          const el = mainRef.current
          if (!el) return
          el.focus()
          el.scrollTo({ top: 0 })
        }}
        className="min-h-7 sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:border focus:border-line focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-ink focus:shadow-[var(--elev-3)] focus:outline-2 focus:outline-offset-2 focus:outline-brand/45"
      >
        跳到主要内容
      </button>

      <header className="hdr-paper relative z-20 col-start-2 row-start-1 grid h-14 shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 print:hidden px-7">
        <div className="flex min-w-0 items-center gap-2">
          <nav aria-label="面包屑" className="flex min-w-0 items-center gap-1.5">
            <ol aria-label="当前位置" className="flex min-w-0 items-center gap-1.5">
              <li className="flex min-w-0 items-center gap-0.5">
                {current ? (
                  <>
                    <Link
                      to="/overview"
                      title={current.title || '未命名作品'}
                      className="inline-flex h-7 min-w-0 max-w-[170px] items-center truncate rounded-md px-1 text-small leading-none text-ink-soft transition-colors hover-solid hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/45"
                    >
                      {current.title || '未命名作品'}
                    </Link>
                    <ProjectSwitcher projects={projects ?? []} currentId={currentProjectId} />
                  </>
                ) : (
                  <Link
                    to="/projects"
                    className="inline-flex h-7 items-center truncate rounded-md px-1 text-small text-ink-soft transition-colors hover-solid hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/45"
                  >
                    去项目库选一本 →
                  </Link>
                )}
              </li>
              <li aria-hidden className="select-none px-0.5 text-small text-ink-soft/60">
                /
              </li>
              <li className="flex min-w-0 flex-1 items-center">
                <span aria-current="page" title={pageLabel} className="block min-w-[56px] max-w-[280px] truncate text-body font-semibold tracking-tight text-ink">
                  {pageLabel}
                </span>
              </li>
            </ol>
          </nav>
        </div>
        {/* 右侧两组：状态（这本书怎么样）｜ 账号（我是谁）。中间一根 1px 线，眼睛不用重新分组 */}
        <div className="flex shrink-0 items-center gap-3 text-small text-ink-soft">
          <div className="flex items-center gap-2">
            <FestivalBadge />
            <button
              onClick={openPalette}
              className="inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded-md px-1.5 leading-none text-ink-soft transition-[color,background-color] hover-solid hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/45"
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
                  这几个键帽只是视觉提示，读屏走按钮自己的 sr-only 文案，不然两套读法打架 */}
              <span aria-hidden className="hdr-kbd inline-flex items-center gap-0.5">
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
              className={`inline-flex h-7 min-w-7 shrink-0 items-center justify-center gap-1.5 rounded-md px-1.5 leading-none transition-[color,background-color] hover-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/45 ${CLOUD_TONE[cloud.tone].text}`}
            >
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${CLOUD_TONE[cloud.tone].dot}`} aria-hidden />
              {/* D-06：「已上云」不再写字 —— 一切正常时它是一个静默的绿点；
                  失败 / 待推 / 离线才把话说出来，别让作者在同一行读两套「存」 */}
              {cloud.tone !== 'ok' && <span className="inline">{cloud.short}</span>}
            </Link>
            {current && (location.pathname === '/manuscript' || location.pathname === '/ops') && (
              <Link
                to="/ops?focus=today"
                title={todayLabel}
                aria-label={todayAria}
                className="hdr-today inline-flex h-7 min-w-[92px] items-center gap-1.5 rounded-md px-1.5 tabular-nums transition-colors hover-solid hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/45"
              >
                <span className="text-ink-soft">今日</span>
                <span className="text-body font-medium leading-none text-ink">{todayWords.toLocaleString()}</span>
                <span className="text-ink-soft">字</span>
                {dailyGoal > 0 && todayWords >= dailyGoal && (
                  <span className="text-brand" aria-hidden title={`已达成日更目标 ${dailyGoal.toLocaleString()} 字`}>
                    ✓
                  </span>
                )}
              </Link>
            )}

            {/* 定宽占位 + 朗读区：不用 role="status"，否则它会排在页面内所有 [role=status]
                （人物页工具条、批量撤销条等）之前，抢走 .first() 并被读屏重复朗读 */}
            <span
              aria-live={savePhase === 'failed' ? 'assertive' : 'polite'}
              aria-atomic="true"
              className={`inline-flex min-w-[74px] items-center justify-end gap-1.5 tabular-nums ${
                savePhase === 'failed' ? 'text-accent' : 'text-ink-soft'
              }`}
              title={
                savePhase === 'failed'
                  ? '这一笔没落盘，改动还在本机内存里；先别关窗口，去正文页重试'
                  : savePhase === 'saving'
                    ? '正在写进本机数据库'
                    : '刚存好 · 想看更早的版本，去正文页的存档'
              }
            >
              {saveLabel && (
                <>
                  <span
                    aria-hidden
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      savePhase === 'failed'
                        ? 'bg-danger-dot'
                        : savePhase === 'saving'
                          ? 'animate-pulse bg-brand'
                          : 'bg-brand/45'
                    }`}
                  />
                  <span>{saveLabel}</span>
                </>
              )}
            </span>
          </div>

          <span aria-hidden className="h-4 w-px shrink-0 bg-line" />

          <div className="flex items-center gap-1">
            {readOnly && (
              <span
                className="rounded-full bg-line/60 px-2 py-0.5 text-small leading-none text-ink-soft"
                title="只读身份：只能看和批注，正文不可改"
              >
                只读
              </span>
            )}
            <AppearanceMenu
              theme={theme}
              onTheme={(next) => {
                setTheme(next)
                applyTheme(next)
              }}
            />
            {/* D-12：协作位是空占位 —— 单人产品下 CollabSlot 恒返回 null，调用点固定在账号组末尾，
            接后端再开（在线绿点 / 冲突红点都长在组件内）。别在顶栏别处再开第二个协作位。 */}
            <CollabSlot collaborators={collaborators} />
            <AccountMenu todayHint={current ? `今日 ${todayWords} 字` : undefined} />
          </div>
        </div>
      </header>

      <aside
        className={`tex-panel col-start-1 row-span-2 ${collapsed ? 'w-[52px]' : 'w-[228px]'} shrink-0 flex-col bg-paper-deep print:hidden`}
      >
        <SidebarContent {...sidebarProps} collapsed={collapsed} onToggleCollapse={toggleCollapse} />
      </aside>
      <div className="col-start-2 row-start-2 flex min-h-0 min-w-0 flex-col">


        <UpdateBanner />

        <main
          id="main"
          tabIndex={-1}
          ref={mainRef}
          data-canvas
          className="thin-scroll min-h-0 flex-1 overflow-y-auto outline-none bg-[radial-gradient(circle_at_16%_-12%,var(--paper-glow)_0%,transparent_58%)] px-[var(--main-pad)] pb-6 print:h-auto print:overflow-visible print:bg-white print:p-0 pt-6">
          <div key={location.pathname} className="page-enter mx-auto max-w-[1320px]">
            <Outlet />
          </div>
        </main>
      </div>




      {/* 按住修饰键时，全站键帽跟着沉 —— 挂在这里，任何页面都吃得到 */}
      <KeyCaps />

      {paletteOpen && <CommandPalette onClose={closePalette} />}
      {helpOpen && <ShortcutsHelp onClose={closeHelp} />}

    </div>
  )
}
