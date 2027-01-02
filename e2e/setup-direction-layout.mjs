/**
 * 选题 / 方向两页的版面与文案门禁（批次 A 起）。
 *
 * 批次 A 覆盖：
 * 1. 选题页空态不摆三个「—」和 0/7 圆环；
 * 2. 删掉的三段软件说明（三步引导、页头长说明、术语表）在任何宽度都不出现；
 * 3. 页头描述一句话（≤ 26 字）；
 * 4. 错字「直」不再出现（直是 / 直好 / 直先去）；
 * 5. 1440 下页面高度不再超过 2350px；960 / 1280 / 1440 无横向溢出。
 *
 * 跑法：先 npx vite build，再在 e2e 目录 node setup-direction-layout.mjs
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_SDL ?? 4348)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
})
process.on('exit', () => {
  if (!server.killed) server.kill()
})
let up = false
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(BASE)).ok) {
      up = true
      break
    }
  } catch {
    await sleep(250)
  }
}
if (!up) {
  console.error('preview 没起来')
  process.exit(1)
}
let chromium
try {
  ;({ chromium } = await import('playwright'))
} catch {
  console.error('缺 playwright')
  process.exit(1)
}
const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const R = []
const check = (n, a, e) => {
  const ok = JSON.stringify(a) === JSON.stringify(e)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}: ${JSON.stringify(a)}${ok ? '' : ` (应为 ${JSON.stringify(e)})`}`)
  R.push(ok)
}
const ok = (n, cond, got) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${n}: ${JSON.stringify(got)}`)
  R.push(!!cond)
}

/** 建一个项目（filled=true 填满选题，false 全空），返回已进入选题页的 page */
async function openSetup(filled) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.__errors = errors
  await page.goto(BASE)
  await page.evaluate(async (isFilled) => {
    localStorage.setItem('nf:sync-token', 'e2e')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    await new Promise((resolve) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const now = Date.now()
        const tx = db.transaction(['projects'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1,
          gid: crypto.randomUUID(),
          title: isFilled ? '选题清场满态' : '选题清场空态',
          genreGroup: isFilled ? '都市' : '',
          subGenres: isFilled ? ['都市异能'] : [],
          tags: isFilled ? ['规则怪谈', '无女主', '群像'] : [],
          pitch: isFilled ? '一个被规则怪谈卷进夜班的便利店店员，只能靠卖货换线索' : '',
          channel: isFilled ? '男频免费' : '',
          targetWords: isFilled ? 2000000 : 0,
          chapterWords: isFilled ? 3000 : 0,
          dailyWords: isFilled ? 6000 : 0,
          createdAt: now,
          updatedAt: now,
        })
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      }
      r.onerror = () => resolve(false)
    })
  }, filled)
  await sleep(500)
  await page.reload()
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/setup`)
  await page.waitForSelector('#sec-genre', { timeout: 20000 })
  await sleep(300)
  return page
}

/** 建一个方向已经填满且零问题的项目，返回停在方向页的 page（批次 D） */
async function openDirection() {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.__errors = errors
  await page.goto(BASE)
  await page.evaluate(async () => {
    localStorage.setItem('nf:sync-token', 'e2e')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    await new Promise((resolve) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const now = Date.now()
        const tx = db.transaction(['projects', 'direction'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1,
          gid: crypto.randomUUID(),
          title: '方向布局',
          genreGroup: '现实与时代类',
          subGenres: ['现代都市'],
          tags: ['规则怪谈', '无女主'],
          pitch: '一个被规则怪谈卷进夜班的便利店店员，只能靠卖货换线索',
          channel: '男频',
          targetWords: 2000000,
          chapterWords: 2000,
          dailyWords: 6000,
          createdAt: now,
          updatedAt: now,
        })
        tx.objectStore('direction').put({
          projectId: 1,
          pov: '第三人称限知',
          structure: '单线推进',
          tone: '冷幽默',
          style: '口语短句',
          mainPleasure: '规则破解',
          mainHook: '悬念钩',
          likeWhat: '《我在便利店收规则怪谈的租》',
          different: '爽点落在账本和库存上，不靠战斗力',
          oneLine: '一个只能靠卖货换线索的夜班店员，在规则怪谈里做账。',
          discipline: ['不写超过 300 字的设定说明文', '不让主角连续两章被动挨打', '不为了让读者爽而让反派降智'],
          note: '',
          updatedAt: now,
          version: 3,
          history: [],
        })
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      }
      r.onerror = () => resolve(false)
    })
  })
  await sleep(500)
  await page.reload()
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/direction`)
  await page.waitForSelector('#sec-pov', { timeout: 20000 })
  await sleep(500)
  return page
}

