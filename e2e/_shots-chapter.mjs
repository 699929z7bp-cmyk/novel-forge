/**
 * 验收 12 回归截图：细纲页桌面宽表（1600 浅 / 1600 深）。
 * 起 vite preview → seed 注入覆盖各状态的章 → 截图并自动检测：
 *  ① 页面无横向溢出；② 桌面宽表可见；③ 七组筛选器、节奏带、统计卡在；
 *  ④ 操作按钮可见可点。失败即抛错。一次性脚本，不进 CI 流程。
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = 4196
const BASE = `http://127.0.0.1:${PORT}`
const OUT = path.join(root, '.tmp-shots')
if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
})
process.on('exit', () => { if (!server.killed) server.kill() })

for (let i = 0; i < 80; i++) {
  try { if ((await fetch(BASE)).ok) break } catch { await sleep(250) }
}

/** 注入项目 + 人物 + 覆盖各状态的十章（定稿/草稿、缺钩/缺爽/缺冲突/缺人物、长文本、倒流、有正文/空章） */
const seed = (page, theme) => page.evaluate((th) => new Promise((res) => {
  if (th) localStorage.setItem('nf:theme', th); else localStorage.removeItem('nf:theme')
  localStorage.setItem('nf:sync-token', 'e2e-fake-token')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const now = Date.now()
    const tx = db.transaction(['projects', 'characters', 'chapters'], 'readwrite')
    tx.objectStore('projects').put({
      id: 1, gid: crypto.randomUUID(), title: '寒江雪', genreGroup: '玄幻', subGenres: ['东方玄幻'],
      tags: ['升级'], pitch: '断刀少年查清师门旧案。', channel: '男频免费', targetWords: 1200000,
      chapterWords: 2400, dailyWords: 6000, stockWords: 42000, startDate: '2026-01-01', createdAt: now, updatedAt: now,
    })
    const ch = (id, index, title, goal, conflict, hookType, pleasureType, characterIds, wordTarget, content, status, storyDay, writtenAt) => ({
      id, gid: crypto.randomUUID(), projectId: 1, index, title, goal, conflict, hookType, pleasureType,
      characterIds, wordTarget, content, status, storyDay, writtenAt, createdAt: now, updatedAt: now,
    })
    const cs = [
      ch(1, 1, '雪夜入门', '查清师门灭门旧案的第一条线索', '师兄处处阻挠，密信被人先一步取走', '悬念', '打脸', [1, 2], 3000, '正文'.repeat(600), 'done', 1, now),
      ch(2, 2, '断刀重铸', '借玄铁令重铸断刀，第一战立威', '铸器铺老板不肯接活，仇家找上门', '反转', '升级', [1], 3000, '正文'.repeat(600), 'done', 2, now),
      ch(3, 3, '夜探藏经阁', '摸到被藏起的那卷旧档', '阁中机关暗藏，退路被封', '', '揭秘', [1], 3000, '', 'draft', 3, null),
      ch(4, 4, '旧友重逢', '与多年未见的旧友对上暗号', '', '', '', [], 3000, '', 'draft', 4, null),
      ch(5, 5, '假账本', '从账册里查出内鬼经手的那一笔', '账本被掉包，对不上数目', '新信息', '获得', [1], 3000, '', 'draft', 5, null),
      ch(6, 6, '雪夜归途', '追查路线折回北境', '风雪封路，随行两人各有心思', '承诺', '情感', [2], 3000, '', 'draft', 3, null),
      ch(7, 7, '空章', '', '', '', '', [], 3000, '', 'draft', 7, null),
      ch(8, 8, '天台对峙', '与内鬼当面对质，牵出师门旧事', '对方握有沈砚身世把柄', '悬念', '复仇', [1, 2], 3000, '正文'.repeat(900), 'done', 8, now),
      ch(9, 9, '江湖传闻', '收集外界对当年惨案的说法', '传闻互相矛盾，真伪难辨', '反转', '经营', [], 3000, '', 'draft', 9, null),
      ch(10, 10, '山门议事', '在门派大会上提出重查旧案', '长老会施压，要求封口', '危机', '反转', [2], 3000, '', 'draft', 10, null),
    ]
    const chars = tx.objectStore('characters')
    chars.put({ id: 1, gid: crypto.randomUUID(), projectId: 1, name: '沈砚', aliases: ['阿砚'], role: '主角', appearance: '旧青衫', personality: '克制', want: '查清师门旧案', obstacle: '身世', relationCurve: '隐忍 → 决断', catchphrase: '刀在，人就在', keepsake: '断刀', faction: '听雪楼', arc: '隐忍 → 决断', firstChapter: 1, createdAt: now, updatedAt: now })
    chars.put({ id: 2, gid: crypto.randomUUID(), projectId: 1, name: '苏晚', aliases: [], role: '女主', appearance: '素衣', personality: '机敏', want: '护住药铺', obstacle: '家族恩怨', relationCurve: '初识 → 并肩', catchphrase: '', keepsake: '药囊', faction: '回春堂', arc: '旁观 → 相助', firstChapter: 1, createdAt: now, updatedAt: now })
    for (const c of cs) tx.objectStore('chapters').put(c)
    tx.oncomplete = res
  }
}), theme)

