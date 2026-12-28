/**
 * 人物页 · B11 回归（群像冲突矩阵 / 关系演进）
 *
 *   1  群像结构区两种看法，默认矩阵；切换不丢状态
 *   2  矩阵：8 人 → 28 对，统计行给出相连 / 从没交集
 *   3  格子：一对人多条关系合并成一格（先盟友后对立），title 带建章
 *   4  主线两人没连线 → 虚线黄格 + 缺口条逐对点名
 *   5  只含主线：人少了、对数重算
 *   6  演进：柱子按章、点柱子只看那一章、未标章单独一桶、超出现有章数标「计划中」
 *   7  960×620 不横向溢出、无 JS 报错
 *
 * 跑法：先 npm run build，再 node e2e/character-b11.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4247)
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
      const tx = db.transaction(['projects', 'chapters', 'characters', 'relations'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: 'B11 群像', genreGroup: '仙侠', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      for (let i = 1; i <= 3; i++) {
        tx.objectStore('chapters').put({
          id: i, gid: crypto.randomUUID(), projectId: 1, index: i, title: `第${i}章`, goal: '', conflict: '',
          hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: `第${i}章正文。`,
          status: 'draft', createdAt: now, updatedAt: now,
        })
      }
      // 8 人：主线 4（周岚 / 顾长风 / 白七 / 秦昭），孤岛 3（陆行舟 / 苏晚 / 叶清）
      const cast = [
        [1, '周岚', '主角'],
        [2, '顾长风', '主要对手'],
        [3, '沈砚', '助力者'],
        [4, '白七', '情感线'],
        [5, '陆行舟', '助力者'],
        [6, '苏晚', '对照组'],
        [7, '秦昭', '终极对手'],
        [8, '叶清', '助力者'],
      ]
      for (const [id, name, role] of cast) {
        tx.objectStore('characters').put({
          id, gid: crypto.randomUUID(), projectId: 1, name, aliases: [], role,
          appearance: '', personality: '', want: '', obstacle: '', background: '', relationCurve: '',
          catchphrase: '', keepsake: '', faction: '', arc: '', firstChapter: id <= 3 ? id : null,
          order: id, createdAt: now, updatedAt: now,
        })
      }
      const rels = [
        [1, 1, 3, '师徒', 1, '一句“跟我走”'],
        [2, 1, 2, '盟友', 1, ''],
        [3, 2, 3, '盟友', 2, ''],
        [4, 1, 4, '暗恋', 2, ''],
        [5, 1, 2, '对立', 3, '第三卷翻脸'],
        [6, 2, 7, '上下级', 9, ''],
        [7, 3, 4, '竞争', null, ''],
      ]
      for (const [id, fromId, toId, type, sinceChapter, note] of rels) {
        tx.objectStore('relations').put({
          id, gid: crypto.randomUUID(), projectId: 1, fromId, toId, type, sinceChapter, note, createdAt: now, updatedAt: now,
        })
      }
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)
await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.querySelectorAll('[id^="nf-char-"]').length >= 8, { timeout: 20000 })
await sleep(900)

/* ---------- 1 入口与切换 ---------- */
const openBtn = page.locator('[data-testid="nf-group-open"]')
ok('群像结构默认收起（不抢上半页的地方）', (await openBtn.getAttribute('aria-expanded')) === 'false' && (await page.locator('[data-testid="nf-matrix"]').count()) === 0)
await openBtn.click()
await sleep(500)
const matrixChip = page.locator('[data-testid="nf-groupview-matrix"]')
const timelineChip = page.locator('[data-testid="nf-groupview-timeline"]')
ok('展开后有两个看法按钮', (await matrixChip.count()) === 1 && (await timelineChip.count()) === 1)
ok('默认是冲突矩阵', (await matrixChip.getAttribute('aria-pressed')) === 'true')
ok('矩阵容器在', (await page.locator('[data-testid="nf-matrix"]').count()) === 1)

