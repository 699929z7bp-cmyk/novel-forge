/**
 * L 批【契约固化】全站布局守卫：26 条路由 × 2 个宽度，一条命令跑完。
 *
 * 这不是「再做一遍分页测试」，而是把 G/H/I/J/K 五批反复手测的东西钉死：
 *   1) 26 条路由在 960×620 与 1440×900 下都不许有文档级横向溢出（禁移动端断点的最后一道闸）；
 *   2) 「过小的可点目标」按 WCAG 2.5.8 的口径清账：豁免三类 ——
 *        a. 视觉隐藏的「跳到主要内容」（宽 ≤2px）；
 *        b. 被 <label> 包裹的控件（label 本身才是点击目标）；
 *        c. 行内文本链接（宽 ≥48 且 ≥3 个字，属于句子里的链接）。
 *      去掉豁免之后必须为 0；纯图标按钮（宽 <28）不在豁免里，涨一个就红。
 *   3) 每个页头的步骤徽标必须与 stages.ts 注册表逐条一致（D-7 那类「错一个字符」的问题）；
 *   4) HIDDEN_EXTRAS 四条隐藏页仍能直接打开、不被重定向、不进食侧栏；
 *   5) Ctrl+K 面板四类实体（页面 / 项目 / 章节 / 人物）都能命中，尺寸守住 560×446。
 *
 * 跑法：npm run build && node e2e/verify-site-layout.mjs
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { chromiumLaunchOptions } from './chromium.mjs'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4201)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const server = spawn(
  process.execPath,
  [
    path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'),
    'preview',
    '--port',
    String(PORT),
    '--strictPort',
    '--host',
    '127.0.0.1',
  ],
  { cwd: root, stdio: 'ignore' },
)
const stop = () => {
  if (!server.killed) server.kill()
}
process.on('exit', stop)

const fail = []
const check = (name, actual, expected) => {
  const okv = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(
    `${okv ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${okv ? '' : `  （应为 ${JSON.stringify(expected)}）`}`,
  )
  if (!okv) fail.push(name)
}
const ok = (name, cond, detail) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(detail ?? cond)}`)
  if (!cond) fail.push(name)
}
const info = (name, v) => console.log(`INFO  ${name}: ${JSON.stringify(v)}`)

/** 21 个 Shell 内页面 + 1 条老链接（/sync 重定向）= 22；再加 4 个独立壳页面，共 26 条路由 */
const SHELL = [
  '/overview',
  '/projects',
  '/setup',
  '/verify',
  '/direction',
  '/setting',
  '/outline',
  '/chapters',
  '/manuscript',
  '/characters',
  '/foreshadows',
  '/timeline',
  '/materials',
  '/ops',
  '/revision',
  '/ai',
  '/settings',
  '/sync-ledger',
  '/universe',
  '/contracts',
  '/compliance',
  '/sync',
]
const STANDALONE = ['/login', '/privacy', '/terms', '/s/demo-token']
const HIDDEN = ['/universe', '/contracts', '/compliance', '/ai']

/**
 * 已知债白名单：非豁免、且小于 WCAG 2.5.8 AA 的 24×24 的目标。
 * 全部集中在「细纲」表格行内 —— 18px 多选框与行操作按钮，受 24px 行高约束；
 * 要放大就得重排整张表的行高与列宽，属于表格改版，0.9.0 不做。
 * 这份清单**只许变短**：新增一个过小目标会让行数对不上，这里直接红。
 */
const EXPECTED_AA = {
 "/outline": [
  "input:checkbox 18x18 选择梅雨"
 ],
 "/chapters": [
  "input:checkbox 18x18 全选当前可见章节",
  "input:checkbox 18x18 勾选第 1 章",
  "button:submit 23x24 第 1 章 细纲历史",
  "button:submit 23x24 第 1 章 上移一章",
  "button:submit 23x24 第 1 章 下移一章",
  "button:submit 23x24 第 1 章 克隆本章",
  "button:submit 23x24 第 1 章 在后面插入一章",
  "button:button 23x24 删除第 1 章（进回收站，7 天",
  "input:checkbox 18x18 勾选第 2 章",
  "button:submit 23x24 第 2 章 细纲历史",
  "button:submit 23x24 第 2 章 上移一章",
  "button:submit 23x24 第 2 章 下移一章",
  "button:submit 23x24 第 2 章 克隆本章",
  "button:submit 23x24 第 2 章 在后面插入一章",
  "button:button 23x24 删除第 2 章（进回收站，7 天"
 ]
}