/** 页面体检：横向溢出、宽表/窄卡可见性、筛选器/节奏带/统计卡/按钮计数 */
const inspect = (page) => page.evaluate(() => {
  const table = document.querySelector('table')
  const tableRect = table ? table.getBoundingClientRect() : null
  const tableVisible = !!tableRect && tableRect.width > 1
  const visible = (el) => !!el && el.offsetParent !== null && el.getBoundingClientRect().width > 1
  const wideWrap = document.querySelector('table.chapter-grid')
  const selects = Array.from(document.querySelectorAll('select[aria-label^="按"]'))
  const buttons = Array.from(document.querySelectorAll('button'))
  const visibleButtons = buttons.filter((b) => visible(b)).length
  const titles = Array.from(document.querySelectorAll('button, h2, h3, span, div'))
    .map((e) => e.textContent || '').filter((t) => t.includes('已写字数') || t.includes('目标字数合计'))
  // 标题落在可编辑 input 的 value 里，innerText 读不到，这里从 value 收集
  const inputValues = Array.from(document.querySelectorAll('input')).map((i) => i.value)
  return {
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    tableVisible,
    wideWrapVisible: visible(wideWrap),
    selectCount: selects.length,
    // 批次 C：工具条必须是一行。按「元素中线」去重算行数——计数文本只有 19px，
    // 下拉是 28px，按 top 去重会把同一行算成两行。
    toolbarRows: (() => {
      const bar = document.querySelector('[data-toolbar="chapter-toolbar"]')
      if (!bar) return 0
      const tops = new Set()
      for (const el of bar.children) {
        if (!visible(el)) continue
        const r = el.getBoundingClientRect()
        tops.add(Math.round((r.top + r.bottom) / 2))
      }
      return tops.size
    })(),
    undoInHeader: Array.from(document.querySelectorAll('button')).some((b) => visible(b) && (b.textContent || '').includes('撤销')),
    // 批次 D：表格本身的三条硬指标
    rowH: (() => {
      const tr = document.querySelector('tbody tr[data-ch]')
      return tr ? Math.round(tr.getBoundingClientRect().height) : 0
    })(),
    opsFrozen: (() => {
      const tr = document.querySelector('tbody tr[data-ch]')
      const td = tr ? tr.children[2] : null
      return td ? getComputedStyle(td).position : 'none'
    })(),
    permanentSelects: (() => {
      // 每行「常驻」下拉只该有状态和移到卷；钩子 / 爽点有值才有下拉，空的是「＋」
      const tr = document.querySelector('tbody tr[data-ch]')
      if (!tr) return -1
      return Array.from(tr.querySelectorAll('select')).filter((el) => /章 状态$/.test(el.getAttribute('aria-label') || '')).length
    })(),
    // 空钩子 / 空爽点格子里该是「＋」而不是一个空下拉：整表里至少要有这么一个
    plusPicks: document.querySelectorAll('tbody button[aria-label*="添加"]').length,
    delInView: (() => {
      const tr = document.querySelector('tbody tr[data-ch]')
      const d = tr ? tr.querySelector('[title^="删除第"]') : null
      if (!d) return null
      const r = d.getBoundingClientRect()
      return r.left >= 0 && r.right <= window.innerWidth
    })(),
    stripVisible: document.body.innerText.includes('节奏带'),
    visibleButtons,
    statsLabelFound: titles.length > 0,
    chapterText: inputValues.some((v) => v.includes('雪夜入门')),
  }
})

