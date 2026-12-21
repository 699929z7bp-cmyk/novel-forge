/**
 * e2e 前置体检。
 *
 * 为什么要有这个文件：`a.mjs && b.mjs && ...` 这种链，最坑的不是「哪个挂了」，
 * 而是「全都没挂，其实一条断言都没跑」——端口残留、dist 是旧的、浏览器路径不对，
 * 脚本可能什么都不做就 exit 0，人看到一串绿就以为验过了。
 *
 * 这里把三件事在开跑前查死，任一不满足就带上原因 exit 1：
 *   1. dist 存在，且不比 src 旧（改了源码忘了 build，等于在测上一版）
 *   2. 有可用的 Chromium（Edge / Chrome / NF_CHROMIUM）
 *   3. 每个脚本要用的端口是空的（上次跑崩了留着的 preview 会顶掉这次）
 */
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import { fileURLToPath } from 'node:url'

// 必须走 fileURLToPath：中文目录会被 percent-encode，手撕 pathname 会得到 %E6%96%B0 这种鬼路径
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** 每个 setting 脚本的默认端口（与脚本里的 ?? 默认值一致，改一处要同步） */
const PORTS = [
  ['setting-b2', Number(process.env.NF_E2E_PORT ?? 4177)],
  ['setting-b3', Number(process.env.NF_E2E_PORT_B3 ?? 4178)],
  ['setting-b4', Number(process.env.NF_E2E_PORT_B4 ?? 4179)],
  ['setting-b5', Number(process.env.NF_E2E_PORT ?? 4180)],
  ['setting-b6', Number(process.env.NF_E2E_PORT ?? 4181)],
  ['setting-b7', Number(process.env.NF_E2E_PORT ?? 4182)],
  ['setting-b8', Number(process.env.NF_E2E_PORT ?? 4188)],
  ['setting-b9', Number(process.env.NF_E2E_PORT ?? 4189)],
  ['setting-b10', Number(process.env.NF_E2E_PORT ?? 4191)],
  ['setting-b11', Number(process.env.NF_E2E_PORT ?? 4193)],
  ['setting-b12', Number(process.env.NF_E2E_PORT ?? 4195)],
]

const problems = []

/* 1. dist 与 src 的新旧 */
const distIndex = path.join(ROOT, 'dist', 'index.html')
if (!fs.existsSync(distIndex)) {
  problems.push('dist/index.html 不存在 —— 先 `npm run build`')
} else {
  const distAt = fs.statSync(distIndex).mtimeMs
  const newest = { file: '', at: 0 }
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name)
      if (e.isDirectory()) walk(full)
      else if (/\.(tsx?|css)$/.test(e.name)) {
        const at = fs.statSync(full).mtimeMs
        if (at > newest.at) {
          newest.at = at
          newest.file = full
        }
      }
    }
  }
  walk(path.join(ROOT, 'src'))
  if (newest.at > distAt + 1000) {
    problems.push(
      `dist 比源码旧（${path.relative(ROOT, newest.file)} 改过但没 build） —— 现在跑等于在测上一版，先 \`npm run build\``,
    )
  }
}

/* 2. 浏览器 */
// 候选顺序：显式 NF_CHROMIUM → Windows 硬编码 Edge/Chrome → ms-playwright 目录解析 → playwright 默认安装路径。
// CI 是 Linux，playwright install 装在 ~/.cache/ms-playwright，硬编码 Windows 路径查不到，
// 最后兜底用 playwright 自己解析的可执行文件，否则 Linux 上 preflight 会误判「找不到 Chromium」。
const { chromiumLaunchOptions } = await import('./chromium.mjs')
let browser = process.env.NF_CHROMIUM
if (!browser || !fs.existsSync(browser)) {
  browser = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(
    (p) => fs.existsSync(p),
  ) || ''
}
if (!browser || !fs.existsSync(browser)) {
  browser = chromiumLaunchOptions().executablePath || ''
}
if (!browser || !fs.existsSync(browser)) {
  const { chromium } = await import('playwright')
  browser = chromium.executablePath()
}
if (!browser || !fs.existsSync(browser)) {
  problems.push('找不到 Chromium —— 设 NF_CHROMIUM 指向 msedge.exe/chrome.exe，或装一个 Edge')
}

/* 3. 端口 */
const free = (port) =>
  new Promise((res) => {
    const s = net.createServer()
    s.once('error', () => res(false))
    s.once('listening', () => s.close(() => res(true)))
    s.listen(port, '127.0.0.1')
  })

const busy = []
for (const [name, port] of PORTS) {
  if (!(await free(port))) busy.push(`${name} :${port}`)
}
if (busy.length) {
  problems.push(`端口被占：${busy.join('、')} —— 上次 preview 没退干净，先结束占用进程（或换 NF_E2E_PORT*）`)
}

if (problems.length) {
  console.error('\n✗ e2e 前置检查没过，一个都没跑：')
  for (const p of problems) console.error('  · ' + p)
  console.error('')
  process.exit(1)
}

console.log(`✓ e2e 前置就绪（dist 新、浏览器 ${path.basename(browser)}、端口 ${PORTS.map((x) => x[1]).join('/')} 空闲）`)
