/**
 * 设置页布局契约（批次 F）：把清单 §8 的「数字线」钉成可回归用例。
 *
 * 9 组断言，960×620 为主，1440×900 复核：
 *   1) 七个分区 tab 全部在 960×620 首屏内（底边 ≤ 620）
 *   2) 左栏容器高 ≤ 470；滚到底后 top 恒定（贴住），首段位移 ≤ 60
 *   3) 搜索「注销」→ 左栏只剩 1 项且 aria-selected=true，右侧留在账号分区
 *   4) 搜索 zzz → 左栏空态出现，右侧不再显示旧面板（无 Section 标题）
 *   5) 键盘路径：第 1 个 Tab 是「跳到主要内容」，Enter 后焦点落进 main，
 *      再 1 次 Tab 就到搜索框（合计 ≤ 8）；且 hash 不被锚点抢走
 *   6) 账号菜单 ≤ 6 项，且不存在两个落点相同的项（都指向 /settings）
 *   7) 账号页 tabpanel 内「林墨」只出现 1 次（标题区不重复）；注销第 2 步默认「保留本机缓存」
 *   8) 关于页总高 ≤ 2,400（960），首条日志版本 = package.json 的 version
 *   9) 设置域可点目标全部 ≥ 28×28（960 与 1440 各扫一遍）
 *
 * 跑法：先 npm run build，再 node e2e/verify-settings-layout.mjs。独立端口 4382。
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_SETTINGS_LAYOUT_PORT ?? 4382)
const BASE = `http://127.0.0.1:${PORT}`
const APP_VERSION = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

const { chromium } = await import('playwright')
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
process.on('exit', () => { if (!server.killed) server.kill() })
let up = false
for (let i = 0; i < 80; i++) {
  try { if ((await fetch(BASE)).ok) { up = true; break } } catch { /* 还没起来 */ }
  await sleep(250)
}
if (!up) { console.error('preview 没起来'); process.exit(1) }

const R = []
const check = (name, actual, expected) => {
  const pass = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${pass ? '' : `  (应为 ${JSON.stringify(expected)})`}`)
  R.push(pass)
  return pass
}
const info = (name, v) => console.log(`INFO  ${name}: ${JSON.stringify(v)}`)

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const ctx = await browser.newContext({ viewport: { width: 960, height: 620 } })
await ctx.addInitScript(() => {
  localStorage.setItem('nf:sync-token', 's-e2e')
  localStorage.setItem('nf:sync-user', '林墨')
  localStorage.setItem('nf:theme', 'light')
  localStorage.setItem('nf:nav-collapsed', '0')
})
await ctx.route('**tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))

const openSettings = async (hash = '/settings', reload = false) => {
  await page.goto(`${BASE}/#${hash}`, { waitUntil: 'domcontentloaded' })
  // 只换 hash 是 same-document 跳转，焦点会留在上一处；要量 Tab 顺序必须整页重载
  if (reload) await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByRole('heading', { name: '偏好设置', exact: true }).waitFor({ timeout: 30000 })
  await sleep(900)
}

/* 搜索框：左栏顶部，placeholder「搜设置…」 */
const SEARCH = 'input[placeholder^="搜设置"]'

