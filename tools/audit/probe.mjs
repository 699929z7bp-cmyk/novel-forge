import { launch, BASE, shot } from './lib.mjs'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.resolve(import.meta.dirname, 'results')
fs.mkdirSync(OUT, { recursive: true })
const R = { errors: [] }
const { browser, ctx, page } = await launch()
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') R.errors.push('console: ' + m.text()) })
const net = []
page.on('request', (r) => { const u = r.url(); if (/openai|chat\/completions|anthropic|dashscope/.test(u)) net.push(u) })

const mainText = () => page.evaluate(() => document.querySelector('main')?.innerText || '')
const dump = () => fs.writeFileSync(path.join(OUT, 'probe.json'), JSON.stringify(R, null, 2))
const open = async (hash) => {
  await page.evaluate((h) => { location.hash = h }, '#' + hash)
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 30000 })
  await page.waitForTimeout(400)
}

await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))

// ---------- craft a project that must trip all four checks ----------
const seedRes = await page.evaluate(async () => {
  const now = Date.now()
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const PID = 900
  const rows = {
    projects: [{ id: PID, title: '校验样本', genreGroup: '玄幻', subGenres: ['东方玄幻'], tags: ['测试', '样本', '最小'], pitch: '测试用', channel: '男频', targetWords: 100000, chapterWords: 2000, dailyWords: 4000, stockWords: 0, startDate: '2026-01-01', verdict: 'doing', createdAt: now, updatedAt: now }],
    characters: [{ id: 9001, projectId: PID, name: '陈默', aliases: ['陈师兄', '老陈'], role: '主角', want: '查账', obstacle: '无人可信', relationCurve: '稳', firstChapter: 1, createdAt: now, updatedAt: now }],
    constraints: [{ id: 9002, projectId: PID, label: '血祭禁令', abilityKeyword: '石符', forbidKeyword: '血祭', note: '石符不能碰血祭', enabled: true, createdAt: now, updatedAt: now }],
    numericFacts: [{ id: 9003, projectId: PID, name: '灵石', value: 100, unit: '枚', note: '', createdAt: now, updatedAt: now }],
    volumes: [{ id: 9004, projectId: PID, index: 1, title: '第一卷', goal: '', conflict: '', climax: '', hook: '', fromChapter: 1, toChapter: 6, createdAt: now, updatedAt: now }],
  }
  const mk = (i, content, day) => ({ id: 9000 + i, projectId: PID, index: i, title: '第' + i + '章', goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [9001], wordTarget: 2000, content, status: 'draft', writtenAt: now, storyDay: day, createdAt: now, updatedAt: now })
  rows.chapters = [
    mk(1, '他把石符按在血祭的阵眼上，指节发白。', 1),
    mk(2, '陈默走进来。陈师兄坐下。老陈始终没说话。', 2),
    mk(3, '他们谈完这件事，天已经黑透了。', 10),
    mk(4, '第二天清早，他先去了山门。', 3),
    mk(5, '他数出三百枚灵石放在桌上，推了过去。', 11),
    mk(6, '风停了，院子里只剩水声。', 12),
  ]
  const names = Object.keys(rows)
  await new Promise((res) => { const tx = db.transaction(names, 'readwrite'); for (const n of names) for (const r of rows[n]) tx.objectStore(n).put(r); tx.oncomplete = res })
  db.close()
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: PID }, version: 0 }))
  return Object.fromEntries(names.map((n) => [n, rows[n].length]))
})
R.seed = seedRes
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('h1')

await open('/revision')
R.revisionText = await mainText()
await shot(page, 'probe-checks')
const types = ['设定', '称谓', '时间线', '数值']
R.typeCounts = Object.fromEntries(types.map((k) => {
  const m = R.revisionText.match(new RegExp(k + '\\s*\\n?\\s*(\\d+)'))
  return [k, m ? Number(m[1]) : null]
}))
R.issueCards = await page.evaluate(() => document.querySelectorAll('[class*="border-red"], [class*="border-amber"]').length)

dump()
// ---------- ignore flow ----------
const ignoreBtns = page.getByRole('button', { name: '忽略', exact: true })
R.ignoreButtons = await ignoreBtns.count()
if (R.ignoreButtons > 0) {
  await ignoreBtns.first().click()
  await page.waitForTimeout(600)
  R.afterIgnore = (await mainText()).match(/待处理\s*\n?\s*(\d+)/)?.[1] ?? null
  await page.reload({ waitUntil: 'domcontentloaded' })
  await open('/revision')
  R.afterIgnoreReload = (await mainText()).match(/待处理\s*\n?\s*(\d+)/)?.[1] ?? null
  R.dismissedCount = (await mainText()).match(/已忽略\s*\n?\s*(\d+)/)?.[1] ?? null
}

