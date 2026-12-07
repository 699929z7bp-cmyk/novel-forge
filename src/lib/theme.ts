export type Theme = 'light' | 'dark'

/** 五套调子：同一套 token，换个值就是另一张皮 */
export type Palette = 'paper' | 'ink' | 'indigo' | 'wood' | 'slate'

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
  { id: 'paper', name: '纸感', note: '暖米底 · 青绿', light: ['#faf8f4', '#0f6b62', '#1f1d1a'], dark: ['#14120e', '#4cb8a8', '#e8e2d5'] },
  { id: 'ink', name: '墨黑', note: '近黑底 · 冷白', light: ['#f6f7f9', '#2563eb', '#12141a'], dark: ['#0d0f13', '#6ea8ff', '#e8ecf3'] },
  { id: 'indigo', name: '靛蓝', note: '蓝灰底 · 靛蓝', light: ['#f4f6fb', '#3b5bdb', '#17203a'], dark: ['#0d1220', '#7c94ff', '#e5ebf8'] },
  { id: 'wood', name: '暖木', note: '旧纸底 · 褐金', light: ['#f7f0e3', '#8a5a2b', '#2b2117'], dark: ['#191309', '#d9a05b', '#f1e5d1'] },
  { id: 'slate', name: '冷灰', note: '灰白底 · 朱红', light: ['#f7f7f5', '#b3402f', '#26282a'], dark: ['#121313', '#e0674f', '#ecebe7'] },
]

/** 首屏脚本和这里读同一个 key，避免「先白一下再变黑」 */
export function readTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'dark' || v === 'light') return v
  } catch {
    /* 隐私模式下读不到，跟随系统 */
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark')
  document.documentElement.style.colorScheme = theme
}

export function saveTheme(theme: Theme) {
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    /* 存不下也不影响当前这屏 */
  }
}

export function readPalette(): Palette {
  try {
    const v = localStorage.getItem(PALETTE_KEY)
    if (v && PALETTES.some((p) => p.id === v)) return v as Palette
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
