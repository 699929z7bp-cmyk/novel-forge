import { Link } from 'react-router-dom'
import type { Project } from '../db/types'
import { useApp } from '../store/app'
import { Popover } from './Popover'

/**
 * 顶栏书名旁的小三角：只做三件事——换一本、去项目库、新建一本。
 *
 * 不在顶栏里再查一次库：项目列表由 Layout 的 projectsByRecent 传进来，
 * 选完只改 currentProjectId，页面自己按新项目重查。切书后留在当前阶段页，
 * 和侧栏项目卡的「切换」保持同一套行为，别一个换书回总览、一个不回。
 */
export function ProjectSwitcher({ projects, currentId }: { projects: Project[]; currentId: number | null }) {
  const setCurrentProject = useApp((s) => s.setCurrentProject)
  const recent = projects.slice(0, 6)

  return (
    <Popover
      align="left"
      panelRole="menu"
      offset="mt-3.5"
      label="切换项目"
      // 窄屏（<480）顶栏右半边只剩图标，弹层贴着 ▾ 往右展开会出界，改成贴边抽屉
      panelClassName="w-[300px] overflow-hidden p-1.5 max-[479px]:fixed! max-[479px]:left-2! max-[479px]:right-2! max-[479px]:top-[60px]! max-[479px]:mt-0 max-[479px]:w-auto max-[479px]:max-w-none"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          onClick={toggle}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="切换项目"
          title="切换项目"
          className="tap inline-flex h-7 min-w-5 items-center justify-center rounded-md px-1 text-ink-soft/75 transition-colors hover-solid hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand/60"
        >
          <svg aria-hidden width="10" height="10" viewBox="0 0 10 10" fill="none" className="shrink-0">
            <path d="M2 3.9 5 6.9l3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="px-2 pb-1 pt-1.5 text-small tracking-[0.12em] text-ink-soft/85">最近打开</div>
          {recent.length === 0 && <div className="px-2 py-1.5 text-small leading-relaxed text-ink-soft/85">还没有项目，先新建一本</div>}
          {recent.map((p) => {
            const on = p.id != null && p.id === currentId
            return (
              <button
                key={p.id ?? p.title}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                onClick={() => {
                  if (p.id != null) setCurrentProject(p.id)
                  close()
                }}
                className="menu-item flex w-full items-center gap-2.5 px-2 py-1.5 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-h3 leading-tight ${on ? 'font-medium' : ''}`}>
                    {p.title || '未命名作品'}
                  </span>
                  <span className="mt-0.5 block truncate text-small leading-tight text-ink-soft/85">
                    {[p.genreGroup, p.channel].filter(Boolean).join(' · ') || '还没定题材'}
                  </span>
                </span>
                {on && <span className="shrink-0 text-small text-brand">✓</span>}
              </button>
            )
          })}
          <div className="mt-1 space-y-0.5 border-t border-line pt-1">
            <Link
              to="/projects"
              onClick={close}
              role="menuitem"
              className="menu-item flex w-full items-center justify-between px-2 py-1.5 text-left"
            >
              <span>全部项目</span>
              <span className="text-small text-ink-soft/85">{projects.length} 本</span>
            </Link>
            <Link to="/projects?new=1" onClick={close} role="menuitem" className="menu-item flex w-full items-center px-2 py-1.5 text-left text-brand">
              + 新建项目
            </Link>
          </div>
        </>
      )}
    </Popover>
  )
}
