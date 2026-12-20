export type Theme = 'light' | 'dark'
/** 用户选择的偏好；system 表示跟随操作系统 */
export type ThemePref = Theme | 'system'

/** 四套调子：同一套 token，换个值就是另一张皮 */
export type Palette = 'paper' | 'ink' | 'sun' | 'green'

const KEY = 'nf:theme'
const PALETTE_KEY = 'nf:palette'

export const PALETTES: {
  id: Palette
  name: string
  note: string
  /** 预览用的三块色：底 / 主色 / 字色 */
  light: [string, string, string]
  dark: [string, string, string]
}[] = [
  { id: 'paper', name: '纸感', note: '暖米宣纸 · 青绿，温润书卷', light: ['#faf8f4', '#0f6b62', '#1f1d1a'], dark: ['#14120e', '#4cb8a8', '#e8e2d5'] },
  { id: 'ink', name: '玄墨', note: '冷灰宣纸 · 黛青，沉稳克制', light: ['#f1f2f0', '#33505c', '#20262a'], dark: ['#121619', '#7fa8b5', '#d8dee0'] },
  { id: 'sun', name: '暖阳', note: '奶油手账 · 珊瑚橙，轻松活泼', light: ['#fff6ec', '#e0704a', '#3a2c22'], dark: ['#261a13', '#f0936a', '#f3e3d2'] },
  { id: 'green', name: '青山', note: '青灰留白 · 青碧，冷雅山水', light: ['#eef3ef', '#3a7a6a', '#1f302a'], dark: ['#111a17', '#74b8a2', '#d6e4dd'] },
]

/** 首屏脚本和这里读同一个 key，避免「先白一下再变黑」 */
export function systemTheme(): Theme {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/** 实际生效的深浅：system 时按系统设置解析 */
export function readTheme(): Theme {
  const pref = readThemePref()
  return pref === 'system' ? systemTheme() : pref
}

/** 用户存的偏好，可能是 system */
export function readThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'dark' || v === 'light' || v === 'system') return v
  } catch {
    /* 隐私模式下读不到，跟随系统 */
  }
  return 'system'
}

export function applyTheme(pref: ThemePref) {
  const theme = pref === 'system' ? systemTheme() : pref
  document.documentElement.classList.toggle('dark', theme === 'dark')
  document.documentElement.style.colorScheme = theme
}

export function saveTheme(pref: ThemePref) {
  try {
    localStorage.setItem(KEY, pref)
  } catch {
    /* 存不下也不影响当前这屏 */
  }
}

/** 选了「跟随系统」时，系统换深浅要立刻跟上；返回取消订阅函数 */
export function watchSystemTheme(): () => void {
  const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
  if (!mq) return () => {}
  const onChange = () => {
    if (readThemePref() === 'system') applyTheme('system')
  }
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}

export function readPalette(): Palette {
  try {
    const v = localStorage.getItem(PALETTE_KEY)
    if (v && PALETTES.some((p) => p.id === v)) return v as Palette
    // 存过已下线的调子就清掉，否则每次启动都要走一遍回退
    if (v) localStorage.removeItem(PALETTE_KEY)
  } catch {
    /* 同上 */
  }
  return 'paper'
}

export function applyPalette(palette: Palette) {
  document.documentElement.setAttribute('data-palette', palette)
}

export function savePalette(palette: Palette) {
  try {
    localStorage.setItem(PALETTE_KEY, palette)
  } catch {
    /* 同上 */
  }
}

/* ---------------- 校对主题与布局密度 ----------------
   主题（light/dark）换明暗，调子（palette）换配色；这两套正交。
   再加两条正交的视觉模式：
     contrast 高对比校对：加深正文与描边、弱化装饰，适合逐字校对；
     focus    写作专注：弱化边框、提升正文对比、压掉界面噪音，只留字。
   两者都通过 html[data-mode] 由 CSS 统一换值，刷新后由 main.tsx 首屏脚本恢复。 */
export type ViewMode = 'normal' | 'contrast' | 'focus'
const MODE_KEY = 'nf:view-mode'

export function readViewMode(): ViewMode {
  try {
    const v = localStorage.getItem(MODE_KEY)
    if (v === 'contrast' || v === 'focus' || v === 'normal') return v
  } catch {
    /* 隐私模式 */
  }
  return 'normal'
}

export function applyViewMode(mode: ViewMode) {
  document.documentElement.setAttribute('data-mode', mode)
}

export function saveViewMode(mode: ViewMode) {
  try {
    localStorage.setItem(MODE_KEY, mode)
  } catch {
    /* ignore */
  }
  applyViewMode(mode)
}

/* 布局密度：舒适 / 标准 / 紧凑，统一影响卡片 padding、表格行高、说明显示。
   通过 html[data-density] 交给 CSS 变量，全站页面同步变化，不碰 960px 布局断点。 */
export type Density = 'comfortable' | 'standard' | 'compact'
const DENSITY_KEY = 'nf:density'

export function readDensity(): Density {
  try {
    const v = localStorage.getItem(DENSITY_KEY)
    if (v === 'comfortable' || v === 'standard' || v === 'compact') return v
  } catch {
    /* 隐私模式 */
  }
  return 'standard'
}

export function applyDensity(density: Density) {
  document.documentElement.setAttribute('data-density', density)
}

export function saveDensity(density: Density) {
  try {
    localStorage.setItem(DENSITY_KEY, density)
  } catch {
    /* ignore */
  }
  applyDensity(density)
}
