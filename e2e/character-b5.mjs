/**
 * 人物页 · B5 回归（C-P0-5：配额卡变成真筛选）
 *
 *   1  点「主要对手」卡：档案区只剩这个功能位的人（2 张），计数 2/6
 *   2  同一个动作让档案下拉的值变成「主要对手」（两个控件同一个 state）
 *   3  卡片 aria-pressed=true，视觉上有一个「正在看这个」的选中态
 *   4  点完自动把档案区滚进视野（不然还是「点了没反应」）
 *   5  再点一次：回到全部（6 张、aria-pressed=false、下拉空）
 *   6  点 0 人的「对照组」：给的是能接着做的空态，不是一片空白
 *   7  反过来：下拉选「情感线」，对应的配额卡亮起（受控，单一真值）
 *
 * 跑法：先 npm run build，再 node e2e/character-b5.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4240)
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
      const tx = db.transaction(['projects', 'characters'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: 'B5 配额筛选', genreGroup: '仙侠', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      const person = (id, name, role) => ({
        id, gid: crypto.randomUUID(), projectId: 1, name, aliases: [], role,
        appearance: '', personality: '', want: '想赢', obstacle: '旧账', background: '', relationCurve: '由敌到友',
        catchphrase: '', keepsake: '', faction: '', factionId: undefined, arc: '', firstChapter: null,
        createdAt: now, updatedAt: now,
      })
      // 6 个人：主角 1 / 主要对手 2 / 终极对手 1 / 助力者 1 / 情感线 1 / 对照组 0
      tx.objectStore('characters').put(person(1, '顾长风', '主角'))
      tx.objectStore('characters').put(person(2, '沈砚', '主要对手'))
      tx.objectStore('characters').put(person(3, '裴无咎', '主要对手'))
      tx.objectStore('characters').put(person(4, '白露台', '终极对手'))
      tx.objectStore('characters').put(person(5, '阿吉', '助力者'))
      tx.objectStore('characters').put(person(6, '苏见月', '情感线'))
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.getByText('弧线速览').first().waitFor({ timeout: 20000 })

const quotaBtn = (role) => page.locator('button[title*="只看这个功能位"]').filter({ hasText: role }).first()
const sel = page.locator('select[aria-label="按功能位筛选"]')
const cards = () => page.locator('[id^="nf-char-"]')

/* 0. 起点：6 张卡、下拉空 */
ok('起点有 6 张档案卡', (await cards().count()) === 6, String(await cards().count()))
ok('起点下拉是「全部」', (await sel.inputValue()) === '', await sel.inputValue())

/* 1–4. 点「主要对手」 */
const foe = quotaBtn('主要对手')
await foe.scrollIntoViewIfNeeded()
await foe.click()
await sleep(700)
ok('点完只剩 2 张（主要对手 2 人）', (await cards().count()) === 2, String(await cards().count()))
ok('下拉跟着变成「主要对手」', (await sel.inputValue()) === '主要对手', await sel.inputValue())
ok('卡片 aria-pressed=true', (await foe.getAttribute('aria-pressed')) === 'true', String(await foe.getAttribute('aria-pressed')))
ok('卡片有选中态（品牌色边框）', /border-brand/.test((await foe.getAttribute('class')) ?? ''))
const selBox = await sel.boundingBox()
ok('档案区被滚进视野（下拉 top 在 0–840 之间）', (selBox?.y ?? -1) >= 0 && (selBox?.y ?? 9999) <= 840, String(selBox?.y))
ok('计数说 2/6', (await page.locator('span.tabular-nums').filter({ hasText: /^2\/6$/ }).count()) >= 1)

/* 5. 再点一次：回到全部 */
await foe.click()
await sleep(700)
ok('再点一次回到 6 张', (await cards().count()) === 6, String(await cards().count()))
ok('再点一次下拉清空', (await sel.inputValue()) === '', await sel.inputValue())
ok('再点一次 aria-pressed=false', (await foe.getAttribute('aria-pressed')) === 'false')

/* 6. 0 人的功能位：给能接着做的空态 */
const none = quotaBtn('对照组')
await none.scrollIntoViewIfNeeded()
await none.click()
await sleep(700)
ok('对照组 0 人：一张卡也不留', (await cards().count()) === 0, String(await cards().count()))
const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ')
ok('空态说清「现在一个人都没有」', /「对照组」现在一个人都没有/.test(body), body.slice(body.indexOf('人物档案'), body.indexOf('人物档案') + 160))
ok('空态指向新增入口', /点下面的「\+ 加一个人物」/.test(body))
ok('新增按钮仍在（能直接补人）', (await page.getByRole('button', { name: '+ 加一个人物' }).count()) >= 1)

/* 7. 反向：下拉选「情感线」，配额卡跟着亮 */
await sel.selectOption('情感线')
await sleep(700)
ok('下拉选情感线后只剩 1 张', (await cards().count()) === 1, String(await cards().count()))
const emo = quotaBtn('情感线')
ok('配额卡「情感线」亮起（同一份 state）', (await emo.getAttribute('aria-pressed')) === 'true')
ok('其他配额卡没亮', (await quotaBtn('主角').getAttribute('aria-pressed')) === 'false')

/* 8. 记不住的时候有个说法：下拉里选回全部就干净了 */
await sel.selectOption('')
await sleep(600)
ok('选回全部：6 张、所有卡都不亮', (await cards().count()) === 6 && (await emo.getAttribute('aria-pressed')) === 'false')

ok('没有页面报错', errors.length === 0, errors.slice(0, 2).join(' | '))

await browser.close()
server.kill()
console.log(fail.length ? `\nFAILED ${fail.length}: ${fail.join(' / ')}` : '\nALL PASS')
process.exit(fail.length ? 1 : 0)
