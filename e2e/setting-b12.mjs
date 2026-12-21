/**
 * 设定页 · 第 4 批回归（P2-1 / P2-2 / P2-3 / P2-7）。
 *
 * 四件事：
 *   1. 体检卡上的「未标释放卷 N 条」点下去，落在自检的 volume 类，
 *      条数与卡片上的 N 完全一致（旧版跳世界观栏，那栏没有 no-volume 快筛，点了等于没点）
 *   2. 数值徽标有值没单位时写「无单位」，不再只丢一个裸数字
 *   3. data-testid 骨架在（列表 / 行 / 快筛 / 详情 / 自检条目）
 *   4. 自检条目带 data-audit-kind，e2e 不再靠中文文案定位
 *
 * 跑法：npm run test:e2e:setting:b12（先 npm run build）
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4195)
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
const note = (name, actual) => console.log(`INFO  ${name}: ${JSON.stringify(actual)}`)

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })

async function open() {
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
        const tx = db.transaction(['projects', 'terms', 'factions', 'numericFacts'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1, gid: crypto.randomUUID(), title: '第4批回归', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '',
          channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
          startDate: '2026-01-01', createdAt: now, updatedAt: now,
        })
        // 6 条名词全都没标释放卷 → 体检卡上应该是 6 条
        for (let i = 1; i <= 6; i++) {
          tx.objectStore('terms').put({
            id: i, gid: crypto.randomUUID(), projectId: 1, name: `词条${i}`, type: '概念', definition: `第 ${i} 条`,
            aliases: [], note: '', createdAt: now, updatedAt: now,
          })
        }
        // 势力标了卷，不参与「未标」计数
        tx.objectStore('factions').put({
          id: 1, gid: crypto.randomUUID(), projectId: 1, name: '甲宗', type: '门派', ideology: '', stance: '',
          allies: [], enemies: [], note: '', revealVolume: 1, order: 1, createdAt: now, updatedAt: now,
        })
        // 有值没单位：徽标应该说「无单位」
        tx.objectStore('numericFacts').put({
          id: 1, gid: crypto.randomUUID(), projectId: 1, name: '楼栋数', value: 12, unit: '',
          unitAliases: [], tolerance: null, note: '', createdAt: now, updatedAt: now,
        })
        tx.oncomplete = res
      }
    })
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)
  return { ctx, page, errors }
}

/* ---------------- 1. P2-7：testid 骨架 ---------------- */
{
  const { ctx, page, errors } = await open()
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-testid="nf-set-list"]').waitFor({ timeout: 15000 })
  await sleep(800)

  check('P2-7：列表容器 testid', await page.locator('[data-testid="nf-set-list"]').count(), 1)
  check('P2-7：列表行 testid', (await page.locator('[data-testid="nf-set-row"]').count()) >= 6, true)
  check('P2-7：快筛 chip testid', (await page.locator('[data-testid="nf-set-chip"]').count()) >= 1, true)
  check('P2-7：详情容器 testid', await page.locator('[data-testid="nf-set-detail"]').count(), 1)
  check('第 4 批：无页面异常', errors, [])
  await ctx.close()
}

/* ---------------- 2. P2-1 / P2-2：体检数字 = 自检条数，且点得进去 ---------------- */
{
  const { ctx, page, errors } = await open()
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-testid="nf-set-list"]').waitFor({ timeout: 15000 })
  await sleep(900)

  // 收起态先读到卡片上的 N
  const cardText = await page.locator('button:has-text("未标释放卷")').first().innerText()
  const n = Number((cardText.match(/未标释放卷\s*(\d+)\s*条/) ?? [])[1])
  note('体检卡上的未标释放卷条数', cardText.trim())
  check('体检卡数到了没标卷的名词（6 条）', n >= 6, true)

  await page.locator('button:has-text("未标释放卷")').first().click()
  await sleep(700)

  const auditOpen = await page.evaluate(() => localStorage.getItem('nf:setting-audit-open'))
  check('P2-2：点了之后自检自动展开', auditOpen, '1')
  const kinds = await page.locator('[data-testid="nf-audit-item"]').evaluateAll((els) =>
    els.map((e) => e.getAttribute('data-audit-kind')),
  )
  note('自检条目类型分布', kinds)
  check('P2-2：落在 volume 类（不是切到世界观栏）', kinds.length > 0 && kinds.every((k) => k === 'volume'), true)
  check('P2-1：自检条数与体检卡一致', kinds.length, n)
  check('P2-1：名词表的条目也被数进来（旧版漏这一栏）', kinds.length >= 6, true)
  check('第 4 批：无页面异常', errors, [])
  await ctx.close()
}

/* ---------------- 3. P2-3：数值徽标「无单位」 ---------------- */
{
  const { ctx, page, errors } = await open()
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('数值表')}`, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-testid="nf-set-row"]').first().waitFor({ timeout: 15000 })
  await sleep(700)
  const rowText = await page.locator('[data-testid="nf-set-row"]').first().innerText()
  note('数值表第一行', rowText.trim())
  check('P2-3：有值没单位时写「无单位」', /无单位/.test(rowText), true)
  check('P2-3：数字仍然在（12）', /12/.test(rowText), true)
  check('第 4 批：无页面异常', errors, [])
  await ctx.close()
}

await browser.close()
server.kill()

console.log(fail.length ? `\n${fail.length} 条未通过：${fail.join(' / ')}` : '\n全部通过')
process.exit(fail.length ? 1 : 0)
