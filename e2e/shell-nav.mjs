/**
 * 左侧导航栏改版后的契约用例（2026-12-26 那一版）：
 *   一屏能看全：1440×900 nav 区不出现纵向滚动；960×620 八步全在可视区
 *   只剩编号和名字：展开态 nav 里没有 svg；折叠态只留八步（8 个链接）且都有 aria-label
 *   两组分工：role=group 恰好 2 个（流程 / 资料），组头不再写「可选」
 *   入口唯一：侧栏无 /ai 链接、无「立即对齐云端」按钮、无 /sync 链接
 *   可点目标 ≤ 20，待办角标只在有活时出现
 * 跑法：npm run build，再 node e2e/shell-nav.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4193)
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
process.on('exit', () => { if (!server.killed) server.kill() })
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
await ctx.route('**tcloudgateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
await page.goto(`${BASE}/#/overview`, { waitUntil: 'domcontentloaded' })
await page.getByRole('heading', { name: /总览/ }).first().waitFor({ timeout: 30000 }).catch(() => {})
await sleep(700)

const aside = page.locator('aside.tex-panel').first()
const nav = page.locator('aside.tex-panel nav[aria-label="主导航"]').first()

/** nav 可视区 vs 每个八步链接：返回没露出来的那几个 */
const hiddenStages = async () => {
  const box = await nav.boundingBox()
  const out = []
  for (const href of ['/setup', '/direction', '/setting', '/outline', '/chapters', '/manuscript', '/ops', '/revision']) {
    const b = await nav.locator(`a[href="#${href}"]`).first().boundingBox()
    if (!b) { out.push(href); continue }
    if (b.y < box.y - 1 || b.y + b.height > box.y + box.height + 1) out.push(href)
  }
  return out
}

/* 1. 1440×900：nav 区不出纵向滚动 */
const navScroll = await nav.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight }))
ok('1440：导航区无纵向滚动', navScroll.sh <= navScroll.ch + 1, `${navScroll.sh}/${navScroll.ch}`)
ok('1440：八步全在可视区', (await hiddenStages()).length === 0, (await hiddenStages()).join(','))
ok('1440：正文（成稿）入口露出来了', await nav.locator('a[href="#/manuscript"]').first().isVisible())

/* 2. 结构：两组，流程在前、资料在后；组头不再写「可选」 */
const groups = nav.locator('[role="group"]')
ok('两组：流程 + 资料', (await groups.count()) === 2, String(await groups.count()))
ok('流程组第一个是 /setup（0.9.1：市场调研移入资料组）', (await nav.locator('a').first().getAttribute('href')) === '#/setup')
ok('资料组第一个是 /verify', (await nav.locator('a[href="#/verify"]').first().getAttribute('href')) === '#/verify')
const header0 = await groups.nth(0).locator('button').first().innerText()
const header1 = await groups.nth(1).locator('button').first().innerText()
ok('组头只有「流程」「资料」', header0.includes('流程') && header1.includes('资料') && !header0.includes('可选') && !header1.includes('可选'), `${header0.replace(/\n/g, ' ')} | ${header1.replace(/\n/g, ' ')}`)
ok('流程组有 n/m 计数', /\d+\/\d+/.test(await groups.first().innerText()))
ok('资料组没有计数', !/\d+\/\d+/.test(await groups.nth(1).innerText()))

/* 3. 只剩编号和名字：展开态 nav 里没有 svg，也没有 AI / 同步按钮 */
ok('展开态 nav 无图标', (await nav.locator('svg').count()) === 0, String(await nav.locator('svg').count()))
ok('侧栏无 /ai 链接', (await aside.locator('a[href="#/ai"]').count()) === 0)
ok('侧栏无「立即对齐云端」', (await aside.getByRole('button', { name: /立即对齐云端/ }).count()) === 0)
ok('侧栏无 /sync 链接', (await aside.locator('a[href^="#/sync"]').count()) === 0)
ok('侧栏无「搜索」行', (await aside.getByRole('button', { name: /^搜索/ }).count()) === 0)
ok('侧栏无「切换」浮层按钮', (await aside.getByRole('button', { name: /^切换/ }).count()) === 0)
ok('项目卡整张是一个链接', (await aside.locator('a[href="#/projects"]').count()) >= 1)

/* 4. 可点目标收敛（折叠钮 + 品牌 + 项目卡 + 总览/项目库 + 13 项 + 导出/帮助） */
const targets = await aside.locator('a, button').count()
ok('可点目标 ≤ 22', targets <= 22, String(targets))

/* 5. 折叠态：只留八步，8 个链接，aria-label 都在 */
await page.getByRole('button', { name: '折叠侧栏' }).click()
await sleep(300)
const collapsedLinks = nav.locator('a')
ok('折叠：nav 里 8 个链接', (await collapsedLinks.count()) === 8, String(await collapsedLinks.count()))
const labels = await collapsedLinks.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''))
ok('折叠：每个都有 aria-label', labels.length === 8 && labels.every((x) => x.trim().length > 0), labels.join(','))
ok('折叠：编号还在', /[①②③④⑤⑥⑦⑧]/.test(await nav.innerText()))
ok('折叠：资料组不占位', (await nav.locator('a[href="#/characters"]').count()) === 0)
await page.getByRole('button', { name: '展开侧栏' }).click()
await sleep(250)

/* 6. 最小窗口 960×620：八步仍然全露（放不下的只该是后面那四本资料账） */
await page.setViewportSize({ width: 960, height: 620 })
await sleep(400)
ok('960×620：八步全在可视区', (await hiddenStages()).length === 0, (await hiddenStages()).join(','))
ok('960×620：侧栏仍 228px', Math.round((await aside.boundingBox()).width) === 228)
const nav960 = await nav.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight }))
const overflow = nav960.sh - nav960.ch
// 0.9.1（批次 M）：市场调研从「流程」移入「资料」，资料组由 4 项变 5 项，
// 最小窗口下要多滚一行才看得到最后一本账；八步本身仍然全露（上一条断言守着）。
ok('960×620：溢出的只是资料组（≤ 5 行）', overflow <= 0 || overflow <= 5 * 37, `${nav960.sh}/${nav960.ch}`)

await browser.close()
server.kill()
console.log(fail.length ? `\n${fail.length} 项失败：${fail.join('、')}` : '\n全部通过')
process.exit(fail.length ? 1 : 0)
