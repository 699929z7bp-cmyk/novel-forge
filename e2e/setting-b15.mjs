/**
 * 设定页 · 第 5 批 U-4 回归：自检「一键修复」（批次 B 收成两类）。
 *
 * 五件事：
 *   1. 自检有可修条目时，「一键修复」按钮在
 *   2. 面板只列四类（没名字 / 标了不存在的卷 / 没标释放卷 / 数值没单位），并写明各自会改什么
 *   3. 没填单位时不许点「修复」
 *   4. 修完：名字补上、卷号夹到 3、没标释放卷的填成选的卷、数值补上单位
 *   5. 撤销：全部退回原样
 *
 * 跑法：先 npm run build，再 node e2e/setting-b15.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4199)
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
const ok = (name, cond) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`)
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
  localStorage.setItem('nf:setting-audit-open', '1')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  await new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const db = r.result
      const now = Date.now()
      const stores = ['projects', 'chapters', 'terms', 'volumes', 'numericFacts']
      const tx = db.transaction(stores, 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: 'U-4 回归', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      // 只有 1 章，但有 3 卷（卷区间合法）→「标了第 9 卷」才该被判成不存在的卷
      tx.objectStore('chapters').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第1章', goal: '', conflict: '',
        hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: '正文。', status: 'draft',
        createdAt: now, updatedAt: now,
      })
      for (let i = 1; i <= 3; i++) {
        tx.objectStore('volumes').put({
          id: i, gid: crypto.randomUUID(), projectId: 1, index: i, title: `第${i}卷`, fromChapter: (i - 1) * 10 + 1,
          toChapter: i * 10, order: i, note: '', createdAt: now, updatedAt: now,
        })
      }
      // 没名字 + 没标释放卷
      tx.objectStore('terms').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '', aliases: [], kind: '组织', definition: '',
        note: '', revealVolume: null, createdAt: now, updatedAt: now,
      })
      // 标了第 9 卷（全书只有 3 卷）
      tx.objectStore('terms').put({
        id: 2, gid: crypto.randomUUID(), projectId: 1, name: '太早', aliases: [], kind: '组织', definition: '有定义',
        note: '', revealVolume: 9, createdAt: now, updatedAt: now,
      })
      // 数值没单位
      tx.objectStore('numericFacts').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '路程', value: 120, unit: '', note: '',
        createdAt: now, updatedAt: now,
      })
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

const readDb = () =>
  page.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => {
          const db = r.result
          const tx = db.transaction(['terms', 'numericFacts'], 'readonly')
          const out = {}
          tx.objectStore('terms').get(1).onsuccess = (e) => {
            out.t1 = { name: e.target.result?.name, vol: e.target.result?.revealVolume }
          }
          tx.objectStore('terms').get(2).onsuccess = (e) => {
            out.t2 = { name: e.target.result?.name, vol: e.target.result?.revealVolume }
          }
          tx.objectStore('numericFacts').get(1).onsuccess = (e) => {
            out.n1 = { unit: e.target.result?.unit }
          }
          tx.oncomplete = () => res(out)
        }
      }),
  )

await page.goto(`${BASE}/#/setting`, { waitUntil: 'domcontentloaded' })
await page.getByTestId('nf-fix-open').waitFor({ timeout: 20000 })
await sleep(800)

/* 1. 面板结构：批次 B 起只剩两类（夹卷号 + 补释放卷） */
await page.getByTestId('nf-fix-open').click()
await page.getByTestId('nf-fix-panel').waitFor({ timeout: 10000 })
for (const k of ['range', 'volume']) {
  ok(`面板里有「${k}」这一类`, (await page.getByTestId(`nf-fix-kind-${k}`).count()) === 1)
}
ok('「自动起名」不再提供（不编假名）', (await page.getByTestId('nf-fix-kind-unnamed').count()) === 0)
ok('「全书套一个单位」不再提供（不把二十条一起写错）', (await page.getByTestId('nf-fix-kind-unit').count()) === 0)
ok('没有单位输入框', (await page.getByTestId('nf-fix-unit').count()) === 0)
const panel = await page.getByTestId('nf-fix-panel').innerText()
ok('写明了每条会改成什么', /夹到/.test(panel) && /套到/.test(panel))
ok('不再宣传自动起名 / 统一单位', !/占位名/.test(panel) && !/单位套到/.test(panel))

/* 2. 填释放卷 → 才能修 */
await page.getByTestId('nf-fix-volume').fill('2')
ok('填完卷号可以点', !(await page.getByTestId('nf-fix-run').isDisabled()))

/* 3. 修：只动卷号，不编名字、不套单位 */
const before = await readDb()
check('修前：第 1 条没名字、也没标卷', before.t1, { name: '', vol: null })
await page.getByTestId('nf-fix-run').click()
await page.getByTestId('nf-fix-panel').waitFor({ state: 'detached', timeout: 10000 })
await sleep(1200)

const after = await readDb()
check('没标释放卷的填成第 2 卷', after.t1.vol, 2)
check('标了第 9 卷的夹到第 3 卷', after.t2.vol, 3)
check('没名字的那条仍然没名字（机器不编名字）', after.t1.name, '')
check('数值没单位仍然没单位（不套统一单位）', after.n1.unit, '')
const body = await page.evaluate(() => document.body.innerText)
ok('给了撤销入口', /撤销/.test(body))

/* 4. 撤销 */
await page.getByRole('button', { name: '撤销' }).first().click()
await sleep(1200)
const back = await readDb()
check('撤销后第 1 条回到没标卷', back.t1.vol, null)
check('撤销后第 9 卷回来', back.t2.vol, 9)

check('U-4：无页面异常', errors, [])
await ctx.close()
await browser.close()
server.kill()

console.log(fail.length ? `\n${fail.length} 条未通过：${fail.join(' / ')}` : '\n全部通过')
process.exit(fail.length ? 1 : 0)
