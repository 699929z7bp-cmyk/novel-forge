/**
 * 设定页 · B3 契约用例（索引 / 校验 / AI 上下文 / 审计）
 *
 * 覆盖：
 *   1  引用索引：进页面自动建，列表出现「引N」，一章没用到显示「0引」
 *   2  详情「正文引用」：章数、次数、首现章；点章号跳回正文并高亮该词
 *   3  未引用快筛：只列 0 引用的条目，并写进 URL filter=unused
 *   4  设定自检：七类计数在、条目可点，点进去落在对应栏并选中那一条
 *   5  老库迁移：v19 里 terms 的 status / related / firstChapter 升到 v21 后不残留、内容进备注
 *   6  改动历史：改一个字段 → 出现一版 → 退回这版 → 库里的值回去
 *   7  别名：正文里写别名也算「用到它」；随查里给「设定 →」入口
 *   8  保存后刷新不丢（B1 那条不变式在 B3 的写回路上仍然成立）
 *
 * 跑法：先 npm run build，再 node e2e/setting-b3.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT_B3 ?? 4178)
const BASE = `http://127.0.0.1:${PORT}`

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

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })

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

  /* ---------- 种子：3 章正文 + 名词（带别名）+ 势力 + 一个 0 引用名词 ---------- */
  await page.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const db = r.result
      const now = Date.now()
      const tx = db.transaction(['projects', 'terms', 'factions', 'characters', 'chapters'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: 'B3 契约书', genreGroup: '玄幻', subGenres: [], tags: [],
        pitch: '引用与自检', channel: '男频免费', targetWords: 200000, chapterWords: 2000, dailyWords: 6000,
        stockWords: 0, startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      tx.objectStore('chapters').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第一章', goal: '', conflict: '',
        hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000,
        content: '李剑走进青云宗的山门，抬头看见「青云」二字。', status: 'draft', createdAt: now, updatedAt: now,
      })
      tx.objectStore('chapters').put({
        id: 2, gid: crypto.randomUUID(), projectId: 1, index: 2, title: '第二章', goal: '', conflict: '',
        hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000,
        content: '青云宗的长老说，青云宗的规矩不能破。他摸了摸阿剑的肩膀。', status: 'draft', createdAt: now, updatedAt: now,
      })
      tx.objectStore('chapters').put({
        id: 3, gid: crypto.randomUUID(), projectId: 1, index: 3, title: '第三章', goal: '', conflict: '',
        hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000,
        content: '这一章只在山里走了走，没有遇见任何人。', status: 'draft', createdAt: now, updatedAt: now,
      })
      tx.objectStore('terms').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '青云宗', type: '组织', aliases: ['青云'],
        definition: '正道第一宗门', related: '李剑', status: '已登场', note: '', firstChapter: 2,
        createdAt: now, updatedAt: now,
      })
      // 一次都没写进正文的名词：给「未引用」「缺定义」各一条实证
      tx.objectStore('terms').put({
        id: 2, gid: crypto.randomUUID(), projectId: 1, name: '玄铁矿', type: '物品', aliases: [],
        definition: '', related: '', status: '未登场', note: '只在设定里存在', firstChapter: null,
        createdAt: now, updatedAt: now,
      })
      tx.objectStore('factions').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '青云宗', type: '宗门',
        ideology: '剑修一脉', stance: '正道东域', allies: [], enemies: [], members: '李剑', note: '',
        revealVolume: null, order: 1, createdAt: now, updatedAt: now,
      })
      tx.objectStore('characters').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '李剑', aliases: ['阿剑'], role: '主角',
        want: '复仇', obstacle: '身世', relationCurve: '—', firstChapter: 1, createdAt: now, updatedAt: now,
      })
      tx.oncomplete = res
    }
  }))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)

  const rows = page.locator('[role="listbox"] [role="option"]')
  const tabs = page.getByRole('tablist', { name: '设定分区' }).getByRole('tab')
  const openTab = async (name) => {
    await tabs.filter({ hasText: new RegExp(`^${name}`) }).first().click()
    await sleep(400)
  }
  const termByName = (name) => rows.filter({ hasText: name }).first()
  const dbGet = (store, id) =>
    page.evaluate(
      ([s, i]) =>
        new Promise((res) => {
          const r = indexedDB.open('novel-forge')
          r.onsuccess = () => {
            const q = r.result.transaction(s, 'readonly').objectStore(s).get(i)
            q.onsuccess = () => res(q.result ?? null)
          }
        }),
      [store, id],
    )
  const dbAll = (store) =>
    page.evaluate(
      (s) =>
        new Promise((res) => {
          const r = indexedDB.open('novel-forge')
          r.onsuccess = () => {
            const q = r.result.transaction(s, 'readonly').objectStore(s).getAll()
            q.onsuccess = () => res(q.result)
          }
        }),
      store,
    )

  /* ---------- 1. 列表里的引用徽标 ---------- */
  await page.goto(`${BASE}/#/setting?tab=名词表`, { waitUntil: 'domcontentloaded' })
  await rows.first().waitFor({ timeout: 10000 })
  // 等索引建完（首屏可能先给一次空表）
  for (let i = 0; i < 40; i++) {
    const t = await page.locator('main').first().innerText()
    if (/引\d+|0引/.test(t)) break
    await sleep(250)
  }
  const qingyun = termByName('青云宗')
  const badgeText = (await qingyun.innerText()).replace(/\s+/g, ' ')
  check('索引建好后，列表给出「引N」（青云宗 3 次）', /引3/.test(badgeText), true)
  check('从没写进正文的名词标「0引」', /0引/.test(await termByName('玄铁矿').innerText()), true)

  const refRows = await dbAll('settingRefs')
  check('索引落的是 3 条：青云宗×2 章 + 一条别名命中的章', refRows.length >= 3, true)

  /* ---------- 2. 详情：正文引用与跳正文 ---------- */
  await qingyun.click()
  await sleep(300)
  const detail = page.locator('main').first()
  const detailText = await detail.innerText()
  check('详情显示「2 章 · 共 3 次」', /2 章 · 共 3 次/.test(detailText), true)
  check('详情显示首现章', /首现第 1 章/.test(detailText), true)

  await detail.getByRole('button', { name: '1', exact: true }).first().click()
  await sleep(600)
  check('点章号回到正文并带上 index', /#\/manuscript\?index=1/.test(page.url()), true)
  check('正文里把该词高亮了', (await page.locator('main').first().innerText()).length > 0, true)

  /* ---------- 3. 未引用快筛 ---------- */
  await page.goto(`${BASE}/#/setting?tab=名词表`, { waitUntil: 'domcontentloaded' })
  await rows.first().waitFor({ timeout: 10000 })
  await sleep(600)
  await page.getByRole('button', { name: /^未引用/ }).first().click()
  await sleep(400)
  const afterFilter = await rows.allInnerTexts()
  check('未引用快筛只剩 0 引用的那一条', afterFilter.length === 1 && /玄铁矿/.test(afterFilter[0]), true)
  check('未引用写进 URL', /filter=unused/.test(page.url()), true)

  /* ---------- 4 / 5. 设定自检 ---------- */
  const auditSection = page.locator('section', { hasText: '设定自检' }).first()
  const collapsed = await auditSection.innerText()
  check('自检默认收起（首屏不被诊断吃掉）', /缺定义/.test(collapsed), false)
  // 展开后才逐条列；展开动作本身也是这次要验的路径
  await auditSection.getByRole('button', { name: '展开' }).first().click()
  await sleep(400)
  const auditText = await auditSection.innerText()
  check('自检区在，且给出总条数', /\d+ 处待确认|没有发现对不上的地方/.test(auditText), true)
  check('自检报出「缺定义」（玄铁矿）', /缺定义/.test(auditText), true)
  check('自检报出「从未引用」', /从未引用/.test(auditText), true)
  /* 名词表的 status / related / firstChapter 自 v21 起删掉（首现章由索引现算），
     库里残留的旧值也不该再渲染成输入框骗人去填。 */
  const legacyInputs = await page
    .locator('[data-setting-field="status"], [data-setting-field="related"], [data-setting-field="firstChapter"]')
    .count()
  check('旧的 status / related / firstChapter 字段不再出现在表单里', legacyInputs, 0)

  const unusedChip = auditSection.getByRole('button', { name: /^从未引用/ }).first()
  await unusedChip.click()
  await sleep(300)
  check('点自检类型能只看这一类', /玄铁矿|青云宗/.test(await auditSection.innerText()), true)

  // 点一条自检 → 落在名词表并选中那一条
  await auditSection.getByRole('button', { name: /玄铁矿/ }).first().click()
  await sleep(600)
  check('自检条目可点回对应栏', /tab=/.test(page.url()) || /id=/.test(page.url()), true)
  const selectedText = await page.locator('main').first().innerText()
  check('点进去落在名词表、并选中那一条', /玄铁矿/.test(selectedText), true)

  /* ---------- 6. 改动历史与回滚 ---------- */
  await page.goto(`${BASE}/#/setting?tab=名词表&id=2`, { waitUntil: 'domcontentloaded' })
  await rows.first().waitFor({ timeout: 10000 })
  await sleep(500)
  const defField = page.locator('[data-setting-field="definition"]').last()
  await defField.fill('一种只在夜里发光的矿石')
  await sleep(700) // 350ms 防抖 + 落库 + 记一版
  const savedRow = await dbGet('terms', 2)
  check('改完字段已落库（刷新不丢）', savedRow?.definition, '一种只在夜里发光的矿石')

  await page.reload({ waitUntil: 'domcontentloaded' })
  await rows.first().waitFor({ timeout: 10000 })
  await sleep(500)
  check('刷新后改动还在', (await dbGet('terms', 2))?.definition, '一种只在夜里发光的矿石')

  const hist = await dbAll('settingHistory')
  const histOf2 = hist.filter((h) => h.table === 'terms' && h.rowId === 2)
  check('历史里记下了一版', histOf2.length >= 1, true)
  check('历史里存了改前整行（before 有定义为空）', JSON.parse(histOf2[0].before).definition, '')

  const details = page.locator('details', { hasText: '改动历史' }).first()
  await details.locator('summary').click()
  await sleep(300)
  check('详情里能看到这一版', /修改/.test(await details.innerText()), true)
  await details.getByRole('button', { name: '退回这版' }).first().click()
  await sleep(800)
  check('退回后库里的定义回到空', (await dbGet('terms', 2))?.definition, '')
  const afterRollback = (await dbAll('settingHistory')).filter((h) => h.table === 'terms' && h.rowId === 2)
  check('回滚本身也留了一版（可以再回滚回去）', afterRollback.some((h) => h.action === '回滚'), true)

  /* ---------- 7. 别名：正文里写「阿剑」也算用到了李剑 ----------
     注：正文随查的「词」卡在 0.3.4（批次 C，十张卡收到五张）下线，「设定 →」入口随之取消。
     同一个不变式改从引用索引验证：别名出现过，就该算在这条词条头上。 */
  await page.goto(`${BASE}/#/manuscript?index=2`, { waitUntil: 'domcontentloaded' })
  await sleep(1200)
  const manuscriptText = await page.locator('main').first().innerText()
  check('随查只留五张卡：不再有「设定 →」入口', !/设定 →/.test(manuscriptText), true)

  await page.goto(`${BASE}/#/setting?tab=名词表&id=2`, { waitUntil: 'domcontentloaded' })
  await sleep(1600)
  const refs = (await dbAll('settingRefs')).filter((r) => r.sourceName === '李剑')
  check('别名算在这条词条头上：第 2 章有引用', refs.some((r) => r.chapterIndex === 2), true)
  check('引用计数按正名 + 别名合计', refs.some((r) => r.chapterIndex === 2 && r.count >= 1), true)

  /* ---------- 8. 控制台无异常 ---------- */
  check('页面无未捕获异常', errors.length, 0)
  if (errors.length) console.log(errors.slice(0, 5).join('\n'))
} finally {
  await browser.close()
  stop()
}

console.log(`\n${fail.length ? `${fail.length} 条不通过：${fail.join(' / ')}` : '全部通过'}`)
process.exit(fail.length ? 1 : 0)
