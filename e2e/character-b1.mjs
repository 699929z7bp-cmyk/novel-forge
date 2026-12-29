/**
 * 人物页 · B1 回归（C-P0-1：正文索引接入 + 首现双值 + 弧线按实测排）。
 *
 *   1. 页面真的读了 chapters：体检条出现「正文未出现 N」
 *   2. 同一个人手填 1、正文第 2 章才露面 → 徽章写「正文首现 第 2 章」+ 黄字「手填第 1 章」
 *   3. 手填了但正文一次没出现 → 「正文未出现」+「计划第 N 章」
 *   4. 弧线顺序按实测：手填第 1 章但实测第 2 章的，排在手填 null、实测第 3 章的人前面
 *   5. 档案卡徽章给出「正文 N 次 / 正文未出现」
 *   6. 「推进到第 N 章」改口为「关系最晚推进到第 N 章」
 *
 * 跑法：先 npm run build，再 node e2e/character-b1.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4236)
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
      const tx = db.transaction(['projects', 'chapters', 'characters', 'relations', 'volumes'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: 'B1 正文索引', genreGroup: '仙侠', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      const ch = (id, index, content) => ({
        id, gid: crypto.randomUUID(), projectId: 1, index, title: `第${index}章`, goal: '', conflict: '',
        hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content, status: 'draft',
        createdAt: now, updatedAt: now,
      })
      // 沈砚：第 1、2 章（正名 1 次 + 别名 1 次）；苏晚：第 3 章；顾长风：一次都没有
      tx.objectStore('chapters').put(ch(1, 1, '沈砚推门进来。'))
      tx.objectStore('chapters').put(ch(2, 2, '阿砚点头。周岚在旁边。'))
      tx.objectStore('chapters').put(ch(3, 3, '苏晚走了。'))
      const person = (id, name, role, firstChapter, aliases = []) => ({
        id, gid: crypto.randomUUID(), projectId: 1, name, aliases, role,
        appearance: '', personality: '', want: '活下去', obstacle: '旧账', background: '', relationCurve: '合作',
        catchphrase: '', keepsake: '', faction: '', arc: '', firstChapter, createdAt: now, updatedAt: now,
      })
      // 沈砚：手填 1，实测 1（一致，不该出现「手填」黄字）
      tx.objectStore('characters').put(person(1, '沈砚', '主角', 1, ['阿砚']))
      // 周岚：手填 1，实测 2（不一致，要标黄）
      tx.objectStore('characters').put(person(2, '周岚', '助力者', 1))
      // 顾长风：手填 3，正文一次没出现
      tx.objectStore('characters').put(person(3, '顾长风', '主要对手', 3))
      // 苏晚：手填 null，实测 3
      tx.objectStore('characters').put(person(4, '苏晚', '情感线', null))
      tx.objectStore('relations').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, fromId: 1, toId: 4, type: '盟友',
        sinceChapter: 9, note: '', createdAt: now, updatedAt: now,
      })
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.getByText('弧线速览').first().waitFor({ timeout: 20000 })
/* B6 起人物档案默认收起：这些用例要动卡里的输入框，先点「全部展开」 */
const expandArchive = async () => {
  const b = page.getByRole('button', { name: '全部展开' })
  if (await b.count()) {
    if (await b.first().isEnabled()) await b.first().click()
    await sleep(200)
  }
}

await expandArchive()

await page.waitForFunction(() => /正文首现/.test(document.body.textContent ?? ''), { timeout: 20000 })

/* 1. 体检条：正文未出现 1 */
const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ')
ok('体检条给出「正文未出现 1」', /正文未出现\s*1/.test(body), body.slice(0, 300))

/* 2. 弧线卡双值 */
const arcText = (name) =>
  page
    .locator('section, div')
    .filter({ hasText: name })
    .last()
    .innerText()
    .then((x) => x.replace(/\s+/g, ' '))
ok('沈砚：正文首现第 1 章 + 正文 2 次', /正文首现 第 1 章/.test(body) && /正文 2 次/.test(body))
ok('周岚：正文首现第 2 章 + 手填第 1 章', /正文首现 第 2 章/.test(body) && /手填第 1 章/.test(body))
ok('顾长风：正文未出现 + 计划第 3 章', /正文未出现 计划第 3 章/.test(body), body.match(/正文未出现[^·]{0,20}/g)?.join(' | ') ?? '')
ok('苏晚：正文首现第 3 章', /正文首现 第 3 章/.test(body))

/* 3. 弧线顺序：实测优先（周岚实测 2 必须在苏晚实测 3 之前）—— 只在弧线段内比，别被图上的 chip 干扰 */
const arcSection = page.locator('section').filter({ hasText: '弧线速览' }).first()
const arcTextAll = (await arcSection.innerText()).replace(/\s+/g, ' ')
const orderIdx = (name) => arcTextAll.indexOf(name)
ok(
  '弧线按实测排：周岚（实测 2）在苏晚（实测 3）之前',
  orderIdx('周岚') >= 0 && orderIdx('苏晚') >= 0 && orderIdx('周岚') < orderIdx('苏晚'),
  `周岚 ${orderIdx('周岚')} / 苏晚 ${orderIdx('苏晚')}`,
)

/* 4. 档案卡徽章 */
const card = (id) => page.locator(`#nf-char-${id}`)
ok('沈砚档案卡写「正文 2 次」', (await card(1).innerText()).includes('正文 2 次'))
ok('顾长风档案卡写「正文未出现」', (await card(3).innerText()).includes('正文未出现'))

/* 5. 关系区间文案改名 */
// 0.5.1（批次 B · D1）弧线卡改成一人一行：区间只留「第 1–9 章」，整句挪进 title
const arcRange = page.locator('[data-testid="nf-arc-range"]').first()
ok(
  '区间写「第 1–9 章」，悬停才是「关系最晚推进到第 9 章」',
  /第 1–9 章/.test(await arcRange.innerText()) && /关系最晚推进到第 9 章/.test((await arcRange.getAttribute('title')) ?? ''),
  `${await arcRange.innerText()} / ${await arcRange.getAttribute('title')}`,
)

/* 6. 手填字段标签改了名 */
/* 卡片收起时先点卡头的「展开「沈砚」」；别用「点名字」猜 —— 名字也可能命中折叠按钮，会把卡收起来 */
const expandBtn = card(1).locator('button[aria-label^="展开「"]').first()
if (await expandBtn.count()) {
  await expandBtn.click()
  await sleep(400)
}
// B9 起字段分 5 个小节，「计划首次出场章」收在「时间标记」里：先点开那一节再查标签
const tmGroup = card(1).locator('[data-testid="nf-group-时间标记"] button').first()
if ((await tmGroup.count()) && (await tmGroup.getAttribute('aria-expanded')) === 'false') {
  await tmGroup.click()
  await sleep(300)
}
ok(
  '字段标签是「计划首次出场章」',
  /计划首次出场章/.test((await card(1).innerText()).replace(/\s+/g, ' ')),
)

ok('页面没有 JS 异常', errors.length === 0, errors.slice(0, 2).join(' | '))

await browser.close()
server.kill()
if (fail.length) {
  console.log(`\n${fail.length} 项失败：`)
  for (const f of fail) console.log(' - ' + f)
  process.exit(1)
}
console.log('\n全绿')
