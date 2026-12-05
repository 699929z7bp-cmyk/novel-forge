export type Theme = 'light' | 'dark'

const KEY = 'nf:theme'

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
