/**
 * 设定页 · 第 5 批 U-1 回归：势力关系改存 id + 改名级联。
 *
 * 四件事：
 *   1. 改势力名 → 别的势力的「盟友」标签跟着改（旧版这里会断链，图上那条线直接消失）
 *   2. 人物的「阵营」跟着改，且 factionId 指向同一条
 *   3. 改名后关系图仍然画出那条边
 *   4. 关系里写了不存在的势力 → 自检出「关系指向不存在」这一类（不混进「势力关系矛盾」）
 *
 * 跑法：npm run test:e2e:setting:b13（先 npm run build）
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4197)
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
    localStorage.setItem('nf:setting-audit-open', '1')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    await new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const now = Date.now()
        const tx = db.transaction(['projects', 'factions', 'characters'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1, gid: crypto.randomUUID(), title: 'U-1 回归', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '',
          channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
          startDate: '2026-01-01', createdAt: now, updatedAt: now,
        })
        const fac = (id, name, allies, enemies) => ({
          id, gid: crypto.randomUUID(), projectId: 1, name, type: '门派', ideology: '', stance: '',
          allies, enemies, note: '', revealVolume: 1, order: id, createdAt: now, updatedAt: now,
        })
        tx.objectStore('factions').put(fac(1, '甲宗', [], []))
        // 乙宗：盟友写「甲宗」，敌对写一条表里没有的「幽灵宗」
        tx.objectStore('factions').put(fac(2, '乙宗', ['甲宗'], ['幽灵宗']))
        tx.objectStore('characters').put({
          id: 1, gid: crypto.randomUUID(), projectId: 1, name: '林七', aliases: [], role: '主角',
          want: '', obstacle: '', relationCurve: '', firstChapter: null, faction: '甲宗',
          createdAt: now, updatedAt: now,
        })
        tx.oncomplete = res
      }
    })
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)
  return { ctx, page, errors }
}

const readDb = (page) =>
  page.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => {
          const db = r.result
          const tx = db.transaction(['factions', 'characters'], 'readonly')
          const out = {}
          tx.objectStore('factions').get(2).onsuccess = (e) => {
            out.b = { allies: e.target.result?.allies, alliesId: e.target.result?.alliesId }
          }
          tx.objectStore('characters').get(1).onsuccess = (e) => {
            out.c = { faction: e.target.result?.faction, factionId: e.target.result?.factionId }
          }
          tx.oncomplete = () => res(out)
        }
      }),
  )

/* ---------------- 1. 改名级联 ---------------- */
{
  const { ctx, page, errors } = await open()
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('势力')}`, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-row-id="1"]').waitFor({ timeout: 15000 })
  await sleep(800)

  // 迁移那一遍要先把「甲宗」解析成 id
  const before = await readDb(page)
  note('改名前的库', before)
  check('迁移把乙宗的盟友补上了 id', before.b?.alliesId, [1])
  check('迁移把人物阵营补上了 id', before.c?.factionId, 1)

  await page.locator('[data-row-id="1"]').click()
  await sleep(400)
  const nameIn = page.locator('[data-setting-field="name"]')
  await nameIn.fill('甲宗盟')
  await sleep(1400)

  const body = await page.evaluate(() => document.body.innerText)
  check('改名后给了同步回执', /已同步\s*\d+\s*处引用/.test(body), true)

  const after = await readDb(page)
  note('改名后的库', after)
  check('乙宗的盟友跟着改名', after.b?.allies, ['甲宗盟'])
  check('乙宗盟友的 id 没变（仍指向第 1 条）', after.b?.alliesId, [1])
  check('人物的阵营跟着改名', after.c?.faction, '甲宗盟')
  check('人物的 factionId 没变', after.c?.factionId, 1)

  // 关系图仍然画得出那条边（id 优先解析，而不是靠字符串）
  const lines = await page.locator('svg[role="img"] line').count()
  note('关系图线条数', lines)
  check('改名后关系图仍有边', lines >= 1, true)
  check('U-1：无页面异常', errors, [])
  await ctx.close()
}

/* ---------------- 2. 关系指向不存在的势力 → ghost 类 ---------------- */
{
  const { ctx, page, errors } = await open()
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('势力')}`, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-row-id="1"]').waitFor({ timeout: 15000 })
  await sleep(1200)

  const body = await page.evaluate(() => document.body.innerText)
  check('自检里有「关系指向不存在」这一类', /关系指向不存在/.test(body), true)

  await page.locator('[data-audit-group="ghost"]').first().click()
  await sleep(600)
  const kinds = await page.locator('[data-testid="nf-audit-item"]').evaluateAll((els) =>
    els.map((e) => e.getAttribute('data-audit-kind')),
  )
  const detail = await page.locator('[data-testid="nf-audit-item"]').first().innerText()
  check('点名了那个不存在的势力', /幽灵宗/.test(detail), true)
  check('点进去落在 ghost 类', kinds.length > 0 && kinds.every((k) => k === 'ghost'), true)
  check('U-1：无页面异常', errors, [])
  await ctx.close()
}

await browser.close()
server.kill()

console.log(fail.length ? `\n${fail.length} 条未通过：${fail.join(' / ')}` : '\n全部通过')
process.exit(fail.length ? 1 : 0)