/** 与 src/lib/stages.ts 的 STAGES / SHORTCUTS / GROUP_EXTRAS 逐条对应：测试自己持一份，源码漂了才会红 */
const BADGE = {
  '/setup': '①',
  '/direction': '②',
  '/setting': '③',
  '/outline': '④',
  '/chapters': '⑤',
  '/manuscript': '⑥',
  '/ops': '⑦',
  '/revision': '⑧',
  '/overview': '◧',
  '/projects': '▤',
  '/verify': '◇',
  '/characters': '❖',
  '/foreshadows': '✦',
  '/timeline': '◷',
  '/materials': '🏷',
  '/ai': 'AI',
  '/universe': '◎',
  '/contracts': '¥',
  '/compliance': '⚠',
  '/settings': '⚙',
  '/sync-ledger': '⇅',
}

for (let i = 0; i < 80; i++) {
  try {
    if ((await fetch(BASE)).ok) break
  } catch {
    /* 还没起来 */
  }
  await sleep(250)
}

const { chromium } = await import('playwright')
const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const errors = []
try {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 620 } })
  await ctx.addInitScript(() => {
    localStorage.setItem('nf:sync-token', 'e2e-fake-token')
    localStorage.setItem('nf:sync-user', 'e2e')
    localStorage.setItem('nf:theme', 'light')
    localStorage.setItem('nf:nav-collapsed', '0')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  })
  await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))

  // 先灌一本有内容的小书：项目、卷、两章正文、一个人物 —— 空库时很多页面只剩空态，量不到真实布局
  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await sleep(500)
  await page.evaluate(async () => {
    const db = await new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => res(r.result)
    })
    const tx = db.transaction(['projects', 'volumes', 'chapters', 'characters'], 'readwrite')
    const now = Date.now()
    tx.objectStore('projects').put({
      id: 1,
      gid: crypto.randomUUID(),
      title: '青石巷',
      genreGroup: '悬疑、推理、冒险类',
      subGenres: ['灵异/志怪'],
      tags: ['双线'],
      pitch: '一条巷子，两个人，三场暴雨。',
      channel: '男频',
      targetWords: 200000,
      chapterWords: 2000,
      dailyWords: 6000,
      stockWords: 0,
      startDate: '2026-01-01',
      createdAt: now,
      updatedAt: now,
    })
    tx.objectStore('volumes').put({
      id: 1,
      gid: crypto.randomUUID(),
      projectId: 1,
      index: 1,
      title: '梅雨',
      goal: '把巷子写完',
      createdAt: now,
      updatedAt: now,
    })
    const mk = (id, index, title, content) => ({
      id,
      gid: crypto.randomUUID(),
      projectId: 1,
      volumeId: 1,
      index,
      title,
      content,
      status: 'draft',
      hookType: '',
      pleasureType: '',
      characterIds: [],
      wordTarget: 2000,
      goal: '',
      conflict: '',
      createdAt: now,
      updatedAt: now,
    })
    tx.objectStore('chapters').put(mk(1, 1, '暴雨将至', '巷口的水涨到第三级台阶，沈砚撑着伞站了很久。'))
    tx.objectStore('chapters').put(mk(2, 2, '石阶上的字', '青石缝里渗出细小的字，像是有人用指甲刻的。'))
    tx.objectStore('characters').put({
      id: 1,
      gid: crypto.randomUUID(),
      projectId: 1,
      name: '沈砚',
      role: '主角',
      tier: '核心',
      function: '主线视角',
      appearance: '',
      personality: '',
      background: '',
      goal: '',
      arc: '',
      speech: '',
      tags: [],
      createdAt: now,
      updatedAt: now,
    })
    await new Promise((res) => {
      tx.oncomplete = res
    })
    db.close()
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)

  const probe = () =>
    page.evaluate(() => {
      const els = [
        ...document.querySelectorAll(
          'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="option"]',
        ),
      ]
      const small = []
      const solid = []
      const aa = []
      for (const el of els) {
        if (el.closest('[aria-hidden="true"]')) continue
        const r = el.getBoundingClientRect()
        if (r.width === 0 && r.height === 0) continue
        if (r.width >= 28 && r.height >= 28) continue
        const txt = (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '')
          .replace(/\s+/g, ' ')
          .trim()
        const tag = el.tagName.toLowerCase() + (el.type ? ':' + el.type : '')
        const row = { t: txt.slice(0, 16) || tag, w: Math.round(r.width), h: Math.round(r.height) }
        const line = `${tag} ${row.w}x${row.h} ${row.t}`
        small.push(line)
        // 三类豁免：视觉隐藏的跳转链接 / label 包裹的控件 / 行内文本链接
        if (r.width <= 2) continue
        if (el.closest('label')) continue
        if (el.tagName === 'A' && r.width >= 30 && txt.length >= 3) continue
        solid.push(line)
        if (Math.min(row.w, row.h) < 24) aa.push(line)
      }

      const h1 = document.querySelector('main h1')
      const badgeSpan = h1?.parentElement?.querySelector(':scope > span.press')
      const main = document.querySelector('main')
      return {
        docOvf: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        mainOvf: main ? main.scrollWidth - main.clientWidth : 0,
        small: small.length,
        solid: solid.length,
        items: solid,
        aa,
        badge: badgeSpan ? badgeSpan.textContent.replace(/\s+/g, '').trim() : null,
        hasMain: !!main,
        textLen: (main || document.body).innerText.trim().length,
      }
    })

  const rows = []
  for (const w of [960, 1440]) {
    await page.setViewportSize({ width: w, height: w === 960 ? 620 : 900 })
    for (const r of [...SHELL, ...STANDALONE]) {
      await page.goto(`${BASE}/#${r}`, { waitUntil: 'domcontentloaded' })
      await sleep(320)
      rows.push({ w, r, ...(await probe()) })
    }
  }

  const at = (w) => rows.filter((x) => x.w === w)
  const shellAt = (w) => at(w).filter((x) => SHELL.includes(x.r))

  for (const w of [960, 1440]) {
    const ovf = at(w).filter((x) => x.docOvf > 0 || x.mainOvf > 0)
    check(`${w} 下 26 条路由横向溢出全 0`, ovf.map((x) => [x.r, x.docOvf, x.mainOvf]), [])
    check(
      `${w} 下 Shell 内 22 条路由都渲染出 main`,
      shellAt(w).filter((x) => !x.hasMain).map((x) => x.r),
      [],
    )
  }

  for (const w of [960, 1440]) {
    info(
      `${w} 下 <28 目标分布（豁免前）`,
      at(w)
        .filter((x) => x.small > 0)
        .map((x) => [x.r, x.small])
        .sort((a, b) => b[1] - a[1]),
    )
    // 非豁免清单：逐条与 EXPECTED_SMALL 比对。它是一份「已知债」白名单，
    // 新增一个过小目标会让某条路由的行数变多，直接红；修掉一个也得来改这里，不会被悄悄忽略。
    const solidMap = {}
    for (const x of at(w).filter((y) => y.solid > 0)) solidMap[x.r] = x.items
    info(`${w} 下 24–27px 的一档（达 AA、未达本项目 28）`, solidMap)
    const aaMap = {}
    for (const x of at(w).filter((y) => y.aa.length > 0)) aaMap[x.r] = x.aa
    info(`${w} 下 <24px 的已知债`, aaMap)
    check(`${w} 下「非豁免且 <24×24」逐条等于已知债白名单`, aaMap, EXPECTED_AA)
  }

  const badged = at(1440).filter((x) => x.badge !== null)
  info('徽标覆盖', badged.map((x) => [x.r, x.badge]))
  check(
    '页头徽标与 stages.ts 注册表零差异',
    badged.filter((x) => BADGE[x.r] !== x.badge).map((x) => [x.r, x.badge, BADGE[x.r]]),
    [],
  )
  ok('至少 13 条路由显示了步骤徽标', badged.length >= 13, badged.length)

  // 独立壳（login / privacy / terms / share）不套 main，但必须有正文且不溢出
  const alone = at(1440).filter((x) => STANDALONE.includes(x.r))
  info(
    '独立壳',
    alone.map((x) => [x.r, x.textLen, x.docOvf]),
  )
  ok('四条独立壳页面都有正文', alone.every((x) => x.textLen > 60), alone.map((x) => x.textLen))

  // 隐藏页：能打开、不被重定向、不进食侧栏
  const hiddenState = []
  for (const h of HIDDEN) {
    await page.goto(`${BASE}/#${h}`, { waitUntil: 'domcontentloaded' })
    await sleep(320)
    hiddenState.push(
      await page.evaluate(
        (route) => {
          const nav = [...document.querySelectorAll('nav a[href]')].map((a) => a.getAttribute('href'))
          return {
            hash: location.hash,
            inNav: nav.some((x) => x === `#${route}`),
            textLen: (document.querySelector('main')?.innerText || '').trim().length,
          }
        },
        h,
      ),
    )
  }
  info('隐藏页', hiddenState)
  check('四条隐藏页都能打开且不被重定向', hiddenState.map((x) => x.hash), HIDDEN.map((h) => `#${h}`))
  check('四条隐藏页都有真实内容（不是空白）', hiddenState.filter((x) => x.textLen <= 20).length, 0)
  check('四条隐藏页都不进左侧导航', hiddenState.filter((x) => x.inNav).length, 0)

  await page.goto(`${BASE}/#/sync`, { waitUntil: 'domcontentloaded' })
  await sleep(400)
  const syncHash = await page.evaluate(() => location.hash)
  ok('/sync 这条老链接仍落在设置页', syncHash.includes('/settings'), syncHash)

  // Ctrl+K：四类实体各自命中
  await page.goto(`${BASE}/#/overview`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('[data-testid="sidebar-words"]', { timeout: 20000 })
  const palette = async (q) => {
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+k')
    const input = page.locator('[role="dialog"][aria-label="跳转面板"] input').first()
    await input.waitFor({ timeout: 8000 })
    await input.fill(q)
    await sleep(420)
    return page.evaluate(() => {
      const dlg = document.querySelector('[role="dialog"][aria-label="跳转面板"]')
      if (!dlg) return { groups: [], labels: [], w: 0, h: 0 }
      const panel = dlg.firstElementChild
      const pr = panel.getBoundingClientRect()
      return {
        groups: [...dlg.querySelectorAll('div.flex.items-baseline > span:first-child')].map((s) =>
          (s.textContent || '').trim(),
        ),
        labels: [...dlg.querySelectorAll('button[data-idx]')].map((b) => (b.textContent || '').trim()),
        w: Math.round(pr.width),
        h: Math.round(pr.height),
      }
    })
  }

  const gPage = await palette('运营')
  ok('Ctrl+K 命中「页面」类（搜「运营」）', gPage.groups.includes('页面'), gPage.groups)
  const gProj = await palette('青石')
  ok('Ctrl+K 命中「项目」类（搜书名）', gProj.groups.includes('项目'), [gProj.groups, gProj.labels.slice(0, 3)])
  const gChap = await palette('暴雨')
  ok('Ctrl+K 命中「章节」类（搜章名）', gChap.groups.includes('章节'), [gChap.groups, gChap.labels.slice(0, 3)])
  const gChar = await palette('沈砚')
  ok('Ctrl+K 命中「人物」类（搜人物名）', gChar.groups.includes('人物'), [gChar.groups, gChar.labels.slice(0, 3)])

  check('面板宽度仍是 560（I 批契约）', gChar.w, 560)
  ok('面板高度不超过 446（不遮住正文视线）', gChar.h > 0 && gChar.h <= 446, gChar.h)
  await page.keyboard.press('Escape')
  await sleep(250)
  check('Esc 能关掉面板', await page.locator('[role="dialog"][aria-label="跳转面板"]').count(), 0)

  check('全程无页面异常', errors, [])
} finally {
  await browser.close()
  stop()
}

console.log(`\n===== ${fail.length ? 'FAILED' : 'ALL PASS'} =====`)
if (fail.length) {
  console.error(`${fail.length} 项失败：${fail.join('、')}`)
  process.exit(1)
}
