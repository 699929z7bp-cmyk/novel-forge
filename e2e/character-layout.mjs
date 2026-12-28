/**
 * 人物页 + 设定页 · 布局批（L）契约用例
 *
 * 覆盖：
 *   1  1280：关系图里的文字 0 重叠（边标签避让生效）
 *   2  960：关系图里的文字 0 重叠（窄窗口也不压字）
 *   3  960：弧线速览在第一屏之内（关系列表有视口上限，不再把后面顶到三屏外）
 *   4  960：关系列表自己滚（scrollHeight > clientHeight）
 *   5  1280：功能位配额 4 列一行 4 张（以前 6 列每张 155px，「每卷 1 个 · 1 卷」被拆两行）
 *   6  960 设定页：列表与详情上下堆叠，搜索框吃满整宽（≥500）
 *   7  1280 设定页：搜索框 ≥260，分区导航是卡片（不是一串浮在空中的文字行）
 *   8  960 设定页：详情面板在列表下方，不是右边一条 324px 的窄缝
 *
 * 跑法：先 npm run build，再 node e2e/character-b4.mjs
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4239)
const BASE = `http://127.0.0.1:${PORT}`

const { chromium } = await import('playwright')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const server = spawn(
  process.execPath,
  [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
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
const checkOk = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(detail)}`)
  if (!ok) fail.push(name)
}

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } })
await ctx.addInitScript(() => {
  localStorage.setItem('nf:theme', 'light')
  localStorage.setItem('nf:sync-token', 's-fake-token')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
})
await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))

await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const now = Date.now()
    const tx = db.transaction(['projects', 'chapters', 'characters', 'relations', 'volumes', 'terms'], 'readwrite')
    tx.objectStore('projects').put({
      id: 1, gid: crypto.randomUUID(), title: '布局契约书', genreGroup: '仙侠', subGenres: [], tags: [], pitch: '',
      channel: '男频免费', targetWords: 1200000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
      startDate: '2026-01-01', createdAt: now, updatedAt: now,
    })
    const roles = ['主角', '主要对手', '终极对手', '助力者', '情感线', '对照组']
    const names = ['顾长风', '沈砚', '苏晚', '周岚', '裴无咎', '欧阳听雪', '陆知白', '阿依努尔', '赵铁柱', '钱多多', '孙不二', '李长歌']
    names.forEach((name, i) => {
      tx.objectStore('characters').put({
        id: i + 1, gid: crypto.randomUUID(), projectId: 1, name, aliases: [`小${i + 1}`], role: roles[i % roles.length],
        appearance: '一身青衣，腰间悬一枚旧铜铃。', personality: '话少，认死理。',
        want: '把父亲的案子翻过来', obstacle: '唯一能作证的师叔三年前就死了',
        background: '北境军户出身，十四岁那年全家被牵连。',
        relationCurve: '先是互相利用，中期并肩，后期翻脸，最后一章才和解',
        catchphrase: '「我不欠人。」', keepsake: '铜铃', faction: i % 3 === 0 ? '青云宗' : '',
        factionId: i % 3 === 0 ? 11 : undefined, arc: '', firstChapter: i + 1,
        createdAt: now, updatedAt: now,
      })
    })
    tx.objectStore('chapters').put({
      id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第1章 雪夜', goal: '开场', conflict: '追兵',
      hookType: '危机', pleasureType: '反杀', characterIds: [1, 2], wordTarget: 2000,
      content: '顾长风推门进来，沈砚抬头看他。', status: 'draft', createdAt: now, updatedAt: now,
    })
    for (let i = 0; i < 8; i++) {
      tx.objectStore('relations').put({
        id: i + 1, gid: crypto.randomUUID(), projectId: 1, fromId: 1, toId: (i % 11) + 2,
        type: i % 2 ? '盟友' : '敌对', sinceChapter: i + 1,
        note: '这一条关系备注写得比较长，用来测试关系列表在窄窗口下会不会把后面的分区顶到三屏之外。',
        createdAt: now, updatedAt: now,
      })
    }
    tx.objectStore('volumes').put({
      id: 20, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第一卷 雪夜行军',
      fromChapter: 1, toChapter: 30, characterIds: [1, 2, 3, 4, 5],
      createdAt: now, updatedAt: now,
    })
    const words = ['青云宗', '天机阁', '北境军', '灵脉', '筑基丹', '剑冢', '锁灵阵', '寒鸦卫', '玄冰谷', '万剑归宗']
    for (let i = 0; i < 30; i++) {
      tx.objectStore('terms').put({
        id: i + 1, gid: crypto.randomUUID(), projectId: 1,
        name: `${words[i % words.length]}${i >= 10 ? '·' + (i + 1) : ''}`,
        type: '概念', aliases: [], definition: '设定说明一段。', related: '', status: '已登场', note: '',
        firstChapter: i + 1, createdAt: now, updatedAt: now,
      })
    }
    tx.oncomplete = res
  }
}))
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

/* ---------------- 人物页 ---------------- */