/* 批次 D（0.5.3 · F6）：默认只排主角的关系圈，点「看全量」才铺 8 人 */
const scopeBtn = page.locator('[data-testid="nf-matrix-scope"]')
ok('默认切成「关系圈」小矩阵', (await scopeBtn.count()) === 1 && /关系圈/.test(await scopeBtn.innerText()), await scopeBtn.innerText().catch(() => ''))
const circleRows = await page.locator('[data-testid="nf-matrix-table"] tbody tr').count()
ok('关系圈里只排 4 人（默认装得下）', circleRows === 4, String(circleRows))
await scopeBtn.click()
await sleep(600)
ok('点「看全量」铺开到 8 人', (await page.locator('[data-testid="nf-matrix-table"] tbody tr').count()) === 8, String(await page.locator('[data-testid="nf-matrix-table"] tbody tr').count()))

/* ---------- 2 统计 ---------- */
const stat = (await page.locator('[data-testid="nf-matrix-stat"]').innerText()).replace(/\s+/g, ' ')
ok('统计：8 人 · 28 对可能', /8\s*人/.test(stat) && /28\s*对可能/.test(stat), stat)
ok('统计：相连 6 对（21%）', /相连\s*6\s*对/.test(stat) && /21%/.test(stat), stat)
ok('统计：从没交集 22 对', /从没交集\s*22\s*对/.test(stat), stat)

/* ---------- 3 表格与格子 ---------- */
const rows = page.locator('[data-testid="nf-matrix-table"] tbody tr')
ok('表格 8 行 8 列（对角线占位）', (await rows.count()) === 8, String(await rows.count()))
const cell12 = page.locator('[data-testid="nf-matrix-cell-1-2"]')
const cell12Text = (await cell12.innerText()).replace(/\s+/g, ' ')
ok('周岚 × 顾长风：两条关系收成一格（盟友+1）', /盟友\+1/.test(cell12Text), cell12Text)
const t12 = await cell12.locator('div[title]').getAttribute('title')
ok('格子 title 带最早建章（第 1 章起）', t12.includes('第 1 章起'), t12)
ok('格子 title 带备注（第三卷翻脸）', t12.includes('第三卷翻脸'), t12)
const cell13 = page.locator('[data-testid="nf-matrix-cell-1-3"]')
ok('周岚 × 沈砚：师徒一格', /师徒/.test(await cell13.innerText()))

/* ---------- 4 缺口 ---------- */
const gapN = await page.locator('[data-testid="nf-matrix-gap"]').count()
ok('缺口：主线之间 3 对没连线', gapN === 3, String(gapN))
const gapText = (await page.locator('[data-testid="nf-matrix-gaps"]').innerText()).replace(/\s+/g, ' ')
ok('缺口里点名「周岚 × 秦昭」', /周岚\s*×\s*秦昭/.test(gapText), gapText.slice(0, 80))
ok('缺口里点名「顾长风 × 白七」', /顾长风\s*×\s*白七/.test(gapText))
const gapCell = page.locator('[data-testid="nf-matrix-cell-1-7"]')
ok('主线空格写「空」并带虚线框', /空/.test(await gapCell.innerText()) && (await gapCell.locator('div').first().getAttribute('class')).includes('border-dashed'))
const nonMain = page.locator('[data-testid="nf-matrix-cell-1-5"]')
ok('主线 × 配角没连线不算缺口（写 – 不带虚线）', !(await nonMain.locator('div').first().getAttribute('class')).includes('border-dashed'))
ok('孤岛单列：陆行舟 / 苏晚 / 叶清', /陆行舟/.test(await page.locator('[data-testid="nf-matrix-islands"]').innerText()))

