/**
 * 正文页布局门禁：批次 A 起累积。
 * A · 工具条收口：三宽都只有一行；常驻控件 8 个；「导出本章」与「全书」各只有一个；
 *     「复制正文 / 插入场景分隔」都在菜单里，「更多」不复存在；伏笔 chip 已删。
 * B · 底栏收口：三宽都只有一行、高 ≤56；不再出现区间带 / 今日 / 字每分；字数与保存状态仍在；
 *     960 正文高 ≥360。
 * C · 随查收口：卡只剩 4–5 张（terms/facts/rules/disc/check 全下线）；素材只给本项目，
 *     不再有「素材来源」下拉与「内置库 6083」。
 * D · 排版收口：面板 6 块（字号/行距/栏宽/字体/纸色/打字机）；段距、导出后预览、标记、
 *     音效、音色全下线；新用户字号 16px（老用户存过的 15 不动）。
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_MS_PORT ?? 4360)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
process.on('exit', () => { if (!server.killed) server.kill() })
for (let i = 0; i < 160; i++) { try { if ((await fetch(BASE)).ok) break } catch { await sleep(250) } }

const seed = (page) => page.evaluate(() => new Promise((res) => {
  localStorage.setItem('nf:sync-token', 'e2e-fake-token')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('nf:theme', 'light')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const now = Date.now()
    const g = () => crypto.randomUUID()
    const tx = db.transaction(['projects', 'chapters', 'characters', 'volumes', 'foreshadows'], 'readwrite')
    tx.objectStore('projects').put({
      id: 1, gid: g(), title: '寒江雪', genreGroup: '玄幻', subGenres: ['东方玄幻'],
      tags: ['升级'], pitch: '断刀少年查清师门旧案。', channel: '男频免费', targetWords: 1200000,
      chapterWords: 3000, dailyWords: 6000, stockWords: 42000, startDate: '2026-01-01', createdAt: now, updatedAt: now,
    })
    tx.objectStore('volumes').put({ id: 1, gid: g(), projectId: 1, index: 1, title: '第一卷 雪落北境', fromChapter: 1, toChapter: 10, createdAt: now, updatedAt: now })
    const para = '雪落在刀鞘上，一层一层地积。他把刀横在膝上，指腹顺着那道缺口往下摸，摸到最后停住了——三年前断在这里，也断在那个人手里。'
    const long = Array.from({ length: 26 }, (_, i) => `${i + 1}　` + para).join('\n\n')
    const ch = (id, index, title, goal, conflict, hookType, pleasureType, characterIds, content, status) => ({
      id, gid: g(), projectId: 1, index, title, goal, conflict, hookType, pleasureType,
      characterIds, wordTarget: 3000, content, status, storyDay: index, writtenAt: content ? now : null, createdAt: now, updatedAt: now,
    })
    const cs = [
      ch(1, 1, '雪夜入门', '查清师门灭门旧案的第一条线索', '师兄处处阻挠，密信被人先一步取走', '悬念', '打脸', [1, 2], long, 'done'),
      ch(2, 2, '断刀重铸', '借玄铁令重铸断刀，第一战立威', '铸器铺老板不肯接活，仇家找上门', '反转', '升级', [1], long, 'done'),
      ch(3, 3, '夜探藏经阁', '摸到被藏起的那卷旧档', '阁中机关暗藏，退路被封', '', '揭秘', [1], long, 'draft'),
      ch(4, 4, '旧友重逢', '与多年未见的旧友对上暗号', '', '', '', [], '', 'draft'),
      ch(5, 5, '假账本', '从账册里查出内鬼经手的那一笔', '账本被掉包，对不上数目', '新信息', '获得', [1], '', 'draft'),
      ch(6, 6, '雪夜归途', '追查路线折回北境', '风雪封路，随行两人各有心思', '承诺', '情感', [2], '', 'draft'),
      ch(7, 7, '空章', '', '', '', '', [], '', 'draft'),
      ch(8, 8, '天台对峙', '与内鬼当面对质，牵出师门旧事', '对方握有沈砚身世把柄', '悬念', '复仇', [1, 2], '', 'draft'),
      ch(9, 9, '江湖传闻', '收集外界对当年惨案的说法', '传闻互相矛盾，真伪难辨', '反转', '经营', [], '', 'draft'),
      ch(10, 10, '山门议事', '在门派大会上提出重查旧案', '长老会施压，要求封口', '危机', '反转', [2], '', 'draft'),
    ]
    for (const c of cs) tx.objectStore('chapters').put(c)
    const chars = tx.objectStore('characters')
    chars.put({ id: 1, gid: g(), projectId: 1, name: '沈砚', aliases: ['阿砚'], role: '主角', appearance: '旧青衫', personality: '克制', want: '查清师门旧案', obstacle: '身世', characterIds: [], firstChapter: 1, createdAt: now, updatedAt: now })
    chars.put({ id: 2, gid: g(), projectId: 1, name: '苏晚', aliases: [], role: '女主', appearance: '素衣', personality: '机敏', want: '护住药铺', obstacle: '家族恩怨', firstChapter: 1, createdAt: now, updatedAt: now })
    const fs = tx.objectStore('foreshadows')
    fs.put({ id: 1, gid: g(), projectId: 1, title: '断刀上的缺口', plantChapter: 1, planChapter: 8, status: 'planted', createdAt: now, updatedAt: now })
    fs.put({ id: 2, gid: g(), projectId: 1, title: '阿砚这个称呼', plantChapter: 2, planChapter: 10, status: 'planted', createdAt: now, updatedAt: now })
    tx.oncomplete = res
  }
}), undefined)

const probe = (page) => page.evaluate(() => {
  const vis = (el) => {
    const r = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.display !== 'none'
  }
  const text = (el) => (el.textContent || '').replace(/\s+/g, ' ').trim()
  const bar = document.querySelector('[data-testid="ms-toolbar"]')
  let rows = 0
  let controls = []
  if (bar) {
    const tops = new Set()
    for (const el of bar.querySelectorAll(':scope > button, :scope > select, :scope > a, :scope > div > button')) {
      if (!vis(el)) continue
      const r = el.getBoundingClientRect()
      tops.add(Math.round((r.top + r.bottom) / 2))
      controls.push(text(el).slice(0, 12))
    }
    rows = tops.size
  }
  const foot = document.querySelector('[data-testid="ms-footer"]')
  let footerRows = 0
  let footerH = 0
  let footerText = ''
  if (foot) {
    const r = foot.getBoundingClientRect()
    footerH = Math.round(r.height)
    footerText = text(foot)
    /* 行数 = 子项垂直区间聚成几簇：用中线判断会被 flex 基线对齐骗到 */
    const iv = [...foot.children].filter(vis).map((el) => {
      const b = el.getBoundingClientRect()
      return [b.top, b.bottom]
    }).sort((a, b) => a[0] - b[0])
    let curEnd = -1e9
    for (const [t, b] of iv) {
      if (t >= curEnd) { footerRows += 1; curEnd = b } else curEnd = Math.max(curEnd, b)
    }
  }
  const ta = document.querySelector('textarea')
  const bodyText = document.body.innerText
  const btn = (t) => Array.from(document.querySelectorAll('button')).filter((b) => vis(b) && text(b) === t).length
  return {
    rows,
    controls,
    count: controls.length,
    more: btn('更多'),
    copyChapter: btn('复制本章'),
    exportChapter: btn('导出本章'),
    book: btn('全书'),
    breakBtn: btn('场景分隔'),
    chip: /埋\s*\d+\s*·\s*收\s*\d+|未回收\s*\d+/.test(bodyText),
    toolbarH: bar ? Math.round(bar.getBoundingClientRect().height) : 0,
    footerRows,
    footerH,
    footerText,
    band: !!document.querySelector('[data-testid="word-band"]'),
    todayChip: !!document.querySelector('[data-testid="today-words"]'),
    words: document.querySelector('[data-testid="manuscript-words"]')?.textContent?.trim() ?? null,
    saveText: /已存|未改动|保存中|没存上/.test(footerText),
    editorH: ta ? Math.round(ta.getBoundingClientRect().height) : 0,
  }
})

