/**
 * 人物页 · B3 回归（C-P0-3：删人清理引用 + 计数改实解析）。
 *
 *   1. 卷徽章按活人算：3 个 id（其中 1 个已删）→「2 人物」+「失效 1」
 *   2. 细纲「有出场人物」也按活人算：只挂了已删人物的那一章不算有
 *   3. 章节人物选择器把失效 id 说出来（「失效 1」），不默默少一个人
 *   4. 人物页体检条报「失效挂靠 N」
 *   5. 删除前摆出后果：几章、几卷、几条关系线
 *   6. 删完：章节 / 卷里的 id 被摘掉，关系线一起删（不再留 ghost）
 *
 * 跑法：先 npm run build，再 node e2e/character-b3.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4238)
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

const readDb = (fn) => page.evaluate(fn)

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
        id: 1, gid: crypto.randomUUID(), title: 'B3 引用清理', genreGroup: '仙侠', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      const ch = (id, index, characterIds) => ({
        id, gid: crypto.randomUUID(), projectId: 1, index, title: `第${index}章`, goal: '', conflict: '',
        hookType: '', pleasureType: '', characterIds, wordTarget: 2000, content: '有人来了。', status: 'draft',
        createdAt: now, updatedAt: now,
      })
      // 1 号章：活人 1 + 已删人物 99；2 号章：只有已删的 99
      tx.objectStore('chapters').put(ch(1, 1, [1, 99]))
      tx.objectStore('chapters').put(ch(2, 2, [99]))
      const person = (id, name, role) => ({
        id, gid: crypto.randomUUID(), projectId: 1, name, aliases: [], role,
        appearance: '', personality: '', want: '活下去', obstacle: '旧账', background: '', relationCurve: '合作',
        catchphrase: '', keepsake: '', faction: '', factionId: undefined, arc: '', firstChapter: null,
        createdAt: now, updatedAt: now,
      })
      tx.objectStore('characters').put(person(1, '张三', '主角'))
      tx.objectStore('characters').put(person(2, '李四', '助力者'))
      tx.objectStore('volumes').put({
        id: 20, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第一卷',
        fromChapter: 1, toChapter: 2, characterIds: [1, 2, 99],
        createdAt: now, updatedAt: now,
      })
      tx.objectStore('relations').put({
        id: 30, gid: crypto.randomUUID(), projectId: 1, fromId: 1, toId: 2, type: '盟友',
        sinceChapter: 1, note: '', createdAt: now, updatedAt: now,
      })
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

const bodyText = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ')

/* 1. 大纲页卷徽章：3 个 id 只算 2 个活人 + 失效 1 */
await page.goto(`${BASE}/#/outline`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.getByText('第一卷').first().waitFor({ timeout: 20000 })
const outlineText = await bodyText()
ok('卷徽章按活人算「2 人物」', /2 人物/.test(outlineText), outlineText.slice(0, 260))
ok('卷徽章另标「失效 1」', /失效 1/.test(outlineText))

/* 2. 细纲：只挂已删人物的那一章不算「有出场人物」 */
await page.goto(`${BASE}/#/chapters`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.locator('button[aria-label*="出场人物"]').first().waitFor({ timeout: 20000 })
const planText = await bodyText()

/* 3. 章节人物选择器：第 2 章只剩失效 id，要自己说出来 */
ok('细纲选择器标出「失效 1」', /失效 1/.test(planText), planText.slice(0, 300))

/* 4. 人物页体检条：章节 2 个 + 卷 1 个 = 3 处失效挂靠 */
await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.getByText('弧线速览').first().waitFor({ timeout: 20000 })
const charText = await bodyText()
ok('体检条给出「失效挂靠 3」', /失效挂靠\s*3/.test(charText), charText.slice(0, 320))

/* 5. 删除前摆后果：张三在 1 章、1 卷、1 条关系线里 */
const card1 = page.locator('#nf-char-1')
await card1.getByRole('button', { name: /删除「张三」/ }).click()
await sleep(300)
const armText = (await card1.innerText()).replace(/\s+/g, ' ')
ok('第一次点删除就摆出后果（章 / 卷 / 关系线）', /1 章的出场名单/.test(armText) && /1 卷的本卷人物/.test(armText) && /1 条关系线/.test(armText), armText.slice(0, 300))
ok('并说明回收站能恢复档案、挂靠要重选', /回收站能恢复档案/.test(armText))

/* 6. 第二次点：档案进回收站，章节 / 卷摘掉他，关系线一起删 */
await card1.getByRole('button', { name: /确认删除「张三」/ }).click()
await sleep(1500)
const after = await readDb(
  () =>
    new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const tx = db.transaction(['chapters', 'volumes', 'relations', 'characters'])
        const out = {}
        const g1 = tx.objectStore('chapters').get(1)
        g1.onsuccess = () => (out.ch1 = g1.result?.characterIds)
        const g2 = tx.objectStore('chapters').get(2)
        g2.onsuccess = () => (out.ch2 = g2.result?.characterIds)
        const gv = tx.objectStore('volumes').get(20)
        gv.onsuccess = () => (out.vol = gv.result?.characterIds)
        const gr = tx.objectStore('relations').getAll()
        gr.onsuccess = () => (out.rels = (gr.result ?? []).map((x) => x.id))
        const gc = tx.objectStore('characters').get(1)
        gc.onsuccess = () => (out.char1 = gc.result ? 1 : 0)
        tx.oncomplete = () => res(out)
      }
    }),
)
ok('档案已从表里移出（进回收站）', after.char1 === 0, JSON.stringify(after))
ok('第 1 章摘掉张三（失效 id 也一并清）', JSON.stringify(after.ch1) === '[]', JSON.stringify(after.ch1))
ok('第 2 章只剩失效 id，一并清成空', JSON.stringify(after.ch2) === '[]', JSON.stringify(after.ch2))
ok('第一卷摘掉张三（失效 id 也清）', JSON.stringify(after.vol) === '[2]', JSON.stringify(after.vol))
ok('关系线一起删掉（不留 ghost）', Array.isArray(after.rels) && after.rels.length === 0, JSON.stringify(after.rels))

ok('页面没有 JS 异常', errors.length === 0, errors.slice(0, 2).join(' | '))

await browser.close()
server.kill()
if (fail.length) {
  console.log(`\n${fail.length} 项失败：`)
  for (const f of fail) console.log(' - ' + f)
  process.exit(1)
}
console.log('\n全绿')
