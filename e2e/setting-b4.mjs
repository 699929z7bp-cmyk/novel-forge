/**
 * B4 · 逐栏字段处置的契约（清单第 7 节）
 *
 * 覆盖：
 *   7.1 世界观：新建时默认落在「还没用过的维度」；把维度改成已有维度 → 被拦、库里不写
 *   7.2 势力：盟友从「势力表」候选里点；未登记的名字给琥珀提示；成员从人物档案反查；
 *       重名被拦；关系图给出盟友/敌对条数与「只说了一半」的提示
 *   7.3 金手指：多出「首次使用章」；详情下方列出等级表（成长路径要对得上）
 *   7.4 力量体系：等级行有「第几卷解锁」并能落库；「与金手指的关系」写明会被自检/AI 读走
 *   7.5 名词表：status / related / firstChapter 三个字段不再存在，首现章由索引现算
 *   7.6 约束词典：能力词写明「多个词用 | 分隔」
 *   7.7 数值表：单位同义写法 + 允许偏差两个字段在，并且真能落库
 *   7.8 人物功能位：设定页跳过来时 /characters?focus=roles 给出说明条
 *
 * 跑法：先 npm run build，再 node e2e/setting-b4.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT_B4 ?? 4179)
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
const has = (name, text, re) => {
  const ok = re.test(text)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${ok}`)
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

  /* ---------- 种子：一维世界观、三条势力（含单向关系）、一个人物、一个名词、一个金手指 ---------- */
  await page.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const db = r.result
      const now = Date.now()
      const tx = db.transaction(
        ['projects', 'worldDims', 'factions', 'characters', 'terms', 'goldenFingers', 'powerSystems', 'numericFacts', 'constraints', 'chapters'],
        'readwrite',
      )
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: 'B4 字段契约', genreGroup: '幻想类', subGenres: [], tags: [],
        pitch: '字段处置', channel: '男频', targetWords: 200000, chapterWords: 2000, dailyWords: 6000,
        stockWords: 0, startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      tx.objectStore('chapters').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第一章', goal: '', conflict: '',
        hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000,
        content: '青云宗的人来收物业费，说小区一共七幢楼。', status: 'draft', createdAt: now, updatedAt: now,
      })
      // 只写了「地理」一维：新建时自动落到本书该有的第一个空维度（玄幻 = 历史）
      tx.objectStore('worldDims').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, dimension: '地理', content: '三山夹一河',
        revealVolume: 1, order: 1, createdAt: now, updatedAt: now,
      })
      tx.objectStore('factions').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '青云宗', type: '宗门',
        ideology: '剑修一脉', stance: '正道东域', allies: ['天音阁'], enemies: [], note: '',
        revealVolume: 1, order: 1, createdAt: now, updatedAt: now,
      })
      tx.objectStore('factions').put({
        id: 2, gid: crypto.randomUUID(), projectId: 1, name: '天音阁', type: '教派',
        ideology: '以音入道', stance: '中立', allies: [], enemies: [], note: '',
        revealVolume: 1, order: 2, createdAt: now, updatedAt: now,
      })
      tx.objectStore('factions').put({
        id: 3, gid: crypto.randomUUID(), projectId: 1, name: '魔教', type: '教派',
        ideology: '弱肉强食', stance: '东域边陲', allies: [], enemies: ['青云宗'], note: '',
        revealVolume: 2, order: 3, createdAt: now, updatedAt: now,
      })
      tx.objectStore('characters').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '李剑', aliases: [], role: '主角',
        faction: '青云宗', want: '复仇', obstacle: '身世', relationCurve: '—', firstChapter: 1,
        createdAt: now, updatedAt: now,
      })
      tx.objectStore('terms').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '青云宗', type: '组织', aliases: [],
        definition: '正道第一宗门', revealVolume: null, note: '', createdAt: now, updatedAt: now,
      })
      tx.objectStore('goldenFingers').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '夜班表', ability: '把夜班挪走',
        boundary: '只对当班的生效', cost: '折寿', growthPath: '三段', failCondition: '白天无效',
        counter: '换班', revealVolume: 1, awakeningChapter: null, note: '', createdAt: now, updatedAt: now,
      })
      tx.objectStore('powerSystems').put({
        projectId: 1, gid: crypto.randomUUID(),
        tiers: [
          { name: '见习值守', mark: '能看表', condition: '入职', revealVolume: 1 },
          { name: '值守人', mark: '能改表', condition: '满一年', revealVolume: 2 },
        ],
        advance: '', jumpRule: '', ceiling: '', relation: '', updatedAt: now,
      })
      tx.objectStore('numericFacts').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '楼栋', value: 7, unit: '栋',
        unitAliases: [], tolerance: null, note: '', createdAt: now, updatedAt: now,
      })
      tx.objectStore('constraints').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, label: '白天不能用', abilityKeyword: '',
        forbidKeyword: '白天', note: '', enabled: true, createdAt: now, updatedAt: now,
      })
      tx.oncomplete = res
    }
  }))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)

  const rows = page.locator('[role="listbox"] [role="option"]')
  const tabs = page.getByRole('tablist', { name: '设定分区' }).getByRole('tab')
  /** 栏名会随题材变（都市「势力」叫「组织与公司」），所以按 data-setting-tab 点，不按文案点 */
  const openTabByKey = async (key) => {
    await page.locator(`[role="tablist"] [data-setting-tab="${key}"]`).first().click()
    await sleep(250)
  }
  const openTab = async (name) => {
    // 栏名随题材换（玄幻的力量体系叫「境界」），按 key 点，不按文案点
    const byKey = page.locator(`[role="tablist"] [data-setting-tab="${name}"]`)
    if (await byKey.count()) {
      await byKey.first().click()
    } else {
      await tabs.filter({ hasText: new RegExp(`^${name}`) }).first().click()
    }
    await sleep(450)
  }
  const rowByName = (name) => rows.filter({ hasText: name }).first()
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
  const mainText = () => page.locator('main').first().innerText()

  /* ================= 7.1 世界观：维度唯一 ================= */
  await page.goto(`${BASE}/#/setting?tab=世界观`, { waitUntil: 'domcontentloaded' })
  await rows.first().waitFor({ timeout: 10000 })
  await sleep(400)
  check('世界观栏的提示写明「一维只有一条」', /一维只有一条/.test(await mainText()), true)

  await page.getByRole('button', { name: '加一个维度' }).first().click()
  await sleep(600)
  const newRow = rows.filter({ hasText: '历史' }).first()
  check('新建的维度自动落在本书该有的第一个空维度（玄幻 = 历史）', await newRow.count(), 1)
  await newRow.click()
  await sleep(300)
  const dimSelect = page.locator('[data-setting-field="dimension"]').first()
  check('详情里选中的是新建那条（历史）', await dimSelect.inputValue(), '历史')

  await dimSelect.selectOption('地理')
  await sleep(600)
  has('改成已有维度会被拦下并说明原因', await page.locator('body').innerText(), /「地理」这一维已经有了/)
  const newWorld = (await dbAll('worldDims')).find((w) => w.id !== 1)
  check('被拦下的改动没有写进库（仍是「历史」）', newWorld?.dimension, '历史')
  check('库里也没有多出第二条「地理」', (await dbAll('worldDims')).filter((w) => w.dimension === '地理').length, 1)

  /* ================= 7.2 势力：候选、未登记、成员反查、重名、关系图 ================= */
  await openTabByKey('势力')
  await rows.first().waitFor({ timeout: 10000 })
  await rowByName('青云宗').click()
  await sleep(400)
  const facDetail = await mainText()
  has('成员不再手填，改为从人物档案反查（李剑）', facDetail, /成员（从人物档案反查）[\s\S]*李剑/)
  has('盟友给出「从势力表选」的候选', facDetail, /从势力表选：/)
  const allyField = await page.locator('[data-setting-field="allies"]').first().innerText()
  check('盟友里已经选了天音阁', /天音阁/.test(allyField), true)
  check('候选里不再重复列出已选的「天音阁」', /\+ 天音阁/.test(allyField), false)
  check('候选里也不会出现这条势力自己（青云宗）', /\+ 青云宗/.test(allyField), false)
  has('候选里有「魔教」', allyField, /\+ 魔教/)
  has('「类型」提示说明组织只在势力栏建一条', facDetail, /组织只在这里建一条/)

  await page.getByRole('button', { name: '+ 魔教' }).first().click()
  await sleep(700)
  const fac1 = await dbGet('factions', 1)
  check('点候选就能把盟友写进库', fac1?.allies, ['天音阁', '魔教'])

  const graphText = await page.locator('section', { hasText: '势力关系图' }).first().innerText()
  has('关系图给出盟友/敌对条数', graphText, /盟友 2 条 · 敌对 1 条/)
  has('单向关系单独点出来（A 写了 B，B 没写回 A）', graphText, /有 \d+ 条关系只说了一半/)
  check('关系图画出了 SVG', (await page.locator('section', { hasText: '势力关系图' }).first().locator('svg').count()) >= 1, true)

  const allyInput = page.locator('[data-setting-field="allies"] input').first()
  await allyInput.fill('野狼帮')
  await allyInput.press('Enter')
  await sleep(500)
  has('没在势力表里的名字给琥珀提示', await mainText(), /未登记：野狼帮/)

  const nameInput = page.locator('[data-setting-field="name"]').last()
  await nameInput.fill('魔教')
  await sleep(700)
  has('势力重名会被拦下', await page.locator('body').innerText(), /「魔教」已经在势力表里了/)
  check('重名没有写进库', (await dbGet('factions', 1))?.name, '青云宗')

  /* ================= 7.3 金手指：首次使用章 + 等级表联动 ================= */
  await openTab('金手指')
  await rows.first().waitFor({ timeout: 10000 })
  await rowByName('夜班表').click()
  await sleep(400)
  check('金手指多出「首次使用章」字段', await page.locator('[data-setting-field="awakeningChapter"]').count(), 1)
  const gfDetail = await mainText()
  has('详情下方列出等级表（成长路径要对得上）', gfDetail, /见习值守/)
  has('等级表带解锁卷次', gfDetail, /卷 ?1|第 ?1 ?卷/)

  /* ================= 7.4 力量体系：每级解锁卷次 + 关系字段的下游说明 ================= */
  await openTab('力量体系')
  await sleep(600)
  const powerText = await mainText()
  has('等级表说明写明「第几卷解锁」', powerText, /第几卷解锁/)
  has('「与金手指的关系」写明会被自检和 AI 读走', powerText, /设定自检和 AI 上下文/)
  check('每级都有解锁卷次输入框', await page.locator('[aria-label="第 1 级解锁卷次"]').count(), 1)
  const tierVol = page.locator('[aria-label="第 1 级解锁卷次"]').first()
  check('解锁卷次读的是库里的值', await tierVol.inputValue(), '1')
  await tierVol.fill('3')
  await sleep(800)
  const ps = await dbGet('powerSystems', 1)
  check('改解锁卷次会落库', ps?.tiers?.[0]?.revealVolume, 3)

  /* ================= 7.5 名词表：字段收敛，首现章由索引算 ================= */
  await openTab('名词表')
  await rows.first().waitFor({ timeout: 10000 })
  await rowByName('青云宗').click()
  await sleep(700)
  const legacy = await page
    .locator('[data-setting-field="status"], [data-setting-field="related"], [data-setting-field="firstChapter"]')
    .count()
  check('status / related / firstChapter 三个字段都不在表单里', legacy, 0)
  check('名词表有「释放卷次」字段', await page.locator('[data-setting-field="revealVolume"]').count() >= 1, true)
  has('状态与首现章由正文索引算出来', await mainText(), /由正文索引算/)

  /* ================= 7.6 约束词典：多词写法 ================= */
  await openTab('约束词典')
  await rows.first().waitFor({ timeout: 10000 })
  await rowByName('白天不能用').click()
  await sleep(400)
  has('能力词写明「多个词用 | 分隔」', await mainText(), /多个词用 \| 分隔/)

  /* ================= 7.7 数值表：单位同义 + 容差 ================= */
  await openTab('数值表')
  await rows.first().waitFor({ timeout: 10000 })
  await rowByName('楼栋').click()
  await sleep(400)
  check('数值表有「单位同义写法」字段', await page.locator('[data-setting-field="unitAliases"]').count(), 1)
  check('数值表有「允许偏差」字段', await page.locator('[data-setting-field="tolerance"]').count(), 1)

  const aliasInput = page.locator('[data-setting-field="unitAliases"] input').first()
  await aliasInput.fill('幢')
  await aliasInput.press('Enter')
  await sleep(500)
  const tol = page.locator('[data-setting-field="tolerance"]').first()
  await tol.fill('2')
  await sleep(800)
  const num = await dbGet('numericFacts', 1)
  check('单位同义写进库', num?.unitAliases, ['幢'])
  check('允许偏差写进库', num?.tolerance, 2)

  /* ================= 第 8 节删除清单的界面证据 ================= */
  const footText = await page.locator('body').innerText()
  check('页脚不再显示版本 / 构建号 / 构建时间（已移到「关于」）', /构建时间|构建号|构建 local/.test(footText), false)
  has('页脚保留「去大纲」出口', footText, /去大纲 →/)
  check('设定页不再有「④ 大纲」阶段收口条', /④ 大纲/.test(footText), false)
  has('页脚把完成度收成一句（设定 N/8）', footText, /设定 \d+\/8/)

  const powerTabText = await page.locator("[role='tablist'] [data-setting-tab='力量体系']").first().innerText()
  check('力量体系 tab 的计数写明「级」', /\d+ 级/.test(powerTabText), true)
  const termTabText = await tabs.filter({ hasText: /^名词表/ }).first().innerText()
  check('名词表 tab 的计数写明「条」', /\d+ 条/.test(termTabText), true)

  /* ================= 7.8 人物功能位：跳转落点给出说明 ================= */
  await page.goto(`${BASE}/#/characters?focus=roles`, { waitUntil: 'domcontentloaded' })
  await sleep(1200)
  has('从设定页跳过来时，人物页说明「从设定页『人物功能位』跳过来的」', await mainText(), /从设定页「人物功能位」跳过来的/)

  /* ================= 控制台 ================= */
  check('页面无未捕获异常', errors.length, 0)
  if (errors.length) console.log(errors.slice(0, 5).join('\n'))
} finally {
  await browser.close()
  stop()
}

console.log(`\n${fail.length ? `${fail.length} 条不通过：${fail.join(' / ')}` : '全部通过'}`)
process.exit(fail.length ? 1 : 0)