const openMenu = async (page, name) => {
  await page.locator(`[data-testid="ms-toolbar"] button`, { hasText: name }).first().click()
  await sleep(250)
  return page.evaluate(() => document.body.innerText)
}

const { chromium } = await import('playwright')
const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const fails = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} = ${JSON.stringify(actual)}${ok ? '' : ` (期望 ${JSON.stringify(expected)})`}`)
  if (!ok) fails.push(name)
}

for (const [w, h] of [[1440, 900], [1280, 840], [960, 620]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } })
  await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
  const page = await ctx.newPage()
  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await seed(page)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/manuscript`, { waitUntil: 'domcontentloaded' })
  await sleep(1200)
  /* 1440 默认开随查，正好测最挤的那种情形 */
  const p = await probe(page)
  check(`${w} 工具条行数`, p.rows, 1)
  check(`${w} 常驻控件数`, p.count, 8)
  check(`${w} 「更多」按钮`, p.more, 0)
  check(`${w} 「复制本章」直出按钮`, p.copyChapter, 0)
  check(`${w} 「导出本章」个数`, p.exportChapter, 1)
  check(`${w} 「全书」个数`, p.book, 1)
  check(`${w} 「场景分隔」直出按钮`, p.breakBtn, 0)
  check(`${w} 伏笔 chip`, p.chip, false)
  check(`${w} 底栏行数`, p.footerRows, 1)
  check(`${w} 底栏高度 ≤56`, p.footerH <= 56, true)
  check(`${w} 底栏有区间带`, p.band, false)
  check(`${w} 底栏有今日`, p.todayChip, false)
  check(`${w} 底栏文案不含 区间/今日/字每分`, /区间|今日|字\/分/.test(p.footerText), false)
  check(`${w} 底栏仍有字数`, !!p.words, true)
  check(`${w} 底栏仍有保存状态`, p.saveText, true)
  if (w === 960) check('960 正文高 ≥360', p.editorH >= 360, true)

  /* 批次 E：章节列表能收起（960 想开随查的唯一前提）、收起后随查真的能开、专注同时收两侧 */
  const geo = () => page.evaluate(() => {
    const r = (el) => (el ? Math.round(el.getBoundingClientRect().width) : 0)
    const list = document.querySelector('div.w-56')
    const sheet = document.querySelector('textarea')
    return {
      list: r(list),
      listShown: !!list && getComputedStyle(list).display !== 'none',
      work: r(sheet?.closest('div.flex.min-h-0.flex-1') ?? null),
      sheet: r(sheet),
      aside: r(document.querySelector('aside[aria-label="随查"]')),
      stored: localStorage.getItem('nf:list-collapsed'),
      reopen: !!document.querySelector('[data-testid="nf-list-toggle"]'),
      zen: document.body.innerText.includes('退出专注'),
    }
  })
  const e0 = await geo()
  check(`${w} 有收起列表入口`, !!await page.$('[data-testid="nf-list-collapse"]'), true)
  check(`${w} 列表开着时没有复开钮`, e0.reopen, false)
  check(`${w} 列表宽 224`, e0.list, 224)
  /* 先把随查关掉：三种宽度从同一状态起跑 */
  if (e0.aside > 0) {
    await page.locator('[data-testid="ms-toolbar"] button', { hasText: '随查' }).first().click()
    await sleep(300)
  }
  const eBase = await geo()
  check(`${w} 关随查后正文列多出那一栏`, eBase.work, e0.work + e0.aside)
  await page.click('[data-testid="nf-list-collapse"]')
  await sleep(350)
  const e1 = await geo()
  check(`${w} 收起后列表不占宽`, e1.list, 0)
  check(`${w} 收起后列表不可见`, e1.listShown, false)
  check(`${w} 收起后偏好落盘`, e1.stored, '1')
  check(`${w} 收起后工具条出现复开钮`, e1.reopen, true)
  check(`${w} 收起后正文列多 224`, e1.work - eBase.work, 224)
  if (w === 960) check('960 收起列表后纸面 ≥580', e1.sheet >= 580, true)
  await page.locator('[data-testid="ms-toolbar"] button', { hasText: '随查' }).first().click()
  await sleep(400)
  const e2 = await geo()
  check(`${w} 收起列表后随查能开`, e2.aside >= 240, true)
  check(`${w} 随查开着仍有提示条`, !!(await page.$('[data-testid="aside-hint"]')), false)
  if (w === 960) check('960 随查开着纸面 ≥430', e2.sheet >= 430, true)
  await page.locator('[data-testid="ms-toolbar"] button', { hasText: '专注' }).first().click()
  await sleep(400)
  const e3 = await geo()
  check(`${w} 专注时列表收起`, e3.listShown, false)
  check(`${w} 专注时随查关掉`, e3.aside, 0)
  check(`${w} 专注按钮变退出`, e3.zen, true)
  await page.keyboard.press('Escape')
  await sleep(350)
  const e4 = await geo()
  check(`${w} Esc 退出专注`, e4.zen, false)
  check(`${w} 退出后不擅自摊开两侧`, [e4.listShown, e4.aside], [false, 0])
  await page.keyboard.press('Control+b')
  await sleep(350)
  const e5 = await geo()
  check(`${w} Ctrl+B 展开列表`, [e5.list, e5.stored], [224, '0'])

  /* 批次 F：空章 placeholder / 筛选行一行且不溢出 / 纸边压条 / 朗读面板减按钮 */
  const f = await page.evaluate(() => {
    const ta = document.querySelector('textarea')
    const chips = [...document.querySelectorAll('button')].filter((b) => /^(全部|未写|在写|定稿)$/.test((b.textContent || '').trim()))
    const row = chips[0]?.parentElement
    const cutEl = document.querySelector('[data-testid="ms-edge-cut"]')
    const fsPx = parseFloat(getComputedStyle(ta).fontSize)
    const lineH = fsPx * 1.95
    return {
      placeholder: ta.getAttribute('placeholder'),
      chips: chips.length,
      chipRows: new Set(chips.map((b) => Math.round(b.getBoundingClientRect().top))).size,
      chipOverflow: row ? Math.round(row.scrollWidth - row.clientWidth) : -1,
      byVol: [...document.querySelectorAll('div.w-56 span')].some((el) => (el.textContent || '').trim() === '按卷'),
      cut: cutEl ? Math.round(cutEl.getBoundingClientRect().height) : 0,
      mod: Math.round(ta.clientHeight % lineH),
      lineH: Math.round(lineH),
    }
  })
  check(`${w} 空章 placeholder`, f.placeholder, '从这里开始写。')
  check(`${w} 筛选 4 项`, f.chips, 4)
  check(`${w} 筛选一行`, f.chipRows, 1)
  check(`${w} 筛选不溢出`, f.chipOverflow <= 1, true)
  check(`${w} 筛选行去掉「按卷」`, f.byVol, false)
  check(`${w} 纸边余量 = 行高余数`, f.cut, f.mod)
  check(`${w} 纸边不压整行`, f.cut < f.lineH, true)

  if (w === 1440) {
    /* 批次 E 的「专注」会把随查关掉：这一段要验卡片，先按开 */
    if (!(await page.$('aside[aria-label="随查"]'))) {
      await page.locator('[data-testid="ms-toolbar"] button', { hasText: '随查' }).first().click()
      await sleep(400)
    }
    /* 批次 C：随查卡与素材来源。素材卡默认收起，先把它点开再验 */
    await page.evaluate(() => {
      const card = document.querySelector('aside[aria-label="随查"] section[data-card="mat"]')
      if (card && !card.querySelector('[data-testid="mat-mine-count"]')) card.querySelector('button')?.click()
    })
    await sleep(350)
    const aside = await page.evaluate(() => {
      const el = document.querySelector('aside[aria-label="随查"]')
      if (!el) return null
      const cards = [...el.querySelectorAll('section[data-card]')].map((c) => c.dataset.card)
      return {
        cards,
        count: cards.length,
        libWord: /内置库|6,083|6083/.test(el.innerText),
        libSelect: !!el.querySelector('[aria-label="素材来源"]'),
        mineCount: !!el.querySelector('[data-testid="mat-mine-count"]'),
        libLink: !!el.querySelector('a[href="#/materials"], a[href="/materials"]'),
      }
    })
    check('1440 随查开着', !!aside, true)
    if (aside) {
      const gone = ['terms', 'facts', 'rules', 'disc', 'check'].filter((id) => aside.cards.includes(id))
      check('随查已删的 5 张卡不在', gone, [])
      check('随查卡数 ≤5', aside.count <= 5, true)
      check('随查保留 mat/goal/people/fores', ['mat', 'goal', 'people', 'fores'].every((id) => aside.cards.includes(id)), true)
      check('随查不出现「内置库」字样', aside.libWord, false)
      check('素材不再有来源下拉', aside.libSelect, false)
      check('素材头显示「本项目 N 条」', aside.mineCount, true)
      check('素材有「去素材库找」外链', aside.libLink, true)
    }

    /* 批次 D：排版面板 6 块 + 新用户字号 16 */
    /* 批次 F：朗读面板只剩两个起点（读 / 从头读），语速不再多档 */
    await page.locator('[data-testid="ms-toolbar"] button', { hasText: '朗读' }).first().click()
    await sleep(400)
    const tts = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="tts-bar"]')
      const tx = bar ? (bar.textContent || '').replace(/\s+/g, ' ') : ''
      return { open: !!bar, fromCursor: tx.includes('从光标处'), fromTop: tx.includes('从头读'), rates: (tx.match(/\d\.\d×/g) || []).length }
    })
    check('1440 朗读面板打开', tts.open, true)
    check('1440 朗读面板无「从光标处」', tts.fromCursor, false)
    check('1440 朗读面板留「从头读」', tts.fromTop, true)
    check('1440 朗读语速档 ≤3', tts.rates <= 3, true)
    await page.locator('[data-testid="ms-toolbar"] button', { hasText: '朗读' }).first().click()
    await sleep(250)

    await page.locator('[data-testid="ms-toolbar"] button', { hasText: 'Aa' }).first().click()
    await sleep(300)
    const type = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="nf-type-panel"]')
      const ta = document.querySelector('textarea[aria-label="正文编辑区"]')
      const txt = panel ? (panel.textContent || '').replace(/\s+/g, ' ') : ''
      return {
        open: !!panel,
        keep: ['字号', '行距', '栏宽', '字体', '纸色', '打字机'].filter((x) => txt.includes(x)),
        gone: ['段距', '导出后', '音效', '音色', '标记'].filter((x) => txt.includes(x)),
        fs: ta ? getComputedStyle(ta).fontSize : '',
        stored: localStorage.getItem('nf:fs'),
        gap: !!document.querySelector('[data-testid="nf-gap-preview"]'),
      }
    })
    check('1440 排版面板打开了', type.open, true)
    check('1440 排版 6 块都在', type.keep, ['字号', '行距', '栏宽', '字体', '纸色', '打字机'])
    check('1440 段距/导出后/音效/音色/标记都不在', type.gone, [])
    check('1440 段距预览块已删', type.gap, false)
    check('1440 新用户字号 16px', type.fs, '16px')
    check('1440 新用户不落盘 nf:fs', type.stored, null)
    await page.locator('[data-testid="ms-toolbar"] button', { hasText: 'Aa' }).first().click()
    await sleep(200)

    const exportMenu = await openMenu(page, '导出本章')
    check('导出本章菜单含复制正文', exportMenu.includes('复制正文'), true)
    check('导出本章菜单含 Markdown', exportMenu.includes('导出 Markdown'), true)
    check('导出本章菜单含 Word', exportMenu.includes('导出 Word'), true)
    check('导出本章菜单含全书 Word', exportMenu.includes('导出全书 Word'), true)
    await page.keyboard.press('Escape')
    await sleep(200)
    await page.locator('[data-testid="nf-chapter-ops"]').click()
    await sleep(250)
    const chapterMenu = await page.evaluate(() => document.body.innerText)
    check('章菜单含插入场景分隔', chapterMenu.includes('插入场景分隔'), true)
    check('章菜单含拆章', chapterMenu.includes('从光标处拆章'), true)
    check('章菜单底注压到 16 字', chapterMenu.includes('拆合都留历史，合掉的进回收站。'), true)
    await page.keyboard.press('Escape')
  }
  await ctx.close()
}

await browser.close()
if (fails.length) {
  console.error('\n正文页门禁失败：' + fails.join(' / '))
  process.exit(1)
}
console.log('\n正文页批次 A+B+C+D+E+F 门禁通过')
process.exit(0)
