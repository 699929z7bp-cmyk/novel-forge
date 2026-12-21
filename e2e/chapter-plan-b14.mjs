/**
 * 设定页 · 第 5 批 U-2 回归：细纲弹层里的「本章设定清单」。
 *
 * 四件事：
 *   1. 弹层里列出这一章正文真的提到了的设定，带次数，分表
 *   2. 点条目能跳到设定页那一条（tab + id）
 *   3. 金手指标了「本章第一次用」、正文没提 → 弹层里点出来
 *   4. 本章还没正文 → 只说「还没有正文」，不报缺口（不能拿空章吓人）
 *
 * 跑法：先 npm run build，再 node e2e/chapter-plan-b14.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4198)
const BASE = `http://127.0.0.1:${PORT}`

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

const { chromium } = await import('playwright')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const server = spawn(
  process.execPath,
  [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  { cwd: root, stdio: 'ignore' },
)
for (let i = 0; i < 80; i++) {
  try {
    if ((await fetch(BASE)).ok) break
  } catch {
    await sleep(250)
  }
}
process.on('exit', () => !server.killed && server.kill())

const fail = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : `  （应为 ${JSON.stringify(expected)}）`}`)
  if (!ok) fail.push(name)
}
const has = (name, text, re) => {
  const ok = re.test(text)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${ok ? '命中' : `没命中 ${re}`}`)
  if (!ok) fail.push(name)
}

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })

const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } })
await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.evaluate(async () => {
  localStorage.setItem('nf:theme', 'light')
  localStorage.setItem('nf:sync-token', 's-fake-token')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  await new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const db = r.result
      const now = Date.now()
      const stores = ['projects', 'chapters', 'terms', 'goldenFingers', 'powerSystems', 'volumes', 'settingRefs']
      const tx = db.transaction(stores, 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: 'U-2 回归', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      const ch = (id, index, content) => ({
        id, gid: crypto.randomUUID(), projectId: 1, index, title: `第${index}章`, goal: '', conflict: '',
        hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content, status: 'draft',
        createdAt: now, updatedAt: now,
      })
      // 第 1 章：真的提到了青云宗（2 次）和破钟；第 2 章：什么都没提
      tx.objectStore('chapters').put(ch(1, 1, '青云宗的人来了，青云宗说不行。破钟响了一声。'))
      tx.objectStore('chapters').put(ch(2, 2, '这一章只写了走路。'))
      tx.objectStore('terms').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '青云宗', aliases: [], kind: '组织',
        note: '', revealVolume: 1, createdAt: now, updatedAt: now,
      })
      tx.objectStore('goldenFingers').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '破钟', ability: '', boundary: '', cost: '',
        growthPath: '', failCondition: '', counter: '', revealVolume: 1, awakeningChapter: 2,
        createdAt: now, updatedAt: now,
      })
      tx.objectStore('powerSystems').put({
        id: 1, projectId: 1, tiers: [{ uid: 't1', name: '筑基', mark: '', condition: '', revealVolume: 1 }],
        relations: '', updatedAt: now,
      })
      tx.objectStore('volumes').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第一卷', fromChapter: 1, toChapter: 10,
        order: 1, note: '', createdAt: now, updatedAt: now,
      })
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

const openBrief = async (index) => {
  await page.goto(`${BASE}/#/chapters`, { waitUntil: 'domcontentloaded' })
  // 整页重载：上一段的弹层/焦点不留到这一段（同文档 hash 跳转不会清掉浮层状态）
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: `第 ${index} 章 展开写目标` }).first().waitFor({ timeout: 15000 })
  await page.getByRole('button', { name: `第 ${index} 章 展开写目标` }).first().click()
  const brief = page.locator('[data-testid="nf-chapter-brief"]')
  await brief.waitFor({ timeout: 10000 })
  // 等索引算完（会先渲染「正在对索引…」）
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="nf-chapter-brief"]')
    return !!el && !el.textContent?.includes('正在对索引')
  }, { timeout: 30000 })
  return brief
}

/* ---------------- 1. 第 1 章：真的提到了 ---------------- */
{
  const brief = await openBrief(1)
  const text = await brief.innerText()
  has('列出提到了的势力/名词（青云宗 ×2）', text, /青云宗/)
  has('带上引用次数', text, /×2/)
  has('汇总说清了「几条 · 几处」', text, /提到 \d+ 条设定 · 共 \d+ 处/)
  has('本章提到过破钟', text, /破钟/)

  const items = page.locator('[data-testid="nf-chapter-brief-item"]')
  check('条目可点', (await items.count()) >= 2, true)
  check('第 1 条挂的是设定页链接（带 id）', /\/setting\?tab=.*&id=\d+/.test(await items.first().getAttribute('href') ?? ''), true)

  // 点一下：跳到设定页对应那一条
  await items.filter({ hasText: '青云宗' }).first().click()
  await page.waitForURL(/\/setting\?/, { timeout: 10000 })
  const url = decodeURIComponent(page.url())
  has('跳到设定页·名词表·那一条', url, /tab=名词表&id=1/)
  check('U-2：无页面异常', errors, [])
}

/* ---------------- 2. 第 2 章：该用破钟却没提 ---------------- */
{
  const brief = await openBrief(2)
  const text = await brief.innerText()
  has('缺口里点名金手指', text, /破钟/)
  has('缺口说清是「标了本章第一次用」', text, /第一次用/)
  has('缺口说清正文没提到', text, /没提到/)
  check('本章确实什么都没提', /正文里没提到任何已登记的设定/.test(text), true)
  check('U-2：无页面异常', errors, [])
}

await browser.close()
server.kill()

console.log(fail.length ? `\n${fail.length} 条未通过：${fail.join(' / ')}` : '\n全部通过')
process.exit(fail.length ? 1 : 0)
