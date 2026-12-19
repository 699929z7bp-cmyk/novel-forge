/**
 * 响应式壳层契约用例：
 *   1440 → 固定 228px 侧栏，无汉堡
 *   800  → 52px 图标条 + 抽屉；Esc 关闭且焦点归还
 *   390  → 无内联侧栏；汉堡开抽屉；点导航后自动关闭并跳页；无横向溢出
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
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
})
await ctx.route('**tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
await page.goto(`${BASE}/#/overview`, { waitUntil: 'domcontentloaded' })
await page.getByRole('heading', { name: /总览/ }).first().waitFor({ timeout: 30000 }).catch(() => {})
await sleep(600)

const hamburger = page.getByRole('button', { name: '打开导航' })
const inlineSidebar = page.locator('aside.tex-panel').first()

// 1. 宽屏：固定侧栏，无汉堡
await page.setViewportSize({ width: 1440, height: 900 })
await sleep(300)
ok('1440：汉堡隐藏', !(await hamburger.isVisible()))
ok('1440：固定侧栏可见', await inlineSidebar.isVisible())
ok('1440：侧栏 228px', Math.round((await inlineSidebar.boundingBox()).width) === 228)

// 2. 中屏：52px 图标条 + 抽屉，Esc 关闭并还焦
await page.setViewportSize({ width: 800, height: 900 })
await sleep(400)
ok('800：汉堡出现', await hamburger.isVisible())
ok('800：图标条 52px', Math.round((await inlineSidebar.boundingBox()).width) === 52)
await hamburger.click()
await page.locator('#shell-nav-drawer').waitFor()
ok('800：抽屉打开', await page.locator('#shell-nav-drawer').isVisible())
ok('800：抽屉里是完整导航', await page.locator('#shell-nav-drawer').getByRole('link', { name: /伏笔簿/ }).isVisible())
ok('800：抽屉打开时背景整体 inert', await page.evaluate(() =>
  [...document.querySelectorAll('[data-shell-bg]')].length > 0 &&
  [...document.querySelectorAll('[data-shell-bg]')].every((el) => el.hasAttribute('inert')),
))
ok('800：焦点落在抽屉第一项', await page.evaluate(() => {
  const d = document.getElementById('shell-nav-drawer')
  const items = [...d.querySelectorAll('a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])')]
    .filter((el) => el.getClientRects().length > 0)
  return document.activeElement === items[0]
}))
await page.keyboard.press('Shift+Tab')
ok('800：Shift+Tab 从首项绕到末项，不跑回正文', await page.evaluate(() => {
  const d = document.getElementById('shell-nav-drawer')
  const items = [...d.querySelectorAll('a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])')]
    .filter((el) => el.getClientRects().length > 0)
  return document.activeElement === items[items.length - 1]
}))
for (let i = 0; i < 4; i += 1) await page.keyboard.press('Tab')
ok('800：连续 Tab 始终留在抽屉内', await page.evaluate(() =>
  document.getElementById('shell-nav-drawer').contains(document.activeElement),
))
await page.keyboard.press('Escape')
await sleep(250)
ok('800：Esc 关闭抽屉', (await page.locator('#shell-nav-drawer').count()) === 0)
ok('800：焦点归还汉堡', await hamburger.evaluate((el) => document.activeElement === el))
ok('800：关闭后背景 inert 已撤销', await page.evaluate(() =>
  [...document.querySelectorAll('[data-shell-bg]')].every((el) => !el.hasAttribute('inert')),
))

// 3. 手机：无内联侧栏，点导航跳页且抽屉自动关闭
await page.setViewportSize({ width: 390, height: 844 })
await sleep(400)
ok('390：无内联侧栏', (await inlineSidebar.count()) === 0)
ok('390：汉堡出现', await hamburger.isVisible())
ok('390：无横向溢出', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1))
await hamburger.click()
await page.locator('#shell-nav-drawer').waitFor()
const box = await page.locator('#shell-nav-drawer').boundingBox()
ok('390：抽屉宽度 288px', Math.round(box.width) === 288, String(Math.round(box.width)))
await page.locator('#shell-nav-drawer').getByRole('link', { name: /人物谱系/ }).click()
await sleep(400)
ok('390：点导航后跳页', page.url().includes('/characters'), page.url())
ok('390：跳页后抽屉关闭', (await page.locator('#shell-nav-drawer').count()) === 0)

// 4. 遮罩点击关闭
await hamburger.click()
await page.locator('#shell-nav-drawer').waitFor()
await page.mouse.click(370, 400)
await sleep(250)
ok('390：点遮罩关闭抽屉', (await page.locator('#shell-nav-drawer').count()) === 0)

// 5. 切回宽屏自动收起抽屉
await hamburger.click()
await page.locator('#shell-nav-drawer').waitFor()
await page.setViewportSize({ width: 1440, height: 900 })
await sleep(400)
ok('宽屏恢复：抽屉自动关闭', (await page.locator('#shell-nav-drawer').count()) === 0)
ok('宽屏恢复：固定侧栏回来', await inlineSidebar.isVisible())

await browser.close()
server.kill()
console.log(fail.length ? `\n${fail.length} 项失败：${fail.join('、')}` : '\n全部通过')
process.exit(fail.length ? 1 : 0)
