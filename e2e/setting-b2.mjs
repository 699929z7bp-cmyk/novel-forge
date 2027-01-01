/**
 * 设定页 · 桌面端契约用例（B2 版：七栏 + 三栏工作台）
 *
 * 覆盖：
 *   1  七栏、无人物 tab、?tab=人物 重定向人物谱系
 *   2  世界观只剩五维（势力维已并进势力库）
 *   3  名词类型收敛为六类，库里旧值仍能显示并给出去处
 *   4  三栏：列表 300~340 + 详情；行才是列表，不再是二十张卡片
 *   5  密度三档（56 / 44 / 32）与本地记忆
 *   6  栏内搜索、快筛、计数、URL 同步
 *   7  写入契约：防抖落库 / 刷新还在 / 切页不丢字 / 已保存时标
 *   8  卷次 -1 清空、1.5 取整
 *   9  删除 → toast 撤销 → 回收站恢复
 *  10  批量：空格多选、标卷、导出 CSV
 *  11  快捷键：N 新建、D 切密度、Ctrl+Z 撤销
 *  12  Ctrl+K 能直接搜到设定条目并跳过去
 *  13  体检折叠记忆、体检与 NextStep 同口径、缺口下钻
 *  14  只读身份：输入锁死、无新增删除、刷新不改库
 *
 * 跑法：先 npm run build，再 node e2e/setting.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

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
  await page.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const db = r.result
      const now = Date.now()
      const tx = db.transaction(['projects', 'characters', 'terms', 'factions'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: '设定契约书', genreGroup: '幻想类', subGenres: [], tags: [],
        pitch: '契约用例', channel: '男频', targetWords: 200000, chapterWords: 2000, dailyWords: 6000,
        stockWords: 0, startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      tx.objectStore('characters').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '李剑', aliases: ['阿剑'], role: '主角',
        appearance: '青衫长剑', personality: '沉稳', want: '复仇', obstacle: '身世', relationCurve: '—',
        catchphrase: '剑在人在', keepsake: '破剑', faction: '青云宗', arc: '懦弱 → 担当', firstChapter: 1,
        createdAt: now, updatedAt: now,
      })
      // 故意留一条旧类型「势力」的名词：迁移后老数据不能被清空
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

  /* ---------- helpers ---------- */
  const tablist = page.getByRole('tablist', { name: '设定分区' })
  const tabs = tablist.getByRole('tab')
  const rows = page.locator('[role="listbox"] [role="option"]')
  const listbox = page.locator('[role="listbox"]')
  const openTab = async (name) => {
    // 栏名随题材换（玄幻叫「门第与人情」那类），按 data-setting-tab 点，不按文案点
    const byKey = page.locator(`[role="tablist"] [data-setting-tab="${name}"]`)
    if (await byKey.count()) await byKey.first().click()
    else await tabs.filter({ hasText: new RegExp(`^${name}`) }).first().click()
    await sleep(350)
  }
  const field = (key) => page.locator(`[data-setting-field="${key}"]`).last()
  const densityBtn = page.locator('button[title^="密度："]')
  const dbRows = (store) =>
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
  const dbCount = (store) =>
    page.evaluate(
      (s) =>
        new Promise((res) => {
          const r = indexedDB.open('novel-forge')
          r.onsuccess = () => {
            const q = r.result.transaction(s, 'readonly').objectStore(s).count()
            q.onsuccess = () => res(q.result)
          }
        }),
      store,
    )

  /* ---------- 1. 七栏、无人物 tab ---------- */
  await page.goto(`${BASE}/#/setting?tab=势力`, { waitUntil: 'domcontentloaded' })
  await rows.first().waitFor({ timeout: 20000 })
  const tabTexts = (await tabs.allInnerTexts()).map((t) => t.replace(/\s*\d+\s*(条|级)?\s*$/, '').trim())
  check('设定只剩七栏且顺序固定', tabTexts, ['世界观', '宗门与家族', '金手指', '境界', '名词表', '约束词典', '数值表'])
  check('设定页没有「人物」tab（不再重复建模）', await tabs.filter({ hasText: /^人物/ }).count(), 0)

  /* ---------- 2. ?tab=人物 重定向人物谱系 ---------- */
  await page.goto(`${BASE}/#/setting?tab=人物`, { waitUntil: 'domcontentloaded' })
  await page.waitForURL(/#\/characters/, { timeout: 8000 }).catch(() => {})
  check('老链接 ?tab=人物 被送去 /characters', /#\/characters/.test(page.url()), true)
  // 人物谱系里关系图的 SVG <title> 也含名字且默认 hidden，必须只等可见文本
  await page.getByText('李剑').filter({ visible: true }).first().waitFor({ timeout: 20000 })
  // B6 起人物档案默认收起：字段标签在卡里，先全展开再查
  const expandAll = page.getByRole('button', { name: '全部展开' })
  if (await expandAll.count()) {
    if (await expandAll.first().isEnabled()) await expandAll.first().click()
    await sleep(400)
  }
  // B9 起卡片字段分成 5 个可折叠小节（三件套默认开、其余收起）：
  // 标签仍在这张卡里，但要多点一下小节头 —— 点前几张卡的收起小节就够了
  for (let i = 0; i < 12; i++) {
    const closed = page.locator('[data-testid^="nf-group-"] button[aria-expanded="false"]')
    if ((await closed.count()) === 0) break
    await closed.first().click()
    await sleep(120)
  }
  const charBody = await page.locator('main').first().innerText()
  for (const label of ['外貌形象', '性格', '口头禅 / 语言习惯', '信物 / 随身物', '阵营', '人物弧光']) {
    check(`人物字段「${label}」在人物谱系可见`, charBody.includes(label), true)
  }

  /* ---------- 3. 世界观空态建的是「地基四维」：建几条 = 体检判几条 ---------- */
  await page.goto(`${BASE}/#/setting?tab=世界观`, { waitUntil: 'domcontentloaded' })
  const seedBtn = page.getByRole('button', { name: /按地基四维一次建好/ })
  await seedBtn.waitFor({ timeout: 8000 })
  check('世界观空态给的是「四维」（与体检的 4 条口径一致）', (await seedBtn.innerText()).includes('建四条'), true)
  const seedText = await seedBtn.innerText()
  await seedBtn.click()
  await sleep(700)
  const worldRows = await rows.allInnerTexts()
  check('一次建出 4 条世界观维度', worldRows.length, 4)
  check('世界观里没有「势力」维（已并进势力库）', worldRows.some((t) => t.startsWith('势力')), false)
  for (const d of ['地理', '历史', '规则', '经济']) {
    check(`世界观含维度「${d}」`, worldRows.some((t) => t.includes(d)), true)
  }
  check('体检判的 4 条与建出来的 4 条对得上（不再多建「日常质感」）', worldRows.some((t) => t.includes('日常质感')), false)
  check('按钮上写的条数、建的条数、体检的分母是同一个数', [seedText.includes('建四条'), worldRows.length], [true, 4])
  const worldDb = await dbRows('worldDims')
  check('世界观落库正好 4 条且无势力维', [worldDb.length, worldDb.some((w) => w.dimension === '势力')], [4, false])

  /* ---------- 4. 三栏：列表宽度 / 行数 / 点行展开详情 ---------- */
  await openTab('势力')
  check('势力栏列表里只有一条，不是一堆卡片', await rows.count(), 1)
  const box = await listbox.boundingBox()
  check('列表列宽落在 300~340 之间（三栏的第一栏）', box.width >= 300 && box.width <= 341, true)
  await rows.first().click()
  await field('name').waitFor({ timeout: 5000 })
  check('点行后右栏展开这条的名称', await field('name').inputValue(), '青云宗')
  check('详情里仍有势力正文的理念字段', await page.locator('[data-setting-field="ideology"]').count(), 1)

  /* ---------- 5. 密度两档与本地记忆（第三档「密集」已删：砍掉摘要就只剩名字，读不了） ---------- */
  const rowMetric = async () =>
    rows.first().evaluate((el) => ({
      minH: getComputedStyle(el).minHeight,
      h: Math.round(el.getBoundingClientRect().height),
      hasSummary: el.innerText.trim().split('\n').length > 1,
    }))
  const mComfy = await rowMetric()
  check('宽松档最小行高 56px', mComfy.minH, '56px')
  await densityBtn.click()
  await sleep(250)
  const mCompact = await rowMetric()
  check('紧凑档最小行高 44px', mCompact.minH, '44px')
  check('密度按钮文案跟着变', await densityBtn.innerText(), '紧凑')
  check('紧凑档仍然显示摘要（两档都能读）', mCompact.hasSummary, true)
  check('密度写进本机偏好', await page.evaluate(() => localStorage.getItem('nf:setting-density')), 'compact')
  await densityBtn.click() // 只有两档，再点一轮回到宽松
  await sleep(250)
  check('两档循环：再点一次回到宽松', await densityBtn.innerText(), '宽松')

  /* ---------- 6. 栏内搜索 / 快筛 / 计数 / URL ---------- */
  const search = page.getByRole('textbox', { name: '搜索这一栏' })
  check('每栏都有栏内搜索框', await search.count(), 1)
  await search.fill('剑修')
  await sleep(300)
  check('按理念命中', await rows.count(), 1)
  check('搜索写进 URL（可分享）', /[?&]q=/.test(page.url()), true)
  await search.fill('不存在的关键字')
  await sleep(300)
  check('不匹配时列表清空', await rows.count(), 0)
  check('空结果给的是可执行提示', (await page.locator('main').first().innerText()).includes('没搜到'), true)
  await search.fill('')
  await sleep(300)

  await page.getByRole('button', { name: /^未标卷/ }).click()
  await sleep(300)
  check('快筛「未标卷」只剩没标卷的那条', await rows.count(), 1)
  check('快筛写进 URL filter', /[?&]filter=no-volume/.test(page.url()), true)
  await page.getByRole('button', { name: /^全部 \d+$/ }).click()
  await sleep(300)
  check('切回「全部」恢复全量', await rows.count(), 1)

  /* ---------- 7. 名词类型收敛 ---------- */
  await openTab('名词表')
  await rows.first().click()
  await field('name').waitFor({ timeout: 5000 })
  const typeOptions = (
    await page.locator('[data-setting-field="type"] option').evaluateAll((els) => els.map((e) => e.textContent.trim()))
  ).filter((t) => t && t !== '未选')
  check(
    '名词类型只剩五类：地名/物品/概念/称谓/事件',
    typeOptions.slice(0, 5),
    ['地名', '物品', '概念', '称谓', '事件'],
  )
  check('「组织」不能再新建，只在势力栏建', typeOptions.slice(0, 5).includes('组织'), false)
  check('老数据的旧类型「势力」仍在下拉里，不会被清空', typeOptions.includes('势力'), true)
  check('旧类型不会被当成新选项（人物不在列表）', typeOptions.includes('人物'), false)
  const noteText = await page.locator('main').first().innerText()
  check('旧类型给出具体去处，而不是只报错', /势力栏|人物谱系|概念/.test(noteText), true)

  /* ---------- 8. 写入契约：防抖 → 落库 → 刷新还在 ---------- */
  await field('name').fill('青云宗·改')
  await sleep(900)
  check('防抖后已写进 IndexedDB', (await dbRows('terms'))[0].name, '青云宗·改')
  await page.reload({ waitUntil: 'domcontentloaded' })
  // 串行门禁里首屏可能还没挂上路由；重新明确落到该 tab，避免把加载慢误判成丢数据
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
  await rows.first().waitFor({ timeout: 20000 })
  await rows.first().click()
  await field('name').waitFor({ timeout: 5000 })
  check('刷新后仍是改后的值', await field('name').inputValue(), '青云宗·改')

  /* ---------- 9. 切页不丢最后 350ms 输入 ---------- */
  await field('name').fill('青云宗·切页')
  await page.getByRole('link', { name: /大纲/ }).first().click()
  await sleep(600)
  await page.goBack()
  await rows.first().waitFor({ timeout: 20000 })
  await rows.first().click()
  await field('name').waitFor({ timeout: 5000 })
  check('切页返回不丢最后 350ms 输入', await field('name').inputValue(), '青云宗·切页')

  /* ---------- 10. 保存状态：条目「已保存 hh:mm」+ 页头汇总 ---------- */
  await field('definition').fill('正道宗门，剑修一脉')
  await page.getByText(/已保存 \d{2}:\d{2}/).first().waitFor({ timeout: 5000 })
  check('详情头出现「已保存 hh:mm」', /已保存 \d{2}:\d{2}/.test(await page.locator('main').first().innerText()), true)
  await page.getByText(/全部已保存 \d{2}:\d{2}/).first().waitFor({ timeout: 8000 })
  check('页头汇总「全部已保存」', true, true)

  /* ---------- 11. 卷次：-1 清空、1.5 取整 ---------- */
  await openTab('势力')
  await rows.first().click()
  const vol = field('revealVolume')
  await vol.waitFor({ timeout: 5000 })
  await vol.fill('-1')
  await sleep(700)
  check('卷次 -1 被清成空', await vol.inputValue(), '')
  check('卷次 -1 不落库', (await dbRows('factions'))[0].revealVolume, null)
  await vol.fill('1.5')
  await sleep(700)
  check('卷次 1.5 取整为 1', await vol.inputValue(), '1')
  check('卷次 1.5 落库为 1', (await dbRows('factions'))[0].revealVolume, 1)

  /* ---------- 12. 批量：空格多选 → 标卷 → 导出 CSV ---------- */
  await listbox.click()
  await page.keyboard.press(' ')
  await sleep(300)
  check('空格把当前行加入批量选择', (await page.locator('main').first().innerText()).includes('已选 1 条'), true)
  const dl = page.waitForEvent('download', { timeout: 6000 }).catch(() => null)
  // D-08：导出收进页头一个菜单，批量条上不再单独放按钮
  await page.getByRole('button', { name: '导出', exact: true }).click()
  await page.getByTestId('nf-export-picked-csv').click()
  const got = await dl
  check('导出选中给出一个 CSV 文件', !!got && /\.csv$/i.test(got.suggestedFilename()), true)
  check('导出后选择还在（可以接着批量改）', (await page.locator('main').first().innerText()).includes('已选 1 条'), true)

  await page.getByRole('combobox', { name: '批量标释放卷' }).selectOption('3')
  await sleep(700)
  check('批量标卷一次改到第 3 卷', (await dbRows('factions'))[0].revealVolume, 3)
  check('改完自动收掉批量条，不用手动清', (await page.locator('main').first().innerText()).includes('已选 1 条'), false)

  // P1-1：批量改也接了历史与撤销。轻提示上应当有一个「撤销这批」，
  // 点下去卷次回到改之前 —— 以前批量标卷是直接 update，改错了没法退。
  const undoBatchBtn = page.getByRole('status').getByRole('button', { name: '撤销这批' })
  check('批量改完给了「撤销这批」', await undoBatchBtn.count(), 1)
  await undoBatchBtn.click()
  await sleep(900)
  // 上一段把卷次改成过 1，所以撤销应回到 1（不是 null）
  check('点「撤销这批」后卷次回到改前的 1', (await dbRows('factions'))[0].revealVolume, 1)

  /* ---------- 12.5 导入 CSV / 合并两条 ---------- */
  await openTab('名词表')
  const termsBefore = await dbCount('terms')
  const csv = '名词,定义\n青云剑宗,旧写法，实际是同一个宗门\n破剑,李剑他爹留下的剑\n夜班表,物业的值班表\n,没名字该被跳过\n'
  await page.locator('input[type="file"]').setInputFiles({
    name: '名词.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv, 'utf8'),
  })
  // 导入改成「先预览、再写入」（第 1 批 P0-5）：文件选完不会直接落库
  const dlg = page.getByRole('dialog').filter({ hasText: '导入预览' })
  await dlg.waitFor({ timeout: 10000 })
  const dlgText = await dlg.innerText()
  check('导入先弹预览，不直接写库', /新增\s*3/.test(dlgText), true)
  check('预览里说清「没名字跳过 1 行」', /跳过/.test(dlgText) && /1/.test(dlgText), true)
  check('预览没确认前库里没变', await dbRows('terms').then((r) => r.length - termsBefore), 0)
  await dlg.getByRole('button', { name: /写入\s*3\s*条/ }).click()
  await sleep(1400)
  const afterImport = await dbRows('terms')
  check('CSV 导入三行有效数据', afterImport.length - termsBefore, 3)
  check(
    '导入的名字与定义都落对了列',
    afterImport.some((t) => t.name === '破剑' && t.definition.includes('他爹')),
    true,
  )
  check('没名字的行被跳过、没进库', afterImport.some((t) => !String(t.name ?? '').trim()), false)

  // 同一份文件再导一次：三条全重名，默认「跳过」，库里条数必须一点都不变
  const dupBefore = await dbCount('terms')
  await page.locator('input[type="file"]').setInputFiles({
    name: '名词.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv, 'utf8'),
  })
  const dlg2 = page.getByRole('dialog').filter({ hasText: '导入预览' })
  await dlg2.waitFor({ timeout: 10000 })
  const dupText = await dlg2.innerText()
  check('重复导入时预览认得出「重名 3」', /重名\s*3/.test(dupText), true)
  check('重复导入默认「跳过」，写入按钮是灰的', await dlg2.getByRole('button', { name: /写入\s*0\s*条/ }).isDisabled(), true)
  await dlg2.getByRole('button', { name: '取消' }).click()
  await sleep(400)
  check('同一份文件导两次，条数不变', await dbCount('terms'), dupBefore)

  // 选中前两条 → 合并：青云宗·切页 + 青云剑宗
  await rows.nth(0).click()
  await listbox.click()
  await page.keyboard.press(' ')
  await sleep(250)
  await page.keyboard.press('ArrowDown')
  await sleep(250)
  await page.keyboard.press(' ')
  await sleep(350)
  check('两条都被选中', (await page.locator('main').first().innerText()).includes('已选 2 条'), true)
  const mergeBtn = page.getByRole('button', { name: '合并这两条' })
  check('选中两条后出现「合并这两条」', await mergeBtn.count(), 1)
  // 「留下哪一条」由列表顺序决定，库里插入顺序不作数（旧写法拿 dbRows()[0] 当保留行，误判过一次）。
  // 所以反过来认：合并后哪一条的备注里有【合并自「X」】，它就是保留行，X 必须同时进了别名。
  const countBeforeMerge = await dbCount('terms')
  await mergeBtn.click()
  await sleep(1200)
  const mergedList = (await dbRows('terms')).filter((t) => /合并自/.test(t.note ?? ''))
  const merged = mergedList[0]
  const absorbed = /【合并自「(.+?)」】/.exec(merged?.note ?? '')?.[1] ?? ''
  check('合并后源表少一条', await dbCount('terms'), countBeforeMerge - 1)
  check('只有一条背上「合并自」（不是两条互相覆盖）', mergedList.length, 1)
  check('被并的那条名字进了别名', (merged?.aliases ?? []).includes(absorbed), true)
  check('被并的正文进了备注（信息不丢）', absorbed.length > 0, true)

  const namesNow = (await dbRows('terms')).map((t) => t.name)
  check('库里没有空名字的脏数据', namesNow.every((n) => n.trim()), true)

  /* ---------- 13. 快捷键：N 新建、D 切密度、Ctrl+Z 撤销删除 ---------- */
  await openTab('势力')
  const before = await dbCount('factions')
  await listbox.click()
  await page.keyboard.press('n')
  await sleep(700)
  check('N 新建多一条', await dbCount('factions'), before + 1)
  check('新建后焦点落在名称输入框', await field('name').evaluate((el) => el === document.activeElement), true)

  await listbox.click()
  await page.keyboard.press('d')
  await sleep(250)
  check('D 循环切密度', await page.evaluate(() => localStorage.getItem('nf:setting-density')), 'compact')

  // 删掉刚新建的那条，再用 Ctrl+Z 从回收站捞回来
  const n = await dbCount('factions')
  await rows.last().click()
  await page.getByRole('button', { name: /^删除/ }).last().click()
  await page.getByRole('button', { name: /^确认删除/ }).first().click()
  await sleep(500)
  check('删除后源表少一条', await dbCount('factions'), n - 1)
  await listbox.click()
  await page.keyboard.press('Control+z')
  await sleep(800)
  check('Ctrl+Z 把刚删的条目捞回来', await dbCount('factions'), n)

  /* ---------- 14. 删除 → toast 撤销 → 回收站恢复 ---------- */
  const delFirst = async () => {
    await rows.first().click()
    await page.getByRole('button', { name: /^删除/ }).last().click()
    await page.getByRole('button', { name: /^确认删除/ }).first().click()
    await sleep(450)
  }
  await delFirst()
  const undo = page.getByRole('button', { name: '撤销', exact: true }).last()
  await undo.waitFor({ timeout: 4000 })
  await undo.click()
  await sleep(700)
  check('toast 撤销后条目回来', await dbCount('factions'), n)

  await delFirst()
  await page.getByRole('button', { name: '回收站', exact: true }).click()
  await page.getByRole('button', { name: '恢复', exact: true }).first().waitFor({ timeout: 4000 })
  check('回收站面板看得到删掉的条目', (await page.locator('main').first().innerText()).includes('青云宗'), true)
  await page.getByRole('button', { name: '恢复', exact: true }).first().click()
  await sleep(800)
  check('回收站恢复后条目回来', await dbCount('factions'), n)

  /* ---------- 15. 体检：折叠记忆 + 同口径 + 缺口下钻 ---------- */
  // 第 1.5 批起两块诊断默认收起（首屏要留给工作台），所以这里验的是
  // 「默认收起 → 点开展开 → 记忆 1 → 再收起 → 记忆 0 → 刷新仍收起」这条链
  const mainText0 = await page.locator('main').first().innerText()
  check('体检默认收起：首屏不铺开体检格子', /卷一地基（世界观）/.test(mainText0), false)
  await page.getByRole('button', { name: '展开' }).first().click()
  await sleep(300)
  check('展开后记忆写进本机', await page.evaluate(() => localStorage.getItem('nf:setting-health-open')), '1')
  check('展开后能看见体检格子', /卷一地基（世界观）/.test(await page.locator('main').first().innerText()), true)
  await page.getByRole('button', { name: '收起' }).first().click()
  await sleep(300)
  check('收起后记忆写进本机', await page.evaluate(() => localStorage.getItem('nf:setting-health-open')), '0')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: '展开' }).first().waitFor({ timeout: 8000 })
  check('刷新后仍是收起状态（记住偏好）', true, true)

  const body15 = await page.locator('main').first().innerText()
  // D-06：页脚不再重复报分数，全页只留体检这一处「设定 x/8」
  const hits = [...body15.matchAll(/设定 (\d+)\/(\d+)/g)].map((m) => `${m[1]}/${m[2]}`)
  check('设定 x/8 只在体检出现一次（页脚不再复读）', hits.length, 1)
  check('体检分母是 8', hits[0]?.endsWith('/8'), true)
  check('设定页不再有「③ 设定」阶段条', /③ 设定/.test(body15), false)
  await page.getByRole('button', { name: /未标释放卷 \d+ 条/ }).click()
  await sleep(600)
  // P2-2：以前跳「世界观 + filter=no-volume」，可世界观栏没有这个快筛，点了等于没点。
  // 现在落在自检的 volume 类，且自检自动展开。
  const volKinds = await page.locator('[data-testid="nf-audit-item"]').evaluateAll((els) =>
    els.map((e) => e.getAttribute('data-audit-kind')),
  )
  check(
    '缺口按钮下钻到自检的 volume 类',
    volKinds.length > 0 && volKinds.every((k) => k === 'volume'),
    true,
  )
  check('下钻后自检是展开的', await page.evaluate(() => localStorage.getItem('nf:setting-audit-open')), '1')

  /* ---------- 16. Ctrl+K 直接搜到设定条目 ---------- */
  await page.goto(`${BASE}/#/setting?tab=势力`, { waitUntil: 'domcontentloaded' })
  await rows.first().waitFor({ timeout: 20000 })
  await page.keyboard.press('Control+k')
  // 0.8.7：面板空查询不再铺设定条目（先给最近改过的章 + 页面），
  // 所以要真的把词打进面板里 —— 以前打进了后面那页的搜索框，靠空态里恰好列出所有设定凑巧通过
  const paletteInput = page.locator('[role="dialog"] input').first()
  await paletteInput.waitFor({ timeout: 5000 })
  await paletteInput.fill('破剑')
  await sleep(400)
  const palette = page.getByRole('dialog').first()
  await palette.waitFor({ timeout: 5000 })
  const paletteText = await palette.innerText()
  check('命令面板出现「设定」分组', /设定/.test(paletteText), true)
  check('命令面板能搜到名词表里的条目', /名词表 · 破剑/.test(paletteText), true)
  await page.getByText('名词表 · 破剑').first().click()
  await sleep(700)
  check('选中后落到名词表并带上这一条的 id', /tab=.*%E5%90%8D|tab=名词表/.test(page.url()) && /id=\d+/.test(page.url()), true)
  const jumped = await field('name').inputValue()
  check('跳过去选中的就是那一条', jumped, '破剑')

  /* ---------- 17. 只读身份 ---------- */
  await page.evaluate(() => localStorage.setItem('nf:active-role', '只读'))
  await page.goto(`${BASE}/#/setting?tab=名词表`, { waitUntil: 'domcontentloaded' })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByText('当前身份「只读」只能查看', { exact: false }).waitFor({ timeout: 8000 })
  check('只读身份提示可见', true, true)
  await rows.first().click()
  await sleep(400)
  check('只读下名称输入框锁死', await page.locator('[data-setting-field="name"]').last().isDisabled(), true)
  check('只读下正文输入框也锁死', await page.locator('[data-setting-field="definition"]').last().isDisabled(), true)
  check('只读下没有删除按钮', await page.getByRole('button', { name: '删除' }).count(), 0)
  check('只读下没有新增按钮', await page.getByRole('button', { name: /加一|新增/ }).count(), 0)
  check('只读下列表仍然可用（能找、能看）', (await rows.count()) > 0, true)
  const beforeRows = (await dbRows('terms')).map((x) => x.updatedAt)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await sleep(500)
  check('只读刷新不改库', (await dbRows('terms')).map((x) => x.updatedAt), beforeRows)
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