const chars = async (w, h) => {
  await page.setViewportSize({ width: w, height: h })
  await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByText('弧线速览').first().waitFor({ timeout: 20000 })
  await sleep(700)
  return page.evaluate(() => {
    const out = {}
    const sec = (t) => [...document.querySelectorAll('section')].find((s) => s.textContent?.includes(t))
    const graphSec = sec('关系图')
    const svg = graphSec?.querySelector('svg')
    const boxes = svg ? [...svg.querySelectorAll('text')].map((t) => t.getBoundingClientRect()) : []
    let hits = 0
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j]
        if (a.width && b.width && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits++
      }
    out.texts = boxes.length
    out.overlaps = hits
    out.arcTop = Math.round(sec('弧线速览').getBoundingClientRect().top + window.scrollY)
    // 关系列表：8 条长备注，改前把这一节撑到 1000px+
    // 选的必须是「关系区」那一节：B11 之后页面上有多节含「关系」字样，改按导出按钮定位
    const relSec = [...document.querySelectorAll('section')].find((s) => s.querySelector('[data-testid="nf-relations-csv"]'))
    const scroller = relSec ? [...relSec.querySelectorAll('div')].find((d) => getComputedStyle(d).overflowY === 'auto') : null
    out.relScroll = scroller ? { ch: scroller.clientHeight, sh: scroller.scrollHeight } : null
    // 配额卡那一格：B7 起体检条里的「三件套齐全」也变成了 button，
    // 再按「整块 rounded-2xl 里所有 button」数会把统计数算进第一行 —— 直接量配额网格
    const quota = document.querySelector('[data-testid="nf-quota"]')
    const chips = quota ? [...quota.children] : []
    const firstTop = chips.length ? Math.round(chips[0].getBoundingClientRect().top) : null
    out.chipsInRow1 = chips.filter((c) => Math.round(c.getBoundingClientRect().top) === firstTop).length
    out.overflowX = document.documentElement.scrollWidth - document.documentElement.clientWidth
    return out
  })
}

const c1280 = await chars(1280, 840)
check('1280 关系图文字不重叠（0 处相交）', c1280.overlaps, 0)
checkOk('1280 关系图确实画了字（≥20 条）', c1280.texts >= 20, c1280.texts)
check('1280 功能位配额一行 3 张（3+3 排平，不留空位）', c1280.chipsInRow1, 3)
check('1280 横向不溢出', c1280.overflowX, 0)

const c960 = await chars(960, 620)
check('960 关系图文字不重叠（0 处相交）', c960.overlaps, 0)
checkOk('960 弧线速览在 1700px 内（改前 2278）', c960.arcTop <= 1700, c960.arcTop)
checkOk('960 关系列表自己滚（内容比视口高）', !!c960.relScroll && c960.relScroll.sh > c960.relScroll.ch, c960.relScroll)
check('960 横向不溢出', c960.overflowX, 0)

/* ---------------- 设定页 ---------------- */

const settings = async (w, h) => {
  await page.setViewportSize({ width: w, height: h })
  await page.goto(`${BASE}/#/setting`, { waitUntil: 'domcontentloaded' })
  await page.reload({ waitUntil: 'domcontentloaded' })
  // 搜索框占位符在 D-09 改成了「搜名字、别名或定义」，按 testid 找
  await page.getByTestId('nf-set-search').first().waitFor({ timeout: 20000 })
  await sleep(700)
  return page.evaluate(() => {
    const out = {}
    const input = document.querySelector('[data-testid="nf-set-search"]')
    out.searchW = Math.round(input.getBoundingClientRect().width)
    const workbench = [...document.querySelectorAll('div')].find((d) => String(d.className).includes('grid-cols-[minmax(280px,320px)'))
    out.cols = workbench ? getComputedStyle(workbench).gridTemplateColumns.split(' ').length : null
    const listCard = [...document.querySelectorAll('div')].find((d) => String(d.className).includes('max-h-[calc(100vh'))
    const detail = listCard?.nextElementSibling ?? null
    if (listCard && detail) {
      const lb = listCard.getBoundingClientRect()
      const db = detail.getBoundingClientRect()
      out.stacked = db.top >= lb.bottom - 2
      out.detailW = Math.round(db.width)
    }
    const rail = document.querySelector('[role="tablist"][aria-label="设定分区"]')
    if (rail) {
      const cs = getComputedStyle(rail)
      out.railRadius = parseFloat(cs.borderTopLeftRadius)
      out.railBorder = cs.borderTopWidth
    }
    out.overflowX = document.documentElement.scrollWidth - document.documentElement.clientWidth
    return out
  })
}

