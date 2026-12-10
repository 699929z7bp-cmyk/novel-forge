import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const EXE = 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const BASE = 'http://localhost:4173'
const SHOTS = 'tools/audit/audit-v3/shots/pages'
mkdirSync(SHOTS, { recursive: true })

const ROUTES = ['overview', 'projects', 'setup', 'verify', 'direction', 'setting', 'outline', 'chapters', 'characters', 'foreshadows', 'manuscript', 'ops', 'revision', 'ai', 'settings']

const browser = await chromium.launch({ headless: true, executablePath: EXE })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)))

await page.addInitScript(() => {
  localStorage.setItem('nf:sync-token', 'audit-fake')
  localStorage.setItem('nf:sync-user', 'audit')
})
await page.route('**/*tcloudbasegateway.com/**', (r) => r.abort())

await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(800)

await page.evaluate(async () => {
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const stores = ['projects', 'chapters', 'volumes', 'characters', 'relations', 'foreshadows', 'terms', 'worldDims', 'goldenFingers', 'constraints', 'numericFacts', 'readers', 'retention', 'opsDaily', 'timeline']
  const tx = db.transaction(stores, 'readwrite')
  const N = 2000
  tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '审查-2000章', genreGroup: '玄幻', subGenres: ['东方玄幻'], tags: ['升级流', '热血'], pitch: '少年逆袭', channel: '男频', targetWords: 4000000, chapterWords: 2000, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: Date.now(), updatedAt: Date.now() })
  for (let v = 1; v <= 5; v++) {
    tx.objectStore('volumes').put({ id: v, gid: crypto.randomUUID(), projectId: 1, index: v, title: `第${v}卷`, goal: '目标', conflict: '冲突', climax: '高潮', hook: '钩子' })
  }
  for (let i = 1; i <= N; i++) {
    const v = Math.ceil(i / 400)
    tx.objectStore('chapters').put({
      id: i, gid: crypto.randomUUID(), projectId: 1, volumeId: v, index: i, title: `第${i}章 试炼`,
      goal: '推进', conflict: '冲突', hookType: '悬念', pleasureType: '打脸', characterIds: [1, 2], wordTarget: 2000,
      content: '雷云压下来，石阶上全是水。' + '少年转身，看向远处的山门。'.repeat(60), status: i <= 100 ? 'done' : 'draft',
      createdAt: Date.now(), updatedAt: Date.now() - (N - i) * 1000,
    })
  }
  for (let i = 1; i <= 30; i++) tx.objectStore('characters').put({ id: i, gid: crypto.randomUUID(), projectId: 1, name: `角色${i}`, role: i === 1 ? '主角' : '配角', gender: '男', identity: '弟子', firstChapter: i * 10, goal: '变强', createdAt: Date.now(), updatedAt: Date.now() })
  for (let i = 1; i <= 60; i++) tx.objectStore('relations').put({ id: i, gid: crypto.randomUUID(), projectId: 1, fromId: (i % 30) + 1, toId: ((i + 3) % 30) + 1, kind: '同门', strength: 3, note: '', createdAt: Date.now(), updatedAt: Date.now() })
  for (let i = 1; i <= 50; i++) tx.objectStore('foreshadows').put({ id: i, gid: crypto.randomUUID(), projectId: 1, title: `伏笔${i}`, plantChapter: i * 20, resolveChapter: i * 30, state: 'open', note: '', createdAt: Date.now(), updatedAt: Date.now() })
  for (let i = 1; i <= 80; i++) tx.objectStore('terms').put({ id: i, gid: crypto.randomUUID(), projectId: 1, name: `名词${i}`, kind: '功法', firstChapter: i * 5, note: '', createdAt: Date.now(), updatedAt: Date.now() })
  const d0 = new Date('2026-01-01').getTime()
  for (let i = 0; i < 180; i++) tx.objectStore('opsDaily').put({ id: 100 + i, gid: crypto.randomUUID(), projectId: 1, date: new Date(d0 + i * 86400000).toISOString().slice(0, 10), words: 6000, readRate: 3.2, bookmarks: 12 })
  for (let i = 0; i < 2000; i++) tx.objectStore('retention').put({ id: 10000 + i, gid: crypto.randomUUID(), projectId: 1, chapter: (i % 2000) + 1, pct: 50 + (i % 40), readers: 100 })
  await new Promise((res) => { tx.oncomplete = res })
  db.close()
})

await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('article', { timeout: 20000 })
await page.locator('article').first().getByText('总览').click()
await page.waitForTimeout(1200)

const results = []
for (const r of ROUTES) {
  errors.length = 0
  const t0 = Date.now()
  await page.goto(`${BASE}/#/${r}`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(700)
  const info = await page.evaluate(() => {
    const t = document.body.innerText
    return {
      textLen: t.length,
      head: t.slice(0, 90).replace(/\n/g, ' | '),
      controls: document.querySelectorAll('input,textarea,select,button').length,
    }
  })
  await page.screenshot({ path: `${SHOTS}/${r}.png` })
  results.push({ route: r, openMs: Date.now() - t0, ...info, errors: errors.slice(0, 3), emptyHint: /还没有|空空如也|暂无/.test(info.head) })
}
console.log('@@JSON@@')
console.log(JSON.stringify(results, null, 2))
await browser.close()
