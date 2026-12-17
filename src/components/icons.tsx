import type { SVGProps } from 'react'

/**
 * 导航线性图标集。
 * 统一 24×24 网格、1.6 描边、currentColor 跟随文字色；不再用 Unicode 符号 / emoji 混排，
 * 跨平台字形、宽度、暗色适配都收敛在这一组组件里。
 */

type P = SVGProps<SVGSVGElement>

function base(props: P): P {
  return {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    ...props,
  }
}

export function IconOverview(props: P) {
  return (
    <svg {...base(props)}>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </svg>
  )
}

export function IconProjects(props: P) {
  return (
    <svg {...base(props)}>
      <path d="M5 4.5h9.5A2.5 2.5 0 0 1 17 7v12H7a2.5 2.5 0 0 1-2-2z" />
      <path d="M8.5 4.5V19" />
      <path d="M17 8.5h1.5a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H17" />
    </svg>
  )
}

export function IconSetup(props: P) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="12" cy="12" r="1" />
    </svg>
  )
}

export function IconVerify(props: P) {
  return (
    <svg {...base(props)}>
      <path d="M12 3l7 3v5c0 4.4-3 7.4-7 9-4-1.6-7-4.6-7-9V6z" />
      <path d="M9 12l2 2 4-4" />
    </svg>
  )
}

export function IconDirection(props: P) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M15.5 8.5l-2 5-5 2 2-5z" />
    </svg>
  )
}

export function IconSetting(props: P) {
  return (
    <svg {...base(props)}>
      <path d="M4 8h9M19 8h1M4 16h1M11 16h9" />
      <circle cx="15.5" cy="8" r="2" />
      <circle cx="7.5" cy="16" r="2" />
    </svg>
  )
}

export function IconCharacter(props: P) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20c1.2-3.2 3.8-5 7-5s5.8 1.8 7 5" />
    </svg>
  )
}

export function IconOutline(props: P) {
  return (
    <svg {...base(props)}>
      <rect x="9" y="3" width="6" height="4" rx="1" />
      <rect x="3" y="10" width="6" height="4" rx="1" />
      <rect x="15" y="10" width="6" height="4" rx="1" />
      <path d="M12 7v3M6 14v3M18 14v3" />
      <rect x="9" y="17" width="6" height="4" rx="1" />
    </svg>
  )
}

export function IconForeshadow(props: P) {
  return (
    <svg {...base(props)}>
      <path d="M12 3.5l1.7 5 5.1 1.7-5.1 1.7L12 17.5l-1.7-5.6L5.2 10.2l5.1-1.7z" />
    </svg>
  )
}

export function IconTimeline(props: P) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7v5l3 2" />
    </svg>
  )
}

export function IconMaterial(props: P) {
  return (
    <svg {...base(props)}>
      <path d="M3.5 7.5l4-4H20v13l-4 4H3.5z" />
      <circle cx="8" cy="8" r="1.2" />
    </svg>
  )
}

export function IconChapters(props: P) {
  return (
    <svg {...base(props)}>
      <path d="M8 6h13M8 12h13M8 18h13" />
      <path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
    </svg>
  )
}

export function IconManuscript(props: P) {
  return (
    <svg {...base(props)}>
      <path d="M5 19l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L9 18z" />
      <path d="M13 6l3 3" />
    </svg>
  )
}

export function IconOps(props: P) {
  return (
    <svg {...base(props)}>
      <path d="M4 20V4" />
      <path d="M4 16l4.5-5 4 3.5L18 7" />
    </svg>
  )
}

export function IconRevision(props: P) {
  return (
    <svg {...base(props)}>
      <path d="M4.5 12a7.5 7.5 0 0 1 13-5.1L20 9" />
      <path d="M20 4v5h-5" />
      <path d="M19.5 12a7.5 7.5 0 0 1-13 5.1L4 15" />
      <path d="M4 20v-5h5" />
    </svg>
  )
}

export function IconAi(props: P) {
  return (
    <svg {...base(props)}>
      <rect x="7" y="7" width="10" height="10" rx="2" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2" />
      <path d="M10 10h4v4h-4z" />
    </svg>
  )
}

export function IconSettings(props: P) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.8l.6 2.3a7 7 0 0 1 1.7 1l2.4-.5 1.5 2.6-1.8 1.6a7 7 0 0 1 0 2.2l1.8 1.6-1.5 2.6-2.4-.5a7 7 0 0 1-1.7 1l-.6 2.3-.6-2.3a7 7 0 0 1-1.7-1l-2.4.5-1.5-2.6 1.8-1.6a7 7 0 0 1 0-2.2L6.8 8.2l1.5-2.6 2.4.5a7 7 0 0 1 1.7-1z" />
    </svg>
  )
}

export function IconUniverse(props: P) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="1.8" />
      <ellipse cx="12" cy="12" rx="9" ry="4" />
      <ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(60 12 12)" />
    </svg>
  )
}

export function IconContracts(props: P) {
  return (
    <svg {...base(props)}>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v4h4" />
      <path d="M9 12h6M9 15h4" />
    </svg>
  )
}

export function IconTeam(props: P) {
  return (
    <svg {...base(props)}>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 19c1-3 3-4.5 5.5-4.5S13.5 16 14.5 19" />
      <circle cx="16.5" cy="9" r="2.2" />
      <path d="M16.5 13.8c2.3.2 4 1.6 4.5 4.2" />
    </svg>
  )
}

export function IconLicense(props: P) {
  return (
    <svg {...base(props)}>
      <rect x="4" y="7" width="16" height="10" rx="1.5" />
      <path d="M13 7v10" strokeDasharray="2.5 2.5" />
    </svg>
  )
}

export function IconCompliance(props: P) {
  return (
    <svg {...base(props)}>
      <path d="M12 3l7 3v5c0 4.4-3 7.4-7 9-4-1.6-7-4.6-7-9V6z" />
      <path d="M10 10.5h4M10 13h4M10 15.5h2.5" />
    </svg>
  )
}

const ICONS: Record<string, (props: P) => React.ReactElement> = {
  '/overview': IconOverview,
  '/projects': IconProjects,
  '/setup': IconSetup,
  '/verify': IconVerify,
  '/direction': IconDirection,
  '/setting': IconSetting,
  '/characters': IconCharacter,
  '/outline': IconOutline,
  '/foreshadows': IconForeshadow,
  '/timeline': IconTimeline,
  '/materials': IconMaterial,
  '/chapters': IconChapters,
  '/manuscript': IconManuscript,
  '/ops': IconOps,
  '/revision': IconRevision,
  '/ai': IconAi,
  '/settings': IconSettings,
  '/universe': IconUniverse,
  '/contracts': IconContracts,
  '/team': IconTeam,
  '/license': IconLicense,
  '/compliance': IconCompliance,
}

/** 按路由取导航图标；未收录的回落总览图标，避免渲染空壳 */
export function NavIcon({ to, className }: { to: string; className?: string }) {
  const Cmp = ICONS[to] ?? IconOverview
  return <Cmp className={className} />
}