const REMOVED = ['这些词什么意思', '从这三步开始', '顺序点一遍', '直是', '直好', '直先去', '只作参考', '换设备也在']

try {
  /* ---------- 空态 ---------- */
  const page = await openSetup(false)
  const main = page.locator('#main')
  const emptyText = await main.innerText()
  for (const w of REMOVED) ok(`空态不含「${w}」`, !emptyText.includes(w), emptyText.includes(w))

  const hero = page.locator('[data-testid="setup-hero"]')
  ok('空态 Hero 在', (await hero.count()) === 1, await hero.count())
  const heroText = await hero.innerText()
  ok('空态 Hero 只留一句提示', heroText.replace(/\s+/g, '').length <= 30, heroText.replace(/\s+/g, ''))
  ok('空态 Hero 没有「—」占位', !heroText.includes('—'), heroText.includes('—'))
  ok('空态 Hero 没有圆环', (await hero.locator('svg').count()) === 0, await hero.locator('svg').count())

  const descLen = (await page.locator('header p').first().innerText()).replace(/\s+/g, '').length
  ok('页头描述 ≤ 26 字', descLen <= 26, descLen)

  // 960 的上限从 2500 提到 2650：P2-2 在题材区加了「目标平台」一档，窄栏三格落一列，
  // 空态实测 2620（此前 2472）。这不是放宽验收，是记下多出来的一档控件（+148px）。
  for (const [w, limit] of [[1440, 2300], [1280, 2400], [960, 2650]]) {
    await page.setViewportSize({ width: w, height: 1000 })
    await sleep(350)
    const m = await page.evaluate(() => {
      const el = document.getElementById('main')
      return {
        sh: el ? el.scrollHeight : 0,
        ox: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    console.log(`  空态 ${w}: scrollHeight=${m.sh} 横向溢出=${m.ox}`)
    ok(`空态 ${w} 横向不溢出`, m.ox <= 0, m.ox)
    if (w === 1440) ok('空态 1440 高度 ≤ 2300（批次 J 后收紧）', m.sh <= limit, m.sh)
    if (w === 960) ok('空态 960 高度 ≤ 2650（P2-2 加目标平台一档）', m.sh <= limit, m.sh)
  }

  /* ---------- 批次 J：选题页瘦身 ---------- */
  const pills = await page.locator('[data-testid="preset-pill"]').count()
  ok('选题页预设胶囊 6 个（原 9 个）', pills === 6, pills)
  const moreLen = page.locator('[data-testid="length-more"]')
  ok('「更多产能参数」存在', (await moreLen.count()) === 1, await moreLen.count())
  ok('「更多产能参数」默认收起', (await moreLen.getAttribute('open')) === null, await moreLen.getAttribute('open'))
  ok('单章字数默认可见（已提到主区）', await page.locator('#field-chapter').isVisible().catch(() => false), 'hidden')
  await moreLen.locator('summary').click()
  await sleep(400)
  ok('展开后存稿字数可见', await page.locator('#field-stock').isVisible().catch(() => false), 'hidden')
  await moreLen.locator('summary').click()
  await sleep(300)

  /* ---------- 批次 B：断点（两栏常驻，宽度单调） ---------- */
  const geom = []
  for (const w of [960, 1024, 1440]) {
    await page.setViewportSize({ width: w, height: 1000 })
    await sleep(350)
    const g = await page.evaluate(() => {
      const main = document.getElementById('main')
      const left = document.getElementById('sec-genre')?.closest('div.space-y-5')
      const card = [...main.querySelectorAll('span')].find((s) => s.textContent?.trim() === '选题体检')
      return {
        w: innerWidth,
        left: left ? Math.round(left.getBoundingClientRect().width) : 0,
        checkTop: card ? Math.round(card.getBoundingClientRect().top) : -1,
        ox: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    geom.push(g)
    console.log(`  ${w}: 左栏 ${g.left} / 体检 top ${g.checkTop} / 溢出 ${g.ox}`)
  }
  ok('960 体检卡与题材同屏（top < 900）', geom[0].checkTop >= 0 && geom[0].checkTop < 900, geom[0].checkTop)
  ok('1024 体检卡与题材同屏（top < 900）', geom[1].checkTop >= 0 && geom[1].checkTop < 900, geom[1].checkTop)
  ok('960 左栏 ≥ 390', geom[0].left >= 390, geom[0].left)
  ok('1024 左栏 ≥ 450', geom[1].left >= 450, geom[1].left)
  ok('1440 左栏 ≥ 860', geom[2].left >= 860, geom[2].left)
  ok('左栏宽随窗宽单调增长', geom[0].left < geom[1].left && geom[1].left < geom[2].left, geom.map((g) => g.left))
  ok('三档无横向溢出', geom.every((g) => g.ox <= 0), geom.map((g) => g.ox))

  /* ---------- 满态 ---------- */
  const page2 = await openSetup(true)
  const main2 = page2.locator('#main')
  const fullText = await main2.innerText()
  for (const w of REMOVED) ok(`满态不含「${w}」`, !fullText.includes(w), fullText.includes(w))
  ok('满态 Hero 有圆环', (await page2.locator('[data-testid="setup-hero"] svg').count()) > 0, await page2.locator('[data-testid="setup-hero"] svg').count())

  for (const w of [1440, 1280, 960]) {
    await page2.setViewportSize({ width: w, height: 1000 })
    await sleep(350)
    const m = await page2.evaluate(() => {
      const el = document.getElementById('main')
      return {
        sh: el ? el.scrollHeight : 0,
        ox: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    console.log(`  满态 ${w}: scrollHeight=${m.sh} 横向溢出=${m.ox}`)
    ok(`满态 ${w} 横向不溢出`, m.ox <= 0, m.ox)
    if (w === 1440) ok('满态 1440 高度 ≤ 2350（批次 C 后收紧）', m.sh <= 2350, m.sh)
  }

  /* ---------- 批次 F：大数字按「万」填 ---------- */
  const targetBox = page2.locator('input[aria-label="目标总字数（万）"]')
  ok('目标总字数按万显示（2000000 → 200）', (await targetBox.inputValue()) === '200', await targetBox.inputValue())
  await targetBox.fill('12.5')
  await sleep(500)
  ok('填 12.5 万后仍以万显示', (await targetBox.inputValue()) === '12.5', await targetBox.inputValue())
  await targetBox.fill('200')
  await sleep(400)

  /* ---------- 批次 C：四环分数改成四条证据 ---------- */
  const market = page2.locator('#sec-market')
  const mText = await market.innerText()
  for (const gone of ['四环总分', '准入线 80 分', '25 分 =', '/100', '还差 ']) {
    ok(`满态不含「${gone}」`, !mText.includes(gone), mText.includes(gone))
  }
  const ev = (await page2.locator('[data-testid="topic-total"]').innerText()).replace(/\s+/g, '')
  ok('证据计数是 N/4', /^\d\/4$/.test(ev), ev)
  for (const k of ['scans', 'benchmarks', 'selling', 'risks']) {
    ok(`四条证据里有 ${k}`, (await page2.locator(`[data-testid="ev-${k}"]`).count()) === 1, k)
  }
  ok('证据行文案不含「分」', !(await page2.locator('ul[aria-label="四条证据"]').innerText()).includes('分'), '')
  await page2.locator('[data-testid="ev-risks"]').click()
  await sleep(600)
  const inView = await page2.locator('#risk').evaluate((el) => {
    const r = el.getBoundingClientRect()
    return r.top < innerHeight && r.bottom > 0
  })
  ok('点证据行会滚到对应输入区', inView, inView)
  await page2.setViewportSize({ width: 1440, height: 1000 })
  await sleep(300)

  /* ---------- 批次 D：方向页单栏 + 常驻一致性 + 缺口并入 sticky ---------- */
  const page3 = await openDirection()
  const main3 = page3.locator('#main')
  const dText = await main3.innerText()
  ok('方向页没有「方向体检」卡', !dText.includes('方向体检'), dText.includes('方向体检'))
  ok('方向页 desc 只出现 1 次', (dText.split('定六维、写定位、立纪律').length - 1) === 1, dText.split('定六维、写定位、立纪律').length - 1)
  ok('旧版长 desc 已删', !dText.includes('这页做三件事'), dText.includes('这页做三件事'))
  ok('页头有锁定按钮', (await page3.locator('#main button', { hasText: '锁定方向' }).count()) >= 1, await page3.locator('#main button', { hasText: '锁定方向' }).count())
  ok('sticky 有缺口行', (await page3.locator('[data-testid="sticky-gaps"]').count()) === 1, await page3.locator('[data-testid="sticky-gaps"]').count())
  ok('sticky 缺口行显示十格齐', (await page3.locator('[data-testid="sticky-gaps"]').innerText()).includes('十格齐'), await page3.locator('[data-testid="sticky-gaps"]').innerText())
  ok('一致性检查零问题也可见', dText.includes('一致性检查'), dText.includes('一致性检查'))
  ok('一致性检查零问题写「已对账」', dText.includes('已对账'), dText.includes('已对账'))
  ok('方向页已无 order-* 布局类', (await main3.evaluate((el) => [...el.querySelectorAll('*')].filter((n) => /(^|\s)order-\d/.test(n.className || '')).length)) === 0, await main3.evaluate((el) => [...el.querySelectorAll('*')].filter((n) => /(^|\s)order-\d/.test(n.className || '')).length))
  ok('方向页已无 min-h-11', (await main3.evaluate((el) => el.querySelectorAll('.min-h-11').length)) === 0, await main3.evaluate((el) => el.querySelectorAll('.min-h-11').length))
  const domOrder = await page3.evaluate(() => {
    const pov = document.getElementById('sec-pov')
    const formula = document.getElementById('sec-formula')
    if (!pov || !formula) return { ok: false }
    const pos = pov.compareDocumentPosition(formula)
    return {
      ok: !!(pos & Node.DOCUMENT_POSITION_FOLLOWING),
      povTop: Math.round(pov.getBoundingClientRect().top),
      formulaTop: Math.round(formula.getBoundingClientRect().top),
    }
  })
  ok('六维 DOM 顺序 = 视觉顺序（视角在公式前）', domOrder.ok && domOrder.povTop < domOrder.formulaTop, domOrder)
  for (const w of [1440, 960]) {
    await page3.setViewportSize({ width: w, height: 1000 })
    await sleep(350)
    const g = await page3.evaluate(() => {
      const el = document.getElementById('main')
      return { sh: el ? el.scrollHeight : 0, ox: document.documentElement.scrollWidth - document.documentElement.clientWidth }
    })
    console.log(`  方向页 ${w}: scrollHeight=${g.sh} 横向溢出=${g.ox}`)
    ok(`方向页 ${w} 横向不溢出`, g.ox <= 0, g.ox)
    if (w === 1440) ok('方向页 1440 高度 ≤ 1700（批次 J 后收紧）', g.sh <= 1700, g.sh)
    if (w === 960) ok('方向页 960 高度 ≤ 1900（批次 J 后收紧）', g.sh <= 1900, g.sh)
  }
  /* ---------- 批次 J：方向页六维拆成折叠段 ---------- */
  const foldOpen = await page3.evaluate(() => ['fold-pov', 'fold-tone', 'fold-pleasure', 'fold-formula'].map((id) => {
    const d = document.querySelector(`[data-testid="${id}"]`)
    return d ? d.hasAttribute("open") : null
  }))
  ok('四段折叠全部默认收起', foldOpen.every((v) => v === false), JSON.stringify(foldOpen))
  ok('折叠摘要常显当前值', (await page3.locator('#sec-pov summary').innerText()).includes('第三人称限知'), await page3.locator('#sec-pov summary').innerText())
  ok('折叠摘要显示公式那句话', (await page3.locator('#sec-formula summary').innerText()).includes('规则怪谈里做账'), await page3.locator('#sec-formula summary').innerText())
  await page3.locator('#sec-pov summary').click()
  await sleep(400)
  ok('展开后能看到六维选项', (await page3.locator('#sec-pov [role="radio"]').count()) >= 4, await page3.locator('#sec-pov [role="radio"]').count())
  await page3.locator('#sec-pov [role="radio"]').first().click()
  await sleep(600)
  await page3.locator('#sec-pov summary').click()
  await sleep(300)
  ok('换视角后摘要跟着变', (await page3.locator('#sec-pov summary').innerText()).includes('第一人称'), await page3.locator('#sec-pov summary').innerText())

  /* ---------- 批次 E：五支柱整节删除，补充区默认收起 ---------- */
  for (const gone of ['五支柱', '17 个空位', '门槛 60%', '五支柱达标']) {
    ok(`方向页不含「${gone}」`, !dText.includes(gone), dText.includes(gone))
  }
  ok('方向页没有 pillar-* 测试点', (await page3.locator('[data-testid^="pillar-"]').count()) === 0, await page3.locator('[data-testid^="pillar-"]').count())
  await page3.setViewportSize({ width: 1440, height: 1000 })
  await sleep(300)
  const extra = page3.locator('[data-testid="sec-extra"]')
  ok('补充区存在', (await extra.count()) === 1, await extra.count())
  ok('补充区默认收起', (await extra.getAttribute('open')) === null, await extra.getAttribute('open'))
  ok('补充区字段默认不可见', !(await page3.locator('input[aria-label="补充 主题母题"]').isVisible().catch(() => false)), 'visible')
  await extra.locator('summary').click()
  await sleep(400)
  const extraFields = await page3.locator('[data-testid="sec-extra"] input, [data-testid="sec-extra"] textarea').count()
  ok('展开后有 7 个补充字段', extraFields === 7, extraFields)
  ok('补充区不影响十格进度', (await page3.locator('[data-testid="sticky-gaps"]').innerText()).includes('十格齐'), await page3.locator('[data-testid="sticky-gaps"]').innerText())
  ok('方向页无未捕获异常', page3.__errors.length === 0, page3.__errors.slice(0, 2))

  ok('空态无未捕获异常', page.__errors.length === 0, page.__errors.slice(0, 2))
  ok('满态无未捕获异常', page2.__errors.length === 0, page2.__errors.slice(0, 2))
} catch (e) {
  console.error('EXCEPTION', e)
  R.push(false)
} finally {
  await browser.close()
  server.kill()
}
const bad = R.filter((x) => !x).length
console.log(`\n${R.length - bad}/${R.length} 通过${bad ? `，${bad} 条失败` : ''}`)
process.exit(bad ? 1 : 0)
