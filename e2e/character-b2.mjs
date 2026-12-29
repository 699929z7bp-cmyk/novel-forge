/**
 * 人物页 · B2 回归（C-P0-2：阵营自由文本 → 选择器 + 势力反查兜底 + 自检黄线）。
 *
 *   1. 旧数据（手打错字/多空格）在体检条上冒出「阵营对不上 1」
 *   2. 人物卡「阵营」是下拉：历史值不吞掉，标成「（势力表里没有）」+ 黄字说明
 *   3. 在下来里选「青云宗」→ 一次写入同时落 faction 名与 factionId
 *   4. 改完刷新，黄线与体检条那条一起消失
 *   5. 势力页按 id + 名字双重反查：手打历史值那个人也出现在成员里
 *   6. 没人挂靠的势力给出「去哪儿挂」的空态说明，而不是一句「还没有人」
 *
 * 跑法：先 npm run build，再 node e2e/character-b2.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4237)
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
      const tx = db.transaction(['projects', 'chapters', 'characters', 'factions'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: 'B2 阵营选择器', genreGroup: '仙侠', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      tx.objectStore('chapters').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第1章', goal: '', conflict: '',
        hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000,
        content: '张三来了。李四没说话。王五在后面。', status: 'draft', createdAt: now, updatedAt: now,
      })
      const fac = (id, name, type) => ({
        id, gid: crypto.randomUUID(), projectId: 1, name, type, goal: '', resource: '', relation: '',
        createdAt: now, updatedAt: now,
      })
      tx.objectStore('factions').put(fac(11, '青云宗', '门派'))
      tx.objectStore('factions').put(fac(12, '血刀门', '邪派'))
      const person = (id, name, faction, factionId) => ({
        id, gid: crypto.randomUUID(), projectId: 1, name, aliases: [], role: '助力者',
        appearance: '', personality: '', want: '活下去', obstacle: '旧账', background: '', relationCurve: '合作',
        catchphrase: '', keepsake: '', faction, factionId, arc: '', firstChapter: null,
        createdAt: now, updatedAt: now,
      })
      // 张三：手打的名字正好对得上（名字命中，不该进「阵营对不上」）
      tx.objectStore('characters').put(person(1, '张三', '青云宗', undefined))
      // 李四：手打多了一个空格 + 错字 —— 旧口径永远反查不到
      tx.objectStore('characters').put(person(2, '李四', '青云 广', undefined))
      // 王五：没挂靠
      tx.objectStore('characters').put(person(3, '王五', '', undefined))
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

const bodyText = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ')

/**
 * 等页面出现某段文字，而不是「睡够了大概就到了」。
 * 门禁里 12 个浏览器脚本串着跑，机器一忙 600ms 就不够——这是这个 spec 唯一的 flake 来源。
 */
const waitBody = async (re, timeout = 8000) => {
  try {
    await page.waitForFunction(
      (src) => new RegExp(src).test(document.body.innerText.replace(/\s+/g, ' ')),
      re.source,
      { timeout },
    )
    return true
  } catch {
    return false
  }
}

/* 1. 体检条：阵营对不上 1（只有李四） */
ok('体检条给出「阵营对不上 1」', /阵营对不上\s*1/.test(await bodyText()), (await bodyText()).slice(0, 260))

/* 2. 人物卡上是下拉，历史值不吞掉 —— B9 起「阵营」收在「身份与挂靠」小节里，先点开 */
const liCard = page.locator('#nf-char-2')
// 展开「身份与挂靠」这一节（最多试三次：数据刚到时点可能落在挂载前）
for (let i = 0; i < 3; i++) {
  if ((await liCard.locator('select[aria-labelledby$="-faction"]').count()) > 0) break
  const g = liCard.locator('[data-testid="nf-group-身份与挂靠"] button').first()
  if ((await g.count()) && (await g.getAttribute('aria-expanded')) === 'false') await g.click()
  await sleep(400)
}
const liFaction = liCard.locator('select[aria-labelledby$="-faction"]')
ok('李四的「阵营」是下拉（select）', (await liFaction.count()) === 1)
const liOpts = await liFaction.locator('option').allInnerTexts()
ok('历史值仍显示并标注「势力表里没有」', liOpts.some((o) => o.includes('青云 广') && o.includes('势力表里没有')), liOpts.join(' / '))
const liCardText = (await liCard.innerText()).replace(/\s+/g, ' ')
ok('卡片里有黄字说明（去势力栏建或重选）', /不在势力表里/.test(liCardText), liCardText.slice(0, 200))

/* 3. 选「青云宗」→ 名字与 id 一起写 */
await liFaction.selectOption('青云宗')
const readFaction = () =>
  page.evaluate(
  () =>
    new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const g = db.transaction('characters').objectStore('characters').get(2)
        g.onsuccess = () => {
          const row = g.result
          res({ faction: row?.faction, factionId: row?.factionId })
        }
      }
    }),
)
// 防抖 350ms + 事务；轮询到名字写进去为止（最多 6s）
let saved = await readFaction()
for (let i = 0; i < 30 && saved?.faction !== '青云宗'; i++) {
  await sleep(200)
  saved = await readFaction()
}
ok('落库：faction = 青云宗', saved.faction === '青云宗', JSON.stringify(saved))
ok('落库：factionId = 11（同时写入）', saved.factionId === 11, JSON.stringify(saved))

/* 4. 刷新后黄线与体检条那条一起消失 */
await page.reload({ waitUntil: 'domcontentloaded' })
await page.getByText('弧线速览').first().waitFor({ timeout: 20000 })
// 刷新后卡片回到默认收起态：再展开卡与「身份与挂靠」一节，黄字才在 DOM 里
await expandArchive()
{
  const again = page.locator('#nf-char-2 [data-testid="nf-group-身份与挂靠"] button').first()
  if ((await again.count()) && (await again.getAttribute('aria-expanded')) === 'false') {
    await again.click()
    await sleep(300)
  }
}
ok('改完不再报「阵营对不上」', !/阵营对不上/.test(await bodyText()))
ok(
  '卡片黄字消失',
  !/不在势力表里/.test((await page.locator('#nf-char-2').innerText()).replace(/\s+/g, ' ')),
)

/* 5. 势力页：id + 名字双重反查（张三走名字，李四走 id） */
await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('势力')}`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.getByText('青云宗').first().waitFor({ timeout: 20000 })
await page.getByText('青云宗', { exact: true }).first().click()
await waitBody(/成员（从人物档案反查）/)
const settingText = await bodyText()
ok('势力页成员反查列出张三（名字命中）', /成员（从人物档案反查）/.test(settingText) && settingText.includes('张三'), settingText.slice(-260))
ok('势力页成员反查列出李四（id 命中）', settingText.includes('李四'))

/* 6. 没人挂靠的势力：给出「去哪儿挂」的空态 */
await page.getByText('血刀门', { exact: true }).first().click()
await waitBody(/还没有人挂在这个势力下|人物档案的「阵营」下拉/)
const emptyText = await bodyText()
ok('空势力给出空态说明', /还没有人挂在这个势力下/.test(emptyText), emptyText.slice(-260))
ok('空态指向人物档案的阵营下拉', /人物档案的「阵营」下拉/.test(emptyText))

ok('页面没有 JS 异常', errors.length === 0, errors.slice(0, 2).join(' | '))

await browser.close()
server.kill()
if (fail.length) {
  console.log(`\n${fail.length} 项失败：`)
  for (const f of fail) console.log(' - ' + f)
  process.exit(1)
}
console.log('\n全绿')