const cases = [
  { name: 'chapter-light-desktop.png', theme: 'light', viewport: { width: 1600, height: 1000 } },
  { name: 'chapter-dark-desktop.png', theme: 'dark', viewport: { width: 1600, height: 1000 } },
]

const { chromium } = await import('playwright')
const CHROME = process.env.PW_CHROME ?? 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const browser = await chromium.launch({ headless: true, ...(existsSync(CHROME) ? { executablePath: CHROME } : {}) })
const failures = []

for (const c of cases) {
  const ctx = await browser.newContext({ viewport: c.viewport, deviceScaleFactor: 2 })
  await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
  const page = await ctx.newPage()
  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await seed(page, c.theme)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/chapters`, { waitUntil: 'domcontentloaded' })
  await sleep(1000)

  const probe = await inspect(page)
  await page.screenshot({ path: path.join(OUT, c.name), fullPage: false })

  console.log(c.name, JSON.stringify(probe))

  if (probe.overflow) failures.push(`${c.name}: 页面横向溢出 scrollWidth=${probe.scrollWidth} inner=${probe.innerWidth}`)
  if (!probe.tableVisible) failures.push(`${c.name}: 桌面宽表未显示`)
  if (!probe.wideWrapVisible) failures.push(`${c.name}: 桌面宽表容器未显示`)
  // 批次 C 起工具条只剩「卷 / 状态 / 缺项」三个下拉：支线、视角、分组方式已删，
  // 报警/钩子/爽点/正文收进「高级」浮层，不计入常驻下拉。
  if (probe.toolbarRows !== 1) failures.push(`${c.name}: 工具条应为 1 行，实测 ${probe.toolbarRows} 行`)
  if (!probe.undoInHeader) failures.push(`${c.name}: 页头没看到「撤销」按钮`)
  if (probe.selectCount !== 3) failures.push(`${c.name}: 工具条常驻下拉=${probe.selectCount}，应为 3`)
  // 批次 D：行高 40（默认紧凑）、操作列冻在标题右侧、删除按钮不用横向滚动就够得着、
  // 每行常驻下拉只有状态和移到卷两个
  if (probe.rowH !== 40) failures.push(`${c.name}: 行高=${probe.rowH}，应为 40`)
  if (probe.opsFrozen !== 'sticky') failures.push(`${c.name}: 操作列没冻住（position=${probe.opsFrozen}）`)
  if (probe.delInView !== true) failures.push(`${c.name}: 删除按钮不在视口内`)
  if (probe.permanentSelects !== 1) failures.push(`${c.name}: 每行状态下拉=${probe.permanentSelects}，应为 1`)
  if (probe.plusPicks < 1) failures.push(`${c.name}: 空钩子/爽点格没有「＋」（${probe.plusPicks} 个）`)
  if (!probe.stripVisible) failures.push(`${c.name}: 节奏带未显示`)
  if (!probe.statsLabelFound) failures.push(`${c.name}: 统计卡口径标签未找到`)
  if (!probe.chapterText) failures.push(`${c.name}: 章节内容未渲染`)
  await ctx.close()
}

await browser.close()
if (failures.length) {
  console.error('回归失败：')
  for (const f of failures) console.error(' - ' + f)
  process.exit(1)
}
console.log('细纲页多视口回归通过，截图见 .tmp-shots/')
process.exit(0)