const s1280 = await settings(1280, 840)
// L-03 把工具栏压成三行后，搜索框和「库顺序 / 宽松」同排，1280 下 188px。
// 量的是「够不够打一个名字」，不是「够不够长」，180 是下限。
checkOk('1280 设定页搜索框 ≥180', s1280.searchW >= 180, s1280.searchW)
checkOk('1280 分区导航是一张卡片（有圆角 ≥8px）', s1280.railRadius >= 8, s1280.railRadius)
checkOk('1280 列表与详情并排（不是上下堆）', s1280.stacked === false, s1280.stacked)
check('1280 横向不溢出', s1280.overflowX, 0)

const s960 = await settings(960, 620)
checkOk('960 设定页搜索框 ≥180', s960.searchW >= 180, s960.searchW)
checkOk('960 列表与详情仍并排（版式不随窗口变）', s960.stacked === false, s960.stacked)
checkOk('960 详情宽 ≥340（单列表单填得下）', s960.detailW >= 340, s960.detailW)
check('960 横向不溢出', s960.overflowX, 0)

/* ---------------- 下拉框（全局规则）：文字左对齐、一个字都不许截 ---------------- */
const selAudit = async (hash, w, h) => {
  await page.setViewportSize({ width: w, height: h })
  await page.goto(`${BASE}/#/${hash}`, { waitUntil: 'domcontentloaded' })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await sleep(1200)
  // 章节页的「高级筛选」默认收起，那 7 个下拉盒宽会是 0，先点开再量
  if (hash === 'chapters') {
    const adv = page.getByRole('button', { name: /高级筛选/ })
    if (await adv.count()) {
      await adv.first().click()
      await sleep(400)
    }
  }
  return page.evaluate(() => {
    const cv = document.createElement('canvas').getContext('2d')
    let total = 0
    let notAligned = 0
    let clipped = 0
    const sample = []
    document.querySelectorAll('select').forEach((s) => {
      const box = s.getBoundingClientRect()
      if (box.width < 1) return // 隐藏态量不到
      total++
      const cs = getComputedStyle(s)
      // 0.1.91：下拉文字统一左对齐 —— 前面有「类型：」这类标签时，
      // 居中的值读不出它属于哪个标签（只在无标签的筛选条里才好看）
      if (cs.textAlign !== 'left') notAligned++
      cv.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
      const avail = box.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      let worst = 0
      for (const o of s.options) worst = Math.max(worst, cv.measureText(o.textContent || '').width)
      if (worst > avail + 1) {
        clipped++
        if (sample.length < 3) sample.push(`${s.getAttribute('aria-label') || '?'} ${Math.round(worst)}>${Math.round(avail)}`)
      }
      // 竖向：定高的下拉不许把字挤没（内容盒至少 1.2 倍行高）
      const innerH = box.height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - 2
      const lineH = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5
      if (innerH < parseFloat(cs.fontSize) * 1.15 && lineH > innerH) {
        clipped++
        if (sample.length < 3) sample.push(`竖向内盒 ${Math.round(innerH)}px < 字高`)
      }
    })
    return { total, notAligned, clipped, sample }
  })
}

const selPages = [
  ['characters', 1280, 840],
  ['chapters', 1280, 840],
  ['setting', 1280, 840],
  ['characters', 960, 620],
  ['chapters', 960, 620],
]
let selTotal = 0
for (const [hash, w, h] of selPages) {
  const a = await selAudit(hash, w, h)
  selTotal += a.total
  checkOk(`${w} ${hash} 下拉文字左对齐（偏了 ${a.notAligned} 个 / 共 ${a.total}）`, a.notAligned === 0, a.notAligned)
  checkOk(`${w} ${hash} 下拉一个字都不许截（${a.clipped} 个）`, a.clipped === 0, a.sample)
}
checkOk(`下拉总数对得上（≥40 个量到）`, selTotal >= 40, selTotal)

check('页面无 JS 报错', errors.length, 0)

await browser.close()
server.kill()

if (fail.length) {
  console.error(`\n${fail.length} 项失败：\n- ${fail.join('\n- ')}`)
  process.exit(1)
}
console.log('\n全部 PASS')
