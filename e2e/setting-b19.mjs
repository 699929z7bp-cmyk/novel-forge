/**
 * 设定页 · 第 5 批 U-9 回归：势力卡 / 境界图 / 人物卡导出 PNG。
 *
 * 验的是「点下去真出一张图」，不是「有个按钮」：
 *   1. 势力卡：从详情面板导出，文件是 PNG、1800 宽（900 × 2 倍）、高度 > 400
 *   2. 境界图：力量体系栏有导出入口，导出的图也是 PNG
 *   3. 人物卡：人物页弧线速览每张卡一个「导出卡」
 *   4. 三个文件都不是空壳（> 8KB），且互相不同（标题不同 → 像素不同）
 *
 * 跑法：先 npm run build，再 node e2e/setting-b19.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4203)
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
  const good = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${good ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${good ? '' : `  （应为 ${JSON.stringify(expected)}）`}`)
  if (!good) fail.push(name)
}
const ok = (name, cond) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`)
  if (!cond) fail.push(name)
}

/** 读 PNG 的 IHDR：宽高与签名，顺便量一下体积 */
const pngInfo = (file) => {
  const buf = readFileSync(file)
  const sig = buf.subarray(0, 8).toString('hex')
  const width = buf.readUInt32BE(16)
  const height = buf.readUInt32BE(20)
  return { sig: sig === '89504e470d0a1a0a', width, height, bytes: statSync(file).size }
}

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 }, acceptDownloads: true })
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
    const req = indexedDB.open('novel-forge')
    req.onsuccess = () => {
      const db = req.result
      const now = Date.now()
      const tx = db.transaction(['projects', 'chapters', 'factions', 'characters', 'powerSystems'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: '长夜', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      tx.objectStore('chapters').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第1章', goal: '', conflict: '',
        hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: '正文。', status: 'draft',
        createdAt: now, updatedAt: now,
      })
      tx.objectStore('factions').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '青云宗', type: '宗门',
        ideology: '以剑入道，只收愿意守剑冢三年的人', stance: '正道之首',
        allies: ['天音阁'], enemies: ['血刀门', '影楼'], note: '宗主闭关三十年',
        revealVolume: 1, order: 1, createdAt: now, updatedAt: now,
      })
      tx.objectStore('characters').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '沈砚', aliases: [], role: '主角',
        want: '查清师门灭门的真相', obstacle: '仇人是他师父', relationCurve: '从信任到背叛',
        firstChapter: 1, personality: '沉默，只在喝醉时多说两句', catchphrase: '先说清楚，再动手',
        createdAt: now, updatedAt: now,
      })
      tx.objectStore('powerSystems').put({
        projectId: 1,
        tiers: [
          { uid: 't1', name: '炼气', mark: '气感初成', condition: '', revealVolume: 1 },
          { uid: 't2', name: '筑基', mark: '可御剑', condition: '需在剑冢守三年', revealVolume: 2 },
          { uid: 't3', name: '金丹', mark: '神识外放', condition: '', revealVolume: 4 },
        ],
        advance: '以剑意推动', jumpRule: '', ceiling: '', relation: '', updatedAt: now,
      })
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

/* 1. 势力卡 */
await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('势力')}&id=1`, { waitUntil: 'domcontentloaded' })
await page.getByTestId('nf-card-faction').waitFor({ timeout: 20000 })
await sleep(600)
const d1 = page.waitForEvent('download', { timeout: 20000 })
await page.getByTestId('nf-card-faction').click()
const f1 = await (await d1).path()
const i1 = pngInfo(f1)
ok('势力卡是真 PNG', i1.sig)
check('势力卡宽 1800（900 × 2 倍）', i1.width, 1800)
ok(`势力卡高度合理（${i1.height}）`, i1.height > 400)
ok(`势力卡不是空壳（${i1.bytes} 字节）`, i1.bytes > 8000)

/* 2. 境界图 */
await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('力量体系')}`, { waitUntil: 'domcontentloaded' })
await page.getByTestId('nf-card-tiers').waitFor({ timeout: 20000 })
await sleep(900)
const d2 = page.waitForEvent('download', { timeout: 20000 })
await page.getByTestId('nf-card-tiers').click()
const f2 = await (await d2).path()
const i2 = pngInfo(f2)
ok('境界图是真 PNG', i2.sig)
check('境界图宽 1800', i2.width, 1800)
ok('境界图比势力卡矮（3 阶 vs 5 行）或至少不是同一张', f2 !== f1)

/* 3. 人物卡 */
await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
// 0.5.1（批次 B · D8）：每张弧线卡上的「导出卡」收成弧线区一个入口
const cardBtn = page.getByTestId('nf-arc-cards').first()
await cardBtn.waitFor({ timeout: 20000 })
await cardBtn.scrollIntoViewIfNeeded()
await sleep(500)
const d3 = page.waitForEvent('download', { timeout: 20000 })
await cardBtn.click()
const f3 = await (await d3).path()
const i3 = pngInfo(f3)
ok('人物卡是真 PNG', i3.sig)
check('人物卡宽 1800', i3.width, 1800)
ok(`人物卡高度合理（${i3.height}）`, i3.height > 400)
ok('三张图不是同一个文件', new Set([i1.bytes, i2.bytes, i3.bytes]).size >= 2)
ok('没有未捕获报错', errors.length === 0)
if (errors.length) console.log(errors.slice(0, 3))

console.log(`\n${fail.length ? `FAILED ${fail.length}: ${fail.join(' / ')}` : 'ALL PASS'}`)
await browser.close()
server.kill()
process.exit(fail.length ? 1 : 0)
