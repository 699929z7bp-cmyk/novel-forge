/**
 * e2e 共用的浏览器可执行文件解析。
 *
 * Playwright 1.65 自带的内核版本号（1255）和本机已下载的版本号（如 1260）常常对不上，
 * 直接 chromium.launch() 会报 "Executable doesn't exist ... chromium_headless_shell-1255"。
 * 优先用显式环境变量，其次从 ms-playwright 目录里挑已装的最高版本；都没有时返回空对象，
 * 交回 Playwright 默认解析（别的平台/干净环境仍可正常使用）。
 */
import { existsSync, readdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export function chromiumLaunchOptions() {
  const explicit = process.env.PW_CHROME || process.env.NF_CHROMIUM
  if (explicit) return existsSync(explicit) ? { executablePath: explicit } : {}

  const dir = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
  if (!existsSync(dir)) return {}

  const found = []
  for (const name of readdirSync(dir)) {
    const m = /^chromium(?:_headless_shell)?-(\d+)$/.exec(name)
    if (!m) continue
    const isShell = name.startsWith('chromium_headless_shell')
    const exe = isShell
      ? path.join(dir, name, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe')
      : path.join(dir, name, 'chrome-win64', 'chrome.exe')
    if (existsSync(exe)) found.push({ version: Number(m[1]), isShell, exe })
  }
  if (!found.length) return {}
  found.sort((a, b) => b.version - a.version || Number(a.isShell) - Number(b.isShell))
  return { executablePath: found[0].exe }
}
