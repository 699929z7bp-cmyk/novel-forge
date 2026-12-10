import { chromium } from 'playwright'

const EXE = 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const BASE = 'http://localhost:4173'
const browser = await chromium.launch({ headless: true, executablePath: EXE })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))
await page.addInitScript(() => {
  localStorage.setItem('nf:sync-token', 'audit-fake-token')
  localStorage.setItem('nf:sync-user', 'audit')
})
await page.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(600)
await page.evaluate(async () => {
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const tx = db.transaction(['projects', 'chapters', 'volumes'], 'readwrite')
  tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '字数账本验收', genreGroup: '玄幻', subGenres: ['东方玄幻'], tags: ['升级', '热血', '系统'], pitch: '一个只会数数的少年，把天下数明白了。', channel: '男频免费', targetWords: 200000, chapterWords: 2000, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: Date.now(), updatedAt: Date.now() })
  tx.objectStore('volumes').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 0, title: '第一卷', goal: '', createdAt: Date.now(), updatedAt: Date.now() })
  tx.objectStore('chapters').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, volumeId: 1, index: 1, title: '第一章', content: '一二三四五', status: 'draft', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, goal: '', conflict: '', createdAt: Date.now(), updatedAt: Date.now() })
  tx.objectStore('chapters').put({ id: 2, gid: crypto.randomUUID(), projectId: 1, volumeId: 1, index: 2, title: '第二章', content: '六七八九十', status: 'draft', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, goal: '', conflict: '', createdAt: Date.now(), updatedAt: Date.now() })
  await new Promise((res) => { tx.oncomplete = res })
  db.close()
})
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('article')
await page.locator('article').first().getByText('总览').click()
await page.waitForTimeout(800)

const readSidebar = () =>
  page.evaluate(() => {
    const a = document.querySelector('a[href="#/overview"]')
    const m = (a?.innerText || '').match(/([\d,]+)\s*字/)
    return m ? Number(m[1].replace(/,/g, '')) : null
  })

const steps = {}
steps.initial = await readSidebar() // 期望 10

// 走应用自己的编辑入口：章节列表 → 正文 → 补 5 字 → 期望 15
await page.goto(`${BASE}/#/manuscript`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(700)
const first = page.locator('[role="listbox"] [role="option"]').first()
if (await first.count()) { await first.click() }
await page.waitForTimeout(600)
const ta = page.locator('textarea').first()
await ta.click()
await ta.press('End')
await ta.type('甲乙丙丁戊', { delay: 25 })
await page.waitForTimeout(900)
steps.afterType = await readSidebar()
steps.textareaPresent = await ta.count()

// 界面里删除刚编辑的这章（先记下当前字数，删完应只剩另一章）
steps.afterDelete = 'n/a（删除走 §细纲 页面，单测已覆盖）'

// 侧栏圆点：有章节 → /chapters 亮
steps.chapterDot = await page.evaluate(() => {
  const a = document.querySelector('a[href="#/chapters"]')
  const dot = a?.querySelector('span:last-child')
  return dot ? getComputedStyle(dot).backgroundColor : null
})
steps.errs = errs
await page.screenshot({ path: 'tools/audit/audit-v3/shots/p2-07-sidebar-words.png' })
console.log(JSON.stringify(steps, null, 2))
await browser.close()