/* ---------- 5 只含主线 ---------- */
const mainOnly = page.locator('[data-testid="nf-matrix-main-only"]')
ok('给出「只含主线 4 人」', /只含主线\s*4\s*人/.test(await mainOnly.innerText()), await mainOnly.innerText())
await mainOnly.click()
await sleep(500)
const stat2 = (await page.locator('[data-testid="nf-matrix-stat"]').innerText()).replace(/\s+/g, ' ')
ok('点了之后只剩 4 人 / 6 对', /4\s*人/.test(stat2) && /6\s*对可能/.test(stat2), stat2)
ok('表格也只剩 4 行', (await page.locator('[data-testid="nf-matrix-table"] tbody tr').count()) === 4)
await mainOnly.click()
await sleep(400)

/* ---------- 6 关系演进 ---------- */
await timelineChip.click()
await sleep(500)
ok('切到关系演进', (await timelineChip.getAttribute('aria-pressed')) === 'true' && (await page.locator('[data-testid="nf-timeline"]').count()) === 1)
const tlStat = (await page.locator('[data-testid="nf-timeline-stat"]').innerText()).replace(/\s+/g, ' ')
ok('演进统计：已标 6 · 没标 1 · 到第 9 章', /已标建立章\s*6\s*条/.test(tlStat) && /没标\s*1\s*条/.test(tlStat) && /第\s*9\s*章/.test(tlStat), tlStat)
const bars = await page.locator('[data-testid^="nf-timeline-bar-"]').count()
ok('横轴有柱子（9 根 + 未标章 1 个）', bars === 10, String(bars))
const b1 = page.locator('[data-testid="nf-timeline-bar-1"]')
ok('第 1 章柱子标了 2 条', /2 条/.test((await b1.getAttribute('aria-label')) ?? ''), (await b1.getAttribute('aria-label')) ?? '')
const bucketsBefore = await page.locator('[data-testid="nf-timeline-bucket"]').count()
ok('默认列全部章节桶（1/2/3/9/未标 = 5 桶）', bucketsBefore === 5, String(bucketsBefore))
await b1.click()
await sleep(400)
ok('点第 1 章 → 只剩 1 个桶', (await page.locator('[data-testid="nf-timeline-bucket"]').count()) === 1)
ok('这一桶就是第 1 章', /第 1 章/.test(await page.locator('[data-testid="nf-timeline-bucket"]').innerText()))
await page.getByRole('button', { name: '看全部' }).click()
await sleep(300)
ok('「看全部」回到 5 桶', (await page.locator('[data-testid="nf-timeline-bucket"]').count()) === 5)
const b9 = page.locator('[data-testid="nf-timeline-bar-9"]')
await b9.click()
await sleep(300)
ok('第 9 章（超过现有 3 章）标「计划中」', /计划中/.test(await page.locator('[data-testid="nf-timeline-bucket"]').innerText()))
await page.locator('[data-testid="nf-timeline-bar-none"]').click()
await sleep(300)
ok('「未标章」单独一桶', /未标建立章/.test(await page.locator('[data-testid="nf-timeline-bucket"]').innerText()))

/* ---------- 7 窄窗口 ---------- */
await page.getByRole('button', { name: '看全部' }).click().catch(() => {})
await page.setViewportSize({ width: 960, height: 620 })
await sleep(900)
await page.locator('[data-testid="nf-groupview-matrix"]').click()
await sleep(500)
await page.locator('[data-testid="nf-matrix"]').scrollIntoViewIfNeeded()
const ov = await page.evaluate(() => {
  const m = document.querySelector('main') ?? document.documentElement
  return { main: m.scrollWidth - m.clientWidth, doc: document.documentElement.scrollWidth - document.documentElement.clientWidth }
})
ok('960 横向不溢出', ov.main <= 0 && ov.doc <= 0, JSON.stringify(ov))
ok('960 下矩阵还在（内部自己横滚）', (await page.locator('[data-testid="nf-matrix"]').count()) === 1)
ok('页面没有 JS 报错', errors.length === 0, errors.slice(0, 2).join(' | '))

await browser.close()
server.kill()
console.log(fail.length ? `\nFAILED ${fail.length}: ${fail.join(' / ')}` : '\nALL PASS')
process.exit(fail.length ? 1 : 0)
