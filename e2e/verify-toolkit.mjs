/**
 * 工具台 冒烟（0.1.80：443 个可填模板 → 填参数 → 出提示词）。
 *
 * 为什么要有这一条：素材页前三处（正文随查、细纲弹窗、卷纲）验的都是「插一条现成素材」，
 * 而工具台是另一种用法 —— 空的模板填上作者自己的名字与设定，才变成能喂给 AI 的成品。
 * 这条链路断在哪里都看不出来（索引没生成、孔位识别错、填了不替换、存不进库），所以逐段验。
 *
 * 验九件事：
 * 1. 素材页有「工具台」视图，能切过去；
 * 2. 索引自动载入，计数行报出 443 个可填模板；
 * 3. 搜「黄金三章」有命中；
 * 4. 选中后表单按孔位长出来（≥2 个输入框），且输入框标签就是模板里的空名；
 * 5. 填空后「生成」出的正文里，填的值都在、原占位一个不剩；
 * 6. 少填一个空时，生成结果保留那个占位（不变成空串）并提示还差几个；
 * 7. 「存进素材卡」真落盘：本地库里多一条、内容与生成的一致、标签带「工具台」；
 * 8. 切回「卡片」视图能看到这条新素材；
 * 9. 全程无未捕获异常。
 *
 * 跑法：先 npm run build，再 node e2e/verify-toolkit.mjs
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_TK_ST ?? 4501)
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
const pdir = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const exe =
  process.env.NF_CHROMIUM ||
  (existsSync(pdir)
    ? readdirSync(pdir)
        .filter((d) => /^chromium-\d+$/.test(d))
        .sort((a, b) => b.split('-')[1] - a.split('-')[1])
        .map((d) => path.join(pdir, d, 'chrome-win64', 'chrome.exe'))
        .find(existsSync)
    : null)

const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) })
const R = []
const check = (n, a, e) => {
  const ok = JSON.stringify(a) === JSON.stringify(e)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}: ${JSON.stringify(a)}${ok ? '' : ` (应为 ${JSON.stringify(e)})`}`)
  R.push(ok)
}
const has = (n, s, needle) => check(n, String(s).includes(needle), true)

/** 直接读库里的素材，绕开「界面看起来存了」这种假绿 */
const readMaterials = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => {
          const db = r.result
          const tx = db.transaction(['materials'], 'readonly')
          const q = tx.objectStore('materials').getAll()
          q.onsuccess = () => resolve(q.result ?? [])
          q.onerror = () => resolve([])
        }
        r.onerror = () => resolve([])
      }),
  )

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))

  await page.goto(BASE)
  await page.evaluate(async () => {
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
          title: '工具台冒烟',
          genreGroup: '现实与时代类',
          subGenres: ['现代都市'],
          tags: [],
          pitch: '',
          channel: '男频',
          targetWords: 300000,
          chapterWords: 2000,
          dailyWords: 4000,
          createdAt: now,
          updatedAt: now,
        })
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      }
      r.onerror = () => resolve(false)
    })
  })
  await sleep(400)
  await page.reload()
  await enterWorkbench(page)

  await page.goto(`${BASE}/#/materials`)
  const tab = page.locator('[data-testid="materials-tab-tools"]')
  await tab.waitFor({ timeout: 25000 })
  check('素材页有「工具台」视图按钮', await tab.count(), 1)
  await tab.click()

  const countLine = page.locator('[data-testid="tool-count"]')
  await countLine.waitFor({ timeout: 25000 })
  const countText = await countLine.innerText()
  check('计数行报出 443 个可填模板', /443/.test(countText), true)
  has('计数行说清判据是「至少 2 个空」', countText, '至少 2 个空')

  const items = page.locator('[data-testid="tool-item"]')
  check('默认列出模板（不搜索也在）', (await items.count()) > 0, true)

  await page.locator('input[aria-label="搜工具"]').fill('黄金三章')
  await sleep(600)
  check('搜「黄金三章」有命中', (await items.count()) > 0, true)

  await items.first().click()
  await page.locator('input[aria-label^="填 "]').first().waitFor({ timeout: 20000 })
  const holes = await page.locator('input[aria-label^="填 "]').count()
  check('表单按孔位长出来（≥2 个空）', holes >= 2, true)

  const labels = await page.locator('input[aria-label^="填 "]').evaluateAll((els) =>
    els.map((e) => e.getAttribute('aria-label')),
  )
  check('输入框标签是空名本身（不长成「填 填写小说类型」）', labels.every((l) => !String(l).includes('填写')), true)

  /* 先故意少填一个，验「保留占位」 */
  const inputs = page.locator('input[aria-label^="填 "]')
  for (let i = 0; i < holes; i++) if (i !== holes - 1) await inputs.nth(i).fill(`测试值${i + 1}`)
  await page.locator('[data-testid="tool-gen"]').click()
  await sleep(400)
  const ta = page.locator('textarea[aria-label="生成的提示词"]')
  const out1 = await ta.inputValue()
  check('少填一个时结果里保留该占位', out1.includes('{'), true)
  check('少填一个时「生成」也没被禁用（仍可先看半成品）', (await page.locator('[data-testid="tool-gen"]').isDisabled()) === false, true)
  has('提示还差几个空', await page.locator('body').innerText(), '还有 1 个空')

  /* 补上最后一个，验完整替换 */
  await inputs.nth(holes - 1).fill('收尾值')
  await page.locator('[data-testid="tool-gen"]').click()
  await sleep(400)
  const out2 = await ta.inputValue()
  check('全填完后结果里没有任何占位', out2.includes('{') === false, true)
  has('第一个空的值进了结果', out2, '测试值1')
  has('最后一个空的值进了结果', out2, '收尾值')

  /* 存进素材卡：以库里为准 */
  const before = await readMaterials(page)
  await page.locator('[data-testid="tool-save"]').click()
  await sleep(900)
  const after = await readMaterials(page)
  check('素材卡多了一条', after.length, before.length + 1)
  const added = after.find((m) => (m.tags ?? []).includes('工具台'))
  check('新素材带「工具台」标签', !!added, true)
  check('新素材内容与生成结果一致', String(added?.content ?? ''), out2)
  check('新素材标题带「已填」标记', /（已填）/.test(String(added?.title ?? '')), true)

  /* 切回卡片视图能看到 */
  await page.getByRole('button', { name: '卡片', exact: true }).click()
  await sleep(700)
  has('卡片视图能看到刚存的那条', await page.locator('body').innerText(), String(added?.title ?? ''))

  check('全程无页面异常', errors, [])
  await ctx.close()
} catch (e) {
  console.error('FATAL', e)
  R.push(false)
} finally {
  await browser.close()
}
const p = R.filter(Boolean).length
console.log(`\n===== ${p}/${R.length} PASS =====`)
server.kill()
await sleep(300)
process.exit(p === R.length ? 0 : 1)