dump()
// ---------- false positives: 50 ordinary paragraphs ----------
const fp = await page.evaluate(async () => {
  const paras = []
  const base = [
    '他推开窗，院子里的雪已经积了半尺深。',
    '第三天的时候，信终于送到了。',
    '她把账本合上，抬头看了一眼窗外。',
    '这一次他没有再问为什么。',
    '炉子上的水开了，白汽一层层往上走。',
    '第七次走进这条巷子，他还是记错了门牌。',
    '两个人隔着桌子坐了整整一个下午。',
    '雨停之后，墙上的字迹已经看不清了。',
  ]
  for (let i = 0; i < 50; i++) paras.push(base[i % base.length])
  const text = paras.join('\n\n')
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const now = Date.now()
  const row = { id: 9100, projectId: 900, index: 7, title: '正常文本', goal: '', conflict: '', hookType: '反转', pleasureType: '打脸', characterIds: [], wordTarget: 2000, content: text, status: 'draft', writtenAt: now, storyDay: 13, createdAt: now, updatedAt: now }
  await new Promise((res) => { const tx = db.transaction('chapters', 'readwrite'); tx.objectStore('chapters').put(row); tx.oncomplete = res })
  // 其他章清空，只留这一段正常文本
  for (let i = 1; i <= 6; i++) {
    await new Promise((res) => { const tx = db.transaction('chapters', 'readwrite'); tx.objectStore('chapters').delete(9000 + i); tx.oncomplete = res })
  }
  db.close()
  return { paragraphs: 50, chars: text.replace(/\s+/g, '').length }
})
R.fpInput = fp
await page.reload({ waitUntil: 'domcontentloaded' })
await open('/revision')
R.fpText = await mainText()
R.fpPending = Number(R.fpText.match(/待处理\s*\n?\s*(\d+)/)?.[1] ?? -1)

dump()
// ---------- AI default off ----------
await open('/ai')
await page.waitForTimeout(1200)
R.aiText = (await mainText()).slice(0, 600)
R.aiRequests = net
R.aiButtons = await page.evaluate(() => [...document.querySelectorAll('main button')].map((b) => ({ t: b.innerText.trim().slice(0, 12), disabled: b.disabled })))
await shot(page, 'probe-ai')

// ---------- project library edge cases ----------
const toProjects = async () => {
  await page.evaluate(() => { location.hash = '#/projects' })
  await page.waitForTimeout(500)
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 30000 })
  await page.waitForTimeout(400)
}
const create = async (name) => {
  await page.locator('main button', { hasText: '新建项目' }).first().click()
  await page.waitForTimeout(400)
  const inp = page.locator('input[placeholder*="规则怪谈"]').first()
  if (name !== undefined) await inp.fill(name)
  await page.locator('main button', { hasText: '创建并进入选题' }).first().click()
  await page.waitForTimeout(1000)
}

await toProjects()
await create('')
await toProjects()
R.afterEmptyName = { hasUnnamed: (await mainText()).includes('未命名作品'), hash: await page.evaluate(() => location.hash) }

await create('重复书名')
await toProjects()
await create('重复书名')
await toProjects()
R.duplicateCards = await page.locator('main').getByText('重复书名', { exact: true }).count()

const longName = '超长书名'.repeat(30)
await create(longName)
await toProjects()
R.longName = { len: longName.length, accepted: (await mainText()).includes(longName.slice(0, 12)) }
await shot(page, 'probe-projects')

// ---------- delete cascade ----------
const countAll = () => page.evaluate(async () => {
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const names = [...db.objectStoreNames]
  const out = {}
  for (const n of names) {
    const st = db.transaction(n, 'readonly').objectStore(n)
    out[n] = await new Promise((res) => { const c = st.count(); c.onsuccess = () => res(c.result) })
  }
  const ch = db.transaction('chapters', 'readonly').objectStore('chapters')
  out.__sample900 = await new Promise((res) => { const c = ch.getAll(); c.onsuccess = () => res(c.result.filter((r) => r.projectId === 900).length) })
  db.close()
  return { tables: names.length, counts: out }
})
R.tableCountsBeforeDelete = await countAll()

// delete 校验样本 (project 900) through the UI
await toProjects()
const card = page.locator('main >> text=校验样本').first()
await card.scrollIntoViewIfNeeded().catch(() => {})
const delBtn = page.locator('main div', { hasText: '校验样本' }).locator('button', { hasText: '删除' }).first()
await delBtn.click()
await page.waitForTimeout(300)
await page.locator('main div', { hasText: '校验样本' }).locator('button', { hasText: '确认删除' }).first().click()
await page.waitForTimeout(1200)
R.tableCountsAfterDelete = await countAll()

dump()
console.log(JSON.stringify({ typeCounts: R.typeCounts, ignore: [R.afterIgnore, R.afterIgnoreReload, R.dismissedCount], fp: R.fpPending, ai: R.aiRequests, empty: R.afterEmptyName, dup: R.duplicateCards, long: R.longName, before: R.tableCountsBeforeDelete, after: R.tableCountsAfterDelete }, null, 2))
await browser.close()