try {
  await openSettings()

  /* ---- 1) 七个 tab 都在首屏 ---- */
  const tabs = await page.evaluate(() => {
    const list = [...document.querySelectorAll('[role="tab"]')]
    const vh = window.innerHeight
    return {
      n: list.length,
      maxBottom: Math.max(...list.map((t) => Math.round(t.getBoundingClientRect().bottom))),
      vh,
      allIn: list.every((t) => t.getBoundingClientRect().bottom <= vh),
      labels: list.map((t) => (t.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 6)),
    }
  })
  info('tabs', tabs)
  check('1) 七个分区 tab 全在 960×620 首屏内', [tabs.n, tabs.allIn], [7, true])

  /* ---- 2) 左栏几何：高 ≤470、滚到底贴住 ---- */
  const rail = async () => page.evaluate(() => {
    const s = document.querySelector('input[placeholder^="搜设置"]')
    const box = s?.closest('div[class*="sticky"], aside, div')
    const wrap = s?.parentElement?.parentElement
    const main = document.querySelector('main#main, main')
    return {
      railH: wrap ? Math.round(wrap.getBoundingClientRect().height) : null,
      top: wrap ? Math.round(wrap.getBoundingClientRect().top) : null,
      scrollTop: main ? Math.round(main.scrollTop) : 0,
      maxScroll: main ? Math.round(main.scrollHeight - main.clientHeight) : 0,
    }
  })
  const setScroll = (top) => page.evaluate((t) => {
    const main = document.querySelector('main#main, main')
    main.scrollTop = t
  }, top)

  const r0 = await rail()
  await setScroll(200)
  await sleep(300)
  const r200 = await rail()
  await setScroll(r0.maxScroll)
  await sleep(300)
  const rEnd = await rail()
  await setScroll(r0.maxScroll - 60)
  await sleep(250)
  const rEnd2 = await rail()
  info('左栏', { r0, r200, rEnd, rEnd2 })
  check('2) 左栏高 ≤470 且滚到底后 top 恒定', [
    r0.railH !== null && r0.railH <= 470,
    Math.abs(rEnd.top - rEnd2.top) <= 2,
    Math.abs(r0.top - rEnd.top) <= 60,
  ], [true, true, true])
  await setScroll(0)
  await sleep(200)

  /* ---- 3) 搜索「注销」只留一项，右侧跟着走 ---- */
  await page.locator(SEARCH).fill('注销')
  await sleep(500)
  const s3 = await page.evaluate(() => {
    const list = [...document.querySelectorAll('[role="tab"]')]
    const shown = list.filter((t) => t.getBoundingClientRect().height > 0 && getComputedStyle(t).display !== 'none')
    const sel = shown.filter((t) => t.getAttribute('aria-selected') === 'true')
    const panel = document.querySelector('[role="tabpanel"]')
    return {
      shown: shown.length,
      selText: (sel[0]?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 8),
      panelHead: (panel?.innerText || '').slice(0, 40).replace(/\s+/g, ' '),
    }
  })
  info('搜索「注销」', s3)
  check('3) 搜索结果 1 项、选中态在它身上、右侧是账号分区', [s3.shown, s3.selText.includes('账号'), s3.panelHead.includes('账号')], [1, true, true])

  /* ---- 4) 搜索 zzz：空态 + 右侧不留旧面板 ---- */
  await page.locator(SEARCH).fill('zzz')
  await sleep(500)
  const s4 = await page.evaluate(() => {
    const panel = document.querySelector('[role="tabpanel"]')
    const list = [...document.querySelectorAll('[role="tab"]')]
    return {
      shown: list.filter((t) => t.getBoundingClientRect().height > 0 && getComputedStyle(t).display !== 'none').length,
      empty: /没有|没找到|无匹配|试试/.test(document.body.innerText),
      headings: panel ? [...panel.querySelectorAll('h2, h3')].map((h) => h.innerText.trim()).filter(Boolean) : [],
      panelText: (panel?.innerText || '').replace(/\s+/g, ' ').slice(0, 60),
    }
  })
  info('搜索 zzz', s4)
  check('4) 空态可见，右侧不显示任何 Section 标题', [s4.shown, s4.empty, s4.headings.length], [0, true, 0])
  await page.locator(SEARCH).fill('')
  await sleep(400)

  /* ---- 5) 键盘：跳过侧栏直达搜索 ---- */
  await openSettings('/settings', true)
  const beforeHash = await page.evaluate(() => location.hash)
  await page.keyboard.press('Tab')
  const firstStop = await page.evaluate(() => (document.activeElement?.textContent || '').trim().slice(0, 12))
  await page.keyboard.press('Enter')
  await sleep(300)
  const afterEnter = await page.evaluate(() => ({
    tag: document.activeElement?.tagName.toLowerCase() || '',
    hash: location.hash,
  }))
  await page.keyboard.press('Tab')
  const secondStop = await page.evaluate(() => {
    const el = document.activeElement
    return { tag: el?.tagName.toLowerCase() || '', ph: el?.getAttribute('placeholder') || '' }
  })
  info('键盘路径', { firstStop, afterEnter, secondStop })
  check('5) Tab1=跳到主要内容 / Enter 落进 main / 再 1 次到搜索 / hash 不被抢', [
    firstStop.includes('跳到主要内容'),
    afterEnter.tag === 'main',
    secondStop.ph.startsWith('搜设置'),
    afterEnter.hash === beforeHash,
  ], [true, true, true, true])

  /* ---- 6) 账号菜单 ---- */
  const avatar = page.locator('button[aria-haspopup="menu"][title^="账号"]').first()
  if (await avatar.count()) {
    await avatar.click()
  }
  await sleep(400)
  const s6 = await page.evaluate(() => {
    const items = [...document.querySelectorAll('[role="menuitem"]')]
    const hrefs = items.map((i) => i.getAttribute('href') || i.querySelector('a')?.getAttribute('href') || '')
    return {
      n: items.length,
      labels: items.map((i) => (i.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 8)),
      hrefs,
      settingsDup: hrefs.filter((h) => h === '/settings' || h === '#/settings' || h === '/settings?tab=account').length,
    }
  })
  info('账号菜单', s6)
  check('6) 菜单项 ≤6 且无同落点重复', [s6.n <= 6, s6.settingsDup <= 1], [true, true])
  await page.keyboard.press('Escape')
  await sleep(300)

  /* ---- 7) 账号页：名字只出现 1 次；注销默认保留缓存 ---- */
  await openSettings('/settings?tab=account')
  const s7 = await page.evaluate(() => {
    const panel = document.querySelector('[role="tabpanel"]')
    const t = panel?.innerText || ''
    return {
      nameCount: (t.match(/林墨/g) || []).length,
      radios: [...panel.querySelectorAll('input[type="radio"]')].map((r) => ({ v: r.value, checked: r.checked })),
    }
  })
  const delStart = page.getByRole('button', { name: '开始注销' })
  if (await delStart.count()) {
    await delStart.click()
    await sleep(300)
    await page.getByRole('checkbox', { name: /我已经导出过备份/ }).check()
    await page.getByPlaceholder(/输入用户名/).fill('林墨')
    await sleep(200)
    const next = page.getByRole('button', { name: '下一步' })
    if (await next.isEnabled()) { await next.click(); await sleep(400) }
  }
  const keepOn = await page.getByRole('radio', { name: /^保留（推荐/ }).isChecked().catch(() => null)
  const wipeOn = await page.getByRole('radio', { name: /^一起清空/ }).isChecked().catch(() => null)
  info('注销第 2 步', { keepOn, wipeOn })
  check('7) 名字只出现 1 次；注销第 2 步默认「保留本机缓存」', [s7.nameCount, keepOn === true, wipeOn === false], [1, true, true])
  await page.getByRole('button', { name: '再想想' }).click().catch(() => {})
  await sleep(300)

  /* ---- 8) 关于页 ---- */
  await openSettings('/settings?tab=about')
  const s8 = await page.evaluate(() => {
    const panel = document.querySelector('[role="tabpanel"]')
    const ol = panel.querySelector('ol')
    return {
      h: Math.round(panel.getBoundingClientRect().height),
      first: (ol?.children[0]?.querySelector('div')?.firstChild?.textContent || '').trim(),
      versions: ol ? ol.children.length : 0,
    }
  })
  info('关于页', s8)
  check('8) 关于页 ≤2400 且首条日志 = 当前版本', [s8.h <= 2400, s8.first === APP_VERSION], [true, true])

  /* ---- 9) 目标尺寸 ---- */
  const smallIn = async () => page.evaluate(() => {
    const panel = document.querySelector('[role="tabpanel"]')
    const sel = 'button, [role="switch"], summary, a, input:not([type="hidden"]), select, textarea'
    return [...panel.querySelectorAll(sel)]
      .filter((el) => {
        const b = el.getBoundingClientRect()
        return b.width > 0 && b.height > 0 && (b.width < 28 || b.height < 28)
      })
      .map((el) => ({ t: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 12), w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) }))
  })
  const small960 = []
  for (const t of ['account', 'appearance', 'sync', 'data', 'ai', 'about', 'advanced']) {
    await openSettings(`/settings?tab=${t}`)
    small960.push(...(await smallIn()))
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await sleep(600)
  const small1440 = []
  for (const t of ['appearance', 'data', 'ai', 'advanced']) {
    await openSettings(`/settings?tab=${t}`)
    small1440.push(...(await smallIn()))
  }
  info('小目标', { small960: small960.slice(0, 6), small1440: small1440.slice(0, 6) })
  check('9) 设置域 <28×28 目标为 0（960 / 1440）', [small960.length, small1440.length], [0, 0])

  /* ---- 10) 无异常 ---- */
  check('10) 全程无页面异常', errors, [])
} finally {
  await browser.close()
  server.kill()
}

const failed = R.filter((x) => !x).length
console.log(`\n${R.length - failed}/${R.length} PASS${failed ? `  —— ${failed} 条失败` : ''}`)
process.exit(failed ? 1 : 0)
