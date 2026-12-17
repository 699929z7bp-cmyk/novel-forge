/**
 * 【已归档】B1 时期的设定页契约用例（人物 tab、旧搜索框占位符）。
 *
 * B2 结构重做后 DOM 变了——人物搬去 /characters、搜索框占位符改成
 * 「搜索…名称 / 别名 / 定义 / 备注」——这个文件里的选择器不再成立，
 * 门禁已改跑 setting-b2.mjs（结构）+ setting-b3.mjs（索引/校验/审计）。
 * 保留它只为对照「B1 当时验了什么」，不要接回 test:gate。
 *
 * 设定页增强的浏览器契约用例：
 *   1. 势力分区：列表渲染、搜索过滤、类型下拉筛选
 *   2. 人物档案新字段可见（外貌/性格/口头禅/信物/阵营/弧光）
 *   3. 名词表新字段可见（别称/关联/状态/备注）
 * 跑法：先 npm run build，再 node e2e/setting-b1-legacy.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4177)
const BASE = `http://127.0.0.1:${PORT}`
const SHOT_DIR = path.join(root, '.tmp-export')

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

const { chromium } = await import('playwright')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(
  process.execPath,
  [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  { cwd: root, stdio: 'ignore' },
)
const stop = () => { if (!server.killed) server.kill() }
process.on('exit', stop)
for (let i = 0; i < 80; i++) {
  try { if ((await fetch(BASE)).ok) break } catch { await sleep(250) }
}

const fail = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : `  （应为 ${JSON.stringify(expected)}）`}`)
  if (!ok) fail.push(name)
}

const CHROME =
  process.env.PW_CHROME ??
  'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const browser = await chromium.launch({
  headless: true,
  ...(existsSync(CHROME) ? { executablePath: CHROME } : {}),
})
const errors = []
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await ctx.addInitScript(() => {
    localStorage.setItem('nf:sync-token', 's-fake-token')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  })
  await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())

  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))

  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const db = r.result
      const now = Date.now()
      const tx = db.transaction(['projects', 'characters', 'terms', 'factions'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: '设定契约书', genreGroup: '玄幻', subGenres: [], tags: [],
        pitch: '契约用例', channel: '男频免费', targetWords: 200000, chapterWords: 2000, dailyWords: 6000,
        stockWords: 0, startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      tx.objectStore('characters').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '李剑', aliases: ['阿剑'], role: '主角',
        appearance: '青衫长剑', personality: '沉稳', want: '复仇', obstacle: '身世', relationCurve: '—',
        catchphrase: '剑在人在', keepsake: '破剑', faction: '青云宗', arc: '懦弱 → 担当', firstChapter: 1,
        createdAt: now, updatedAt: now,
      })
      tx.objectStore('terms').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '青云宗', type: '势力', aliases: ['青云'],
        definition: '正道宗门', related: '李剑', status: '已登场', note: '东域', firstChapter: 1,
        createdAt: now, updatedAt: now,
      })
      tx.objectStore('factions').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '青云宗', type: '宗门',
        ideology: '剑修一脉', stance: '正道东域', allies: [], enemies: ['魔教'],
        members: '李剑', note: '', revealVolume: null, order: 1, createdAt: now, updatedAt: now,
      })
      tx.oncomplete = res
    }
  }))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)

  // ── 1. 势力分区 ───────────────────────────────────────────────────
  await page.goto(`${BASE}/#/setting?tab=势力`, { waitUntil: 'domcontentloaded' })
  await page.locator('text=青云宗').first().waitFor({ timeout: 10000 })
  const body1 = await page.locator('main, section, .min-h-0').first().innerText()
  check('势力条目名称与类型可见', body1.includes('青云宗') && body1.includes('宗门'), true)

  const search = page.locator('input[placeholder^="搜索…"]')
  check('势力分区出现搜索框', await search.count(), 1)
  await search.fill('剑修')
  await sleep(200)
  check('按理念关键字搜索命中', await page.locator('text=青云宗').count() > 0, true)
  await search.fill('不存在的关键字')
  await sleep(200)
  check('不匹配时列表清空', await page.locator('[role="listbox"] [role="option"]').count(), 0)
  await search.fill('')
  await sleep(200)

  // ── 2. 人物档案：设定页只留入口，字段在人物谱系 ─────────────────
  await page.goto(`${BASE}/#/setting?tab=人物`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('tab', { name: /^人物/ }).click()
  await page.waitForTimeout(400)
  const settingPerson = await page.locator('main').first().innerText()
  check('设定页人物区不再重复建档，给出人物谱系入口', settingPerson.includes('去人物谱系'), true)

  await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
  await page.locator('text=李剑').first().waitFor({ timeout: 10000 })
  const charBody = await page.locator('main').first().innerText()
  for (const label of ['外貌形象', '性格', '口头禅 / 语言习惯', '信物 / 随身物', '所属阵营 / 势力', '人物弧光']) {
    check(`人物字段「${label}」可见`, charBody.includes(label), true)
  }

  // ── 3. 名词表新字段 ───────────────────────────────────────────────
  await page.goto(`${BASE}/#/setting?tab=名词表`, { waitUntil: 'domcontentloaded' })
  await page.locator('text=青云宗').first().waitFor({ timeout: 10000 })
  const termBody = await page.locator('main').first().innerText()
  for (const label of ['别称 / 别名', '关联人物 / 势力', '状态', '备注']) {
    check(`名词字段「${label}」可见`, termBody.includes(label), true)
  }

  // ── 4. 写入契约：改一个字段 → 等防抖 → reload → 还在（P0 回归） ─────
  const nameInput = page.locator('input[aria-labelledby]').first()
  await nameInput.fill('青云宗·改')
  await sleep(900) // 防抖 350ms，留足写入时间
  const dbName = await page.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const tx = r.result.transaction('terms', 'readonly').objectStore('terms').get(1)
      tx.onsuccess = () => res(tx.result?.name ?? null)
    }
  }))
  check('防抖后已写入 IndexedDB', dbName, '青云宗·改')

  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('input[aria-labelledby]').first().waitFor({ timeout: 10000 })
  const afterReload = await page.locator('input[aria-labelledby]').first().inputValue()
  check('刷新后仍是改后的值', afterReload, '青云宗·改')

  // ── 5. 切页不丢字：输入后立刻切走，再回来（P0.5 回归） ─────────────
  const name2 = page.locator('input[aria-labelledby]').first()
  await name2.fill('青云宗·切页')
  await page.getByRole('link', { name: /大纲/ }).first().click()
  await sleep(600)
  await page.goBack()
  await page.locator('input[aria-labelledby]').first().waitFor({ timeout: 10000 })
  check('切页返回后不丢最后 350ms 输入', await page.locator('input[aria-labelledby]').first().inputValue(), '青云宗·切页')

  // ── 6. 保存状态：输入后 350ms 变「已保存 hh:mm」，页头汇总同一句 ─────
  await page.goto(`${BASE}/#/setting?tab=名词表`, { waitUntil: 'domcontentloaded' })
  await page.locator('input[aria-labelledby]').first().waitFor({ timeout: 10000 })
  await page.locator('input[aria-labelledby]').first().fill('青云宗·状态')
  await page.getByText(/已保存 \d{2}:\d{2}/).first().waitFor({ timeout: 5000 })
  check('卡片头出现「已保存 hh:mm」', /已保存 \d{2}:\d{2}/.test(await page.locator('main').first().innerText()), true)
  await page.getByText(/全部已保存 \d{2}:\d{2}/).first().waitFor({ timeout: 5000 })
  check('页头汇总「全部已保存」', true, true)

  // ── 7. 卷次：-1 当没填，1.5 取整成 1 ───────────────────────────────
  const readFactions = () =>
    page.evaluate(
      () =>
        new Promise((res) => {
          const r = indexedDB.open('novel-forge')
          r.onsuccess = () => {
            const q = r.result.transaction('factions', 'readonly').objectStore('factions').getAll()
            q.onsuccess = () => res(q.result)
          }
        }),
    )
  await page.goto(`${BASE}/#/setting?tab=势力`, { waitUntil: 'domcontentloaded' })
  await page.locator('input[type="number"]').first().waitFor({ timeout: 10000 })
  const vol = page.locator('input[type="number"]').first()
  await vol.fill('-1')
  await sleep(700)
  check('卷次 -1 被清成空', await vol.inputValue(), '')
  check('卷次 -1 不落库', (await readFactions())[0].revealVolume, null)
  await vol.fill('1.5')
  await sleep(700)
  check('卷次 1.5 取整为 1', await vol.inputValue(), '1')
  check('卷次 1.5 落库为 1', (await readFactions())[0].revealVolume, 1)

  // ── 8. 删除 → 回收站 → toast 撤销；回收站面板可恢复 ─────────────────
  const factionCount = () =>
    page.evaluate(
      () =>
        new Promise((res) => {
          const r = indexedDB.open('novel-forge')
          r.onsuccess = () => {
            const q = r.result.transaction('factions', 'readonly').objectStore('factions').count()
            q.onsuccess = () => res(q.result)
          }
        }),
    )
  const del = async () => {
    await page.getByRole('button', { name: '删除' }).first().click()
    await page.getByRole('button', { name: /^确认删除/ }).first().click()
    await sleep(400)
  }
  await del()
  check('删除后源表少一条', await factionCount(), 0)
  const undo = page.getByRole('button', { name: '撤销' })
  await undo.waitFor({ timeout: 4000 })
  await undo.click()
  await sleep(600)
  check('toast 撤销后条目回来', await factionCount(), 1)
  check('撤销后名称没丢', (await readFactions())[0].name, '青云宗')

  await del()
  await page.getByRole('button', { name: '回收站', exact: true }).click()
  await page.getByRole('button', { name: '恢复', exact: true }).first().waitFor({ timeout: 4000 })
  check('回收站面板看得到删掉的条目', (await page.locator('main').first().innerText()).includes('青云宗'), true)
  await page.getByRole('button', { name: '恢复', exact: true }).first().click()
  await sleep(700)
  check('回收站恢复后条目回来', await factionCount(), 1)

  // ── 9. 体检 / NextStep 同一口径：两处 5/8 是同一个 5 ────────────────
  const body9 = await page.locator('main').first().innerText()
  const healthNum = body9.match(/设定 (\d)\/8/)
  const nextNum = body9.match(/③ 设定\s*(\d)\/8/)
  check('体检与 NextStep 都报同一个分母 8', [!!healthNum, !!nextNum], [true, true])
  check('体检与 NextStep 数字一致', healthNum?.[1], nextNum?.[1])

  // ── 10. 只读身份：输入锁死、无新增删除、页头有只读条 ────────────────
  await page.evaluate(() => localStorage.setItem('nf:active-role', '只读'))
  await page.goto(`${BASE}/#/setting?tab=名词表`, { waitUntil: 'domcontentloaded' })
  // 同文档改 hash 不会重挂组件，身份是初始化时读的，必须整页刷新
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByText('当前身份「只读」只能查看', { exact: false }).waitFor({ timeout: 8000 })
  check('只读身份提示可见', true, true)
  check('只读下输入框全部 disabled', await page.locator('main input:disabled').count() > 0, true)
  check('只读下没有删除按钮', await page.getByRole('button', { name: '删除' }).count(), 0)
  check('只读下没有新增按钮', await page.getByRole('button', { name: /加一个名词/ }).count(), 0)
  // 只读期间库不该被写：直接比对一次时间戳
  const beforeRows = await page.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => {
          const q = r.result.transaction('terms', 'readonly').objectStore('terms').getAll()
          q.onsuccess = () => res(q.result.map((x) => x.updatedAt))
        }
      }),
  )
  await page.reload({ waitUntil: 'domcontentloaded' })
  await sleep(400)
  const afterRows = await page.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => {
          const q = r.result.transaction('terms', 'readonly').objectStore('terms').getAll()
          q.onsuccess = () => res(q.result.map((x) => x.updatedAt))
        }
      }),
  )
  check('只读刷新不改库', afterRows, beforeRows)
  await page.evaluate(() => localStorage.removeItem('nf:active-role'))

  mkdirSync(SHOT_DIR, { recursive: true })
  await page.screenshot({ path: path.join(SHOT_DIR, 'e2e-setting.png') })
  check('全程无页面异常', errors, [])
} finally {
  await browser.close()
  stop()
}

if (fail.length) {
  console.error(`\n${fail.length} 项失败：${fail.join('、')}`)
  process.exit(1)
}
console.log('\n全部通过')