/**
 * 桌面壳层契约用例（纯桌面形态：无移动端抽屉、无汉堡）：
 *   1440 → 固定 228px 侧栏；折叠 → 52px 图标条，偏好存本机
 *   960  → 最小窗口（tauri minWidth）下侧栏仍常驻，不退化抽屉；无横向溢出
 *   1024/1280/1440 → 侧栏宽度稳定 228px
 *   跳页 → 折叠偏好保持；Tab 首项是「跳到主要内容」
 * 跑法：npm run build，再 node e2e/verify-responsive-shell.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4181)
const BASE = `http://127.0.0.1:${PORT}`

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

const { chromium } = await import('playwright')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
})
const stop = () => { if (!server.killed) server.kill() }
process.on('exit', stop)
for (let i = 0; i < 80; i++) {
  try { if ((await fetch(BASE)).ok) break } catch { await sleep(250) }
}

const fail = []
const ok = (name, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`)
  if (!cond) fail.push(name)
}

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await ctx.addInitScript(() => {
  localStorage.setItem('nf:sync-token', 's-e2e')
  localStorage.setItem('nf:sync-user', '测试')
  localStorage.setItem('nf:nav-collapsed', '0')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
})
await ctx.route('**tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
await page.goto(`${BASE}/#/overview`, { waitUntil: 'domcontentloaded' })
await page.getByRole('heading', { name: /总览/ }).first().waitFor({ timeout: 30000 }).catch(() => {})
await sleep(600)

const inlineSidebar = page.locator('aside.tex-panel').first()
const hamburger = page.getByRole('button', { name: '打开导航' })
const drawer = page.locator('#shell-nav-drawer')
const widthOf = async () => Math.round((await inlineSidebar.boundingBox()).width)

// 1. 宽屏：固定侧栏，无汉堡、无抽屉
await page.setViewportSize({ width: 1440, height: 900 })
await sleep(300)
ok('1440：无汉堡按钮', (await hamburger.count()) === 0)
ok('1440：固定侧栏可见', await inlineSidebar.isVisible())
ok('1440：侧栏 228px', (await widthOf()) === 228, String(await widthOf()))
ok('1440：无抽屉节点', (await drawer.count()) === 0)

// 2. 手动折叠 → 52px 图标条，偏好写本机
await page.getByRole('button', { name: '折叠侧栏' }).click()
await sleep(250)
ok('折叠：侧栏 52px', (await widthOf()) === 52, String(await widthOf()))
ok('折叠：偏好写入 nf:nav-collapsed', await page.evaluate(() => localStorage.getItem('nf:nav-collapsed') === '1'))
ok('折叠：出现展开按钮', await page.getByRole('button', { name: '展开侧栏' }).isVisible())
ok('折叠：品牌副标题收起', (await inlineSidebar.getByText('创作管理系统').count()) === 0)

// 3. 跳页后偏好保持（桌面软件：折叠是本机偏好，不随视口变）
await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
await sleep(500)
ok('跳页：侧栏仍折叠 52px', (await widthOf()) === 52, String(await widthOf()))

// 4. 展开恢复
await page.getByRole('button', { name: '展开侧栏' }).click()
await sleep(250)
ok('展开：侧栏回到 228px', (await widthOf()) === 228, String(await widthOf()))
ok('展开：偏好更新为 0', await page.evaluate(() => localStorage.getItem('nf:nav-collapsed') === '0'))

// 5. 最小窗口 960：侧栏常驻，不退化抽屉
await page.setViewportSize({ width: 960, height: 900 })
await sleep(350)
ok('960：侧栏常驻', await inlineSidebar.isVisible())
ok('960：无汉堡', (await hamburger.count()) === 0)
ok('960：无抽屉', (await drawer.count()) === 0)
ok('960：无横向溢出', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1))

// 6. 桌面多分辨率侧栏宽度稳定
for (const w of [1024, 1280, 1440]) {
  await page.setViewportSize({ width: w, height: 900 })
  await sleep(250)
  ok(`${w}：侧栏仍 228px`, (await widthOf()) === 228, String(await widthOf()))
}

// 7. 键盘：Tab 首项是跳过侧栏直达正文（真重载以重置焦点起点）
await page.reload({ waitUntil: 'domcontentloaded' })
await sleep(500)
await page.keyboard.press('Tab')
const firstTabText = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '(无焦点)')
ok('Tab 首项是跳到主要内容', firstTabText.includes('跳到主要内容'), `实际：${firstTabText.slice(0, 50)}`)

await browser.close()
server.kill()
console.log(fail.length ? `\n${fail.length} 项失败：${fail.join('、')}` : '\n全部通过')
process.exit(fail.length ? 1 : 0)
