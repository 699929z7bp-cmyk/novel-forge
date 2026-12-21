/**
 * 设定页 · 第 11 批 #16 回归（从正文反推设定草案）。
 *
 *   1. 入口在名词表工具栏，点开是弹层
 *   2. 候选只出「正文里没登记」的：「破晓丹」在（5 次 / 首现第 1 章），已登记「青云宗」不在
 *   3. 类型按后缀推（破晓丹 → 物品），可以改
 *   4. 勾选后点「加入名词表」才写库；note 写「正文反推 · 待确认」
 *   5. 再打开一次，刚加进去的不再作为候选出现
 *   6. readOnly 不出这个入口（它要写库）
 *
 * 跑法：先 npm run build，再 node e2e/setting-b25.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4209)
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
const ok = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `: ${extra}` : ''}`)
  if (!cond) fail.push(name)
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
      const tx = db.transaction(['projects', 'chapters', 'terms'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: '#16 反推回归', genreGroup: '仙侠', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      const ch = (id, index, content) => ({
        id, gid: crypto.randomUUID(), projectId: 1, index, title: `第${index}章`, goal: '', conflict: '',
        hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content, status: 'draft',
        createdAt: now, updatedAt: now,
      })
      // 破晓丹：第 1 章 3 次 + 第 2 章 2 次 = 5 次；青云宗：3 次但已登记，不该出现
      tx.objectStore('chapters').put(ch(1, 1, '他吞下破晓丹。破晓丹在舌根化开。青云宗的人说，破晓丹不能多吃。'))
      tx.objectStore('chapters').put(ch(2, 2, '破晓丹没了。破晓丹还剩一粒。青云宗又来人了。青云宗没走。'))
      tx.objectStore('terms').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '青云宗', aliases: [], type: '组织',
        definition: '一个宗门。', note: '', revealVolume: null, createdAt: now, updatedAt: now,
      })
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

const rows = page.getByTestId('nf-set-row')
await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
await rows.first().waitFor({ timeout: 20000 })

/* 1. 入口 + 弹层 */
const open = page.getByTestId('nf-reverse-open')
await open.waitFor({ timeout: 15000 })
ok('名词表工具栏有「从正文反推」', (await open.innerText()).includes('反推'))
await open.click()
const dialog = page.getByRole('dialog', { name: '从正文反推设定' })
await dialog.waitFor({ timeout: 15000 })

/* 2. 候选：只出没登记的 */
await page.getByTestId('nf-reverse-row').first().waitFor({ timeout: 30000 })
const names = await page
  .getByTestId('nf-reverse-row')
  .evaluateAll((els) => els.map((e) => e.querySelector('div')?.textContent?.trim() ?? ''))
ok('候选里有「破晓丹」', names.includes('破晓丹'), names.join(' | '))
ok('已登记的「青云宗」不再出现', !names.includes('青云宗'), names.join(' | '))

const first = page.getByTestId('nf-reverse-row').filter({ hasText: '破晓丹' }).first()
const firstText = (await first.innerText()).replace(/\s+/g, ' ')
ok('次数 5、首现第 1 章', firstText.includes('5') && firstText.includes('第 1 章'), firstText)
ok('依据句带原文', firstText.includes('吞下破晓丹'), firstText)

/* 3. 类型按后缀推，可改 */
const typeSel = first.getByTestId('nf-reverse-type')
ok('类型推成「物品」', (await typeSel.inputValue()) === '物品', await typeSel.inputValue())
await typeSel.selectOption('概念')
ok('类型可以改', (await typeSel.inputValue()) === '概念')
await typeSel.selectOption('物品')

/* 4. 定义留空也能落库，note 标待确认 */
const apply = page.getByTestId('nf-reverse-apply')
ok('按钮写清条数', (await apply.innerText()).includes('加入名词表 1 条'), await apply.innerText())
await apply.click()
await dialog.waitFor({ state: 'detached', timeout: 15000 })

await page.reload({ waitUntil: 'domcontentloaded' })
await rows.first().waitFor({ timeout: 20000 })
const added = rows.filter({ hasText: '破晓丹' }).first()
await added.waitFor({ timeout: 20000 })
const addedText = (await added.innerText()).replace(/\s+/g, ' ')
ok('名词表里出现了「破晓丹」', addedText.includes('破晓丹'), addedText)
ok('类型跟着落库（物品）', addedText.includes('物品'), addedText)

const stored = await page.evaluate(
  () =>
    new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const req = r.result.transaction('terms').objectStore('terms').getAll()
        req.onsuccess = () => res(req.result.filter((t) => t.name === '破晓丹'))
      }
    }),
)
ok('落库 1 条，note 写「正文反推 · 待确认（首现第 1 章，共 5 次）」', stored.length === 1 && String(stored[0].note).includes('正文反推 · 待确认（首现第 1 章，共 5 次）'), JSON.stringify(stored[0]?.note))

/* 5. 再打开：刚加的不再是候选 */
await page.getByTestId('nf-reverse-open').click()
await dialog.waitFor({ timeout: 15000 })
await sleep(1200)
const again = await page
  .getByTestId('nf-reverse-row')
  .evaluateAll((els) => els.map((e) => e.querySelector('div')?.textContent?.trim() ?? ''))
ok('再打开时「破晓丹」不再是候选', !again.includes('破晓丹'), again.join(' | '))
const empty = page.getByTestId('nf-reverse-empty')
ok('没有候选时给空态说明', (await empty.count()) === 1)
await dialog.getByRole('button', { name: '取消' }).click()
await dialog.waitFor({ state: 'detached', timeout: 15000 })

ok('页面没有 JS 异常', errors.length === 0, errors.slice(0, 2).join(' | '))

await browser.close()
server.kill()
if (fail.length) {
  console.log(`\n${fail.length} 项失败：`)
  for (const f of fail) console.log(' - ' + f)
  process.exit(1)
}
console.log('\n全绿')
