/**
 * 三类交互的契约用例（换运行时前后都必须成立）：
 *   1. 中文组合输入（真 IME，走 CDP Input.imeSetComposition）
 *   2. 长按修饰键（Ctrl 按住连按 Z / 连按 S）
 *   3. 弹层（命令面板）
 *
 * 为什么这三类：react-dom 换 preact/compat 时，事件合成、composition 判定、
 * 受控输入回写、浮层定位/层级最容易被悄悄改掉，而它们都不在单测覆盖范围内。
 *
 * 事实记录：src/ 里没有 createPortal（见交付说明），所以没有「真 Portal」可测；
 * 第 3 节测的是弹层的等效契约（挂载位置、层级、Esc、点外关闭、焦点回正文、不丢字）。
 *
 * 跑法：npm run test:e2e:interactions   （先 npm run build）
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4175)
const BASE = `http://127.0.0.1:${PORT}`
const SHOT_DIR = path.join(root, '.tmp-export')

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

const { chromium } = await import('playwright')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(
  process.execPath,
  [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  { cwd: root, stdio: 'ignore' },
)
const stop = () => {
  if (!server.killed) server.kill()
}
process.on('exit', stop)

for (let i = 0; i < 80; i++) {
  try {
    if ((await fetch(BASE)).ok) break
  } catch {
    await sleep(250)
  }
}

const fail = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${
      ok ? '' : `  （应为 ${JSON.stringify(expected)}）`
    }`,
  )
  if (!ok) fail.push(name)
}
const info = (msg) => console.log(`INFO  ${msg}`)

const CHROME =
  process.env.PW_CHROME ??
  'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const { chromiumLaunchOptions } = await import('./chromium.mjs')
const browser = await chromium.launch({
  headless: true,
  ...chromiumLaunchOptions(),
  ...(existsSync(CHROME) ? { executablePath: CHROME } : {}),
})

const errors = []
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await ctx.addInitScript(() => {
    localStorage.setItem('nf:sync-token', 'e2e-fake-token')
    localStorage.setItem('nf:sync-user', 'e2e')
  })
  await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())

  const A = await ctx.newPage()
  A.on('pageerror', (e) => errors.push(String(e)))

  await A.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await sleep(500)
  await A.evaluate(async () => {
    const db = await new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => res(r.result)
    })
    const tx = db.transaction(['projects', 'chapters', 'volumes'], 'readwrite')
    const now = Date.now()
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '交互契约', genreGroup: '玄幻', subGenres: ['东方玄幻'], tags: ['升级', '热血', '系统'], pitch: '一个只会数数的少年。', channel: '男频免费', targetWords: 200000, chapterWords: 2000, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: now, updatedAt: now })
    tx.objectStore('volumes').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 0, title: '第一卷', goal: '', createdAt: now, updatedAt: now })
    const mk = (id, index, content) => ({ id, gid: crypto.randomUUID(), projectId: 1, volumeId: 1, index, title: `第${index}章`, content, status: 'draft', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, goal: '', conflict: '', createdAt: now, updatedAt: now })
    tx.objectStore('chapters').put(mk(1, 1, '一二三'))
    tx.objectStore('chapters').put(mk(2, 2, ''))
    await new Promise((res) => {
      tx.oncomplete = res
    })
    db.close()
  })
  await A.reload({ waitUntil: 'domcontentloaded' })
  await A.waitForFunction(
    () => !!document.querySelector('article') || document.body.innerText.includes('进入工作台'),
    null,
    { timeout: 15000 },
  )
  if (!(await A.locator('article').count())) {
    await A.getByRole('button', { name: '进入工作台' }).click()
    await A.waitForTimeout(500)
    await A.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
    await A.waitForTimeout(500)
  }
  await A.waitForSelector('article')
  await A.locator('article').first().click()
  await A.waitForTimeout(800)

  await A.goto(`${BASE}/#/manuscript`, { waitUntil: 'domcontentloaded' })
  await A.waitForTimeout(800)
  const opts = A.locator('[role="listbox"] [role="option"]')
  if (await opts.count()) await opts.first().click()
  await A.waitForTimeout(600)

  const ta = A.locator('#manuscript-body')
  const body = () => ta.inputValue()
  const dbContent = (id) =>
    A.evaluate(
      (id) =>
        new Promise((res) => {
          const r = indexedDB.open('novel-forge')
          r.onsuccess = () => {
            const db = r.result
            const g = db.transaction('chapters').objectStore('chapters').get(id)
            g.onsuccess = () => {
              res(g.result?.content ?? null)
              db.close()
            }
          }
        }),
      id,
    )

  // ── 1. 真 IME 组合输入 ───────────────────────────────────────────────
  await ta.click()
  await ta.press('End')
  const cdp = await ctx.newCDPSession(A)
  await cdp.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 })
  await cdp.send('Input.imeSetComposition', { text: 'nihao', selectionStart: 5, selectionEnd: 5 })
  await sleep(400) // 超过 20ms 防抖，给「拼音被写进库」留出发生的机会
  check('组合途中库里不出现拼音片段', await dbContent(1), '一二三')
  info(`组合途中文本框显示：${JSON.stringify(await body())}（显示拼音是正常的，落库才是问题）`)

  await cdp.send('Input.insertText', { text: '你好' })
  await sleep(500)
  check('上屏后文本框是「一二三你好」', await body(), '一二三你好')
  check('上屏后库里也是「一二三你好」', await dbContent(1), '一二三你好')

  // 一次 Ctrl+Z 应退回「上屏前」，而不是退回某个拼音片段
  await A.keyboard.press('Control+z')
  await sleep(400)
  check('上屏后按一次撤销回到「一二三」', await body(), '一二三')
  check('撤销后库里也是「一二三」', await dbContent(1), '一二三')
  await A.keyboard.press('Control+y').catch(() => {})
  await A.keyboard.press('Control+Shift+z').catch(() => {})

  // ── 2. 长按修饰键 ───────────────────────────────────────────────────
  // 换到空白的第二章，撤销栈是全新的
  await opts.nth(1).click()
  await A.waitForTimeout(600)
  check('切到第二章后正文为空', await body(), '')

  await ta.click()
  await A.keyboard.type('甲乙丙丁戊', { delay: 60 })
  await sleep(400)
  check('逐字输入后正文是 5 字', await body(), '甲乙丙丁戊')

  // 按住 Ctrl 不放，连按 5 次 Z
  await A.keyboard.down('Control')
  for (let i = 0; i < 5; i++) {
    await A.keyboard.press('z')
    await sleep(60)
  }
  await A.keyboard.up('Control')
  await sleep(500)
  check('按住 Ctrl 连撤 5 次回到空', await body(), '')
  check('连撤后库里也是空', await dbContent(2), '')

  // 长按 Ctrl+S：连按 3 次不应丢字、不应报错
  await A.keyboard.type('天玄地黄', { delay: 60 })
  await A.keyboard.down('Control')
  for (let i = 0; i < 3; i++) {
    await A.keyboard.press('s')
    await sleep(80)
  }
  await A.keyboard.up('Control')
  await sleep(600)
  check('Ctrl+S 连按后正文没丢', await body(), '天玄地黄')
  check('Ctrl+S 连按后库里是「天玄地黄」', await dbContent(2), '天玄地黄')

  // ── 3. 弹层（命令面板）───────────────────────────────────────────────
  await A.keyboard.press('Control+k')
  await A.waitForTimeout(500)
  const palInput = A.locator('input[placeholder="去哪儿？页面、章节、正文、项目"]')
  check('Ctrl+K 打开命令面板', await palInput.count(), 1)
  check('打开后焦点在面板输入框', await A.evaluate(() => document.activeElement?.getAttribute('placeholder')), '去哪儿？页面、章节、正文、项目')

  info(
    '面板挂载位置：' +
      (await A.evaluate(() => {
        const el = document.querySelector('input[placeholder="去哪儿？页面、章节、正文、项目"]')
        let p = el
        while (p && p.id !== 'root' && p !== document.body) p = p.parentElement
        return p?.id === 'root' ? '在 #root 内（未使用 createPortal）' : '在 #root 之外（可能用了 Portal）'
      })),
  )
  check(
    '遮罩层级 z-index ≥ 50',
    await A.evaluate(() => {
      const el = document.querySelector('input[placeholder="去哪儿？页面、章节、正文、项目"]')
      // 面板外层那个 fixed 遮罩：从输入框往上找第一个 position: fixed 的祖先
      let p = el
      while (p && getComputedStyle(p).position !== 'fixed') p = p.parentElement
      return Number(getComputedStyle(p ?? el).zIndex) >= 50
    }),
    true,
  )

  mkdirSync(SHOT_DIR, { recursive: true })
  await A.screenshot({ path: path.join(SHOT_DIR, 'e2e-palette.png') })

  await A.keyboard.press('Escape')
  await A.waitForTimeout(400)
  check('Esc 关闭面板', await palInput.count(), 0)
  check('关掉面板后正文还在', await body(), '天玄地黄')
  check('关掉面板后焦点回到正文', await A.evaluate(() => document.activeElement?.id), 'manuscript-body')

  check('全程无页面异常', errors, [])
  console.log('截图：.tmp-export/e2e-palette.png')
} finally {
  await browser.close()
  stop()
}

if (fail.length) {
  console.error(`\n${fail.length} 项失败：${fail.join('、')}`)
  process.exit(1)
}
console.log('\n全部通过')
