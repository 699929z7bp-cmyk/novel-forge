/**
 * 人物页 · B10 回归（C-P1-8 从正文反推人物 / C-P1-9 三样导出）
 *
 *   1  「从正文反推」入口在档案区工具条上，点开是对话框
 *   2  对话框按书写口径挑候选：姓氏 + 称谓 / 姓氏 + 动作；证据、次数、首现章都照实说
 *   3  勾选 → 建人物：只建勾上的，计划首出场章按实测填，三件套留空
 *   4  导出人物清单 CSV：BOM + 17 列（14 档案字段 + 实测三列）
 *   5  导出关系表 CSV：从 / 到 / 关系类型 / 建立章 / 备注
 *   6  导出关系图 PNG：是真 PNG（2 倍图），不是 0 字节、不是透明空图
 *   7  导出关系图 SVG：颜色已固化成真值（没有 var(--…）），带 width/height
 *   8  960×620 不横向溢出、无 JS 报错
 *
 * 跑法：先 npm run build，再 node e2e/character-b10.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4246)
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
const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 }, acceptDownloads: true })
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
      const tx = db.transaction(['projects', 'chapters', 'characters', 'relations'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: 'B10 导出', genreGroup: '仙侠', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      // 正文里放两个「档案里没有」的人：周岚（称谓 + 多次动作）、沈砚（动作）；陆行舟只出现一次，不该进候选
      const texts = [
        '雪还没化。周岚师兄推门进来，抖了抖伞上的雪。沈砚点头，把刀放在桌上。',
        '周岚说了一句：「等」。沈砚转身走了。陆行舟开口，没人接。',
        '天亮了。周岚笑了，抬手推开门。',
      ]
      for (let i = 1; i <= 3; i++) {
        tx.objectStore('chapters').put({
          id: i, gid: crypto.randomUUID(), projectId: 1, index: i, title: `第${i}章`, goal: '', conflict: '',
          hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: texts[i - 1],
          status: 'draft', createdAt: now, updatedAt: now,
        })
      }
      const cast = [
        [1, '主角甲', '主角'],
        [2, '助力乙', '助力者'],
        [3, '顾长风', '主要对手'],
        [4, '白七', '情感线'],
      ]
      for (const [id, name, role] of cast) {
        tx.objectStore('characters').put({
          id, gid: crypto.randomUUID(), projectId: 1, name, aliases: [], role,
          appearance: '', personality: '', want: '', obstacle: '', background: '', relationCurve: '',
          catchphrase: '', keepsake: '', faction: '', arc: '', firstChapter: 1, createdAt: now, updatedAt: now,
        })
      }
      const rels = [
        [1, 1, 2, '师徒', 1, '欠他一命, 又说“不必还”'],
        [2, 1, 3, '对立', 2, ''],
        [3, 2, 4, '盟友', null, ''],
      ]
      for (const [id, fromId, toId, type, sinceChapter, note] of rels) {
        tx.objectStore('relations').put({
          id, gid: crypto.randomUUID(), projectId: 1, fromId, toId, type, sinceChapter, note, createdAt: now, updatedAt: now,
        })
      }
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)
await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.querySelectorAll('[id^="nf-char-"]').length >= 4, { timeout: 20000 })
await sleep(900)

const charCount = async () => page.locator('[id^="nf-char-"]').count()

/* ---------- 1 入口 ---------- */
const openBtn = page.locator('[data-testid="nf-char-reverse-open"]')
ok('档案区工具条有「从正文反推」', (await openBtn.count()) === 1)

/* ---------- 2 对话框：候选与证据 ---------- */
await openBtn.click()
await sleep(700)
const dlg = page.locator('[data-testid="nf-char-reverse-dialog"]')
ok('点开出现对话框', (await dlg.count()) === 1)
const countText = (await page.locator('[data-testid="nf-char-reverse-count"]').innerText()).replace(/\s+/g, ' ')
ok('报出候选条数与已勾数', /找到\s*\d+\s*条候选/.test(countText) && /已勾/.test(countText), countText)
const rowsAll = page.locator('[data-testid="nf-char-reverse-row"]')
const n = await rowsAll.count()
ok('候选不少于 2 条（周岚 / 沈砚）', n >= 2, String(n))

const rowOf = async (name) => {
  const c = page.locator('[data-testid="nf-char-reverse-row"]').filter({ hasText: name })
  return (await c.count()) > 0 ? c.first() : null
}
const zhou = await rowOf('周岚')
ok('周岚进了候选', zhou != null)
const zhouText = zhou ? (await zhou.innerText()).replace(/\s+/g, ' ') : ''
ok('周岚的证据写作「姓氏 + 称谓」', /姓氏 \+ 称谓/.test(zhouText), zhouText.slice(0, 60))
ok('周岚次数 ≥ 3（全书数）', /(?:^|\s)([3-9]|\d\d)(?:\s|$)/.test(zhouText), zhouText)
ok('周岚首现第 1 章', /第 1 章/.test(zhouText), zhouText)
ok('候选里带依据句（引号里那句原文）', zhouText.includes('「') && zhouText.length > 12)
const shen = await rowOf('沈砚')
ok('沈砚进了候选（姓氏 + 动作就够）', shen != null)
ok('只出现一次的陆行舟不给', (await rowOf('陆行舟')) == null)
ok('已登记的人不再出现（顾长风）', (await rowOf('顾长风')) == null)

/* ---------- 3 勾选 → 建人物 ---------- */
const before = await charCount()
await page.getByRole('button', { name: '全不选' }).click()
await sleep(300)
const pickedText = (await page.locator('[data-testid="nf-char-reverse-count"]').innerText()).replace(/\s+/g, ' ')
ok('全不选后已勾 0 条、建人按钮禁用', /已勾\s*0\s*条/.test(pickedText) && (await page.locator('[data-testid="nf-char-reverse-apply"]').isDisabled()), pickedText)
await zhou.locator('[data-testid="nf-char-reverse-pick"]').check()
await sleep(250)
const applyBtn = page.locator('[data-testid="nf-char-reverse-apply"]')
ok('勾一个后按钮写「建 1 个人物」', /建 1 个人物/.test(await applyBtn.innerText()), await applyBtn.innerText())
await applyBtn.click()
await sleep(1200)
ok('对话框关掉了', (await dlg.count()) === 0)
ok('人物数 +1', (await charCount()) === before + 1, `${before} → ${await charCount()}`)
const newCard = page.locator('[id^="nf-char-"]').filter({ hasText: '周岚' }).first()
ok('新卡叫周岚', (await newCard.count()) === 1)
await newCard.locator('button[aria-label^="展开"]').click()
await sleep(400)
await newCard.locator('[data-testid="nf-group-时间标记"] button').first().click()
await sleep(300)
const fcVal = await newCard.locator('input[aria-labelledby$="-firstChapter"], [data-testid="nf-group-时间标记"] input').first().inputValue()
ok('计划首次出场章按实测填成 1', fcVal === '1', fcVal)
const threeHead = (await newCard.locator('[data-testid^="nf-group-"]').nth(0).innerText()).replace(/\s+/g, ' ')
ok('三件套留空（组头 0/3 缺 3 项）', /0\/3/.test(threeHead), threeHead)

/* ---------- 4 人物清单 CSV ---------- */
const grab = async (testid) => {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.locator(`[data-testid="${testid}"]`).click()])
  const p = await dl.path()
  return { name: dl.suggestedFilename(), buf: readFileSync(p) }
}
const charsCsv = await grab('nf-chars-csv')
ok('清单文件名带作品名与「人物清单」', /B10 导出-人物清单-.*\.csv$/.test(charsCsv.name), charsCsv.name)
ok('清单带 UTF-8 BOM', charsCsv.buf[0] === 0xef && charsCsv.buf[1] === 0xbb && charsCsv.buf[2] === 0xbf)
const charsText = charsCsv.buf.toString('utf8').replace(/^\uFEFF/, '')
const charsLines = charsText.trim().split('\r\n')
ok('表头 17 列（14 档案 + 实测三列）', charsLines[0].split(',').length === 17, String(charsLines[0].split(',').length))
ok('表头末尾是实测三列', /正文首现章,正文次数,出场章数$/.test(charsLines[0]), charsLines[0])
ok('5 个人物 = 5 行数据', charsLines.length === 6, String(charsLines.length))
ok('周岚那行在：实测首现 1 / 正文 3 次 / 挂章 0', charsLines.some((l) => l.startsWith('周岚,') && l.endsWith(',1,3,0')), charsLines.find((l) => l.startsWith('周岚,')))

/* ---------- 5 关系表 CSV ---------- */
const relCsv = await grab('nf-relations-csv')
ok('关系表文件名对', /B10 导出-关系表-.*\.csv$/.test(relCsv.name), relCsv.name)
const relLines = relCsv.buf.toString('utf8').replace(/^\uFEFF/, '').trim().split('\r\n')
ok('关系表表头 5 列', relLines[0] === '从,到,关系类型,建立章,备注', relLines[0])
ok('3 条关系 = 3 行', relLines.length === 4, String(relLines.length))
ok('备注里的逗号按 RFC4180 包起来', relLines.some((l) => l.includes('"欠他一命, 又说“不必还”"')), relLines[1])

/* ---------- 6 / 7 关系图 PNG + SVG ---------- */
ok('关系区上方有 PNG 导出按钮', (await page.locator('[data-testid="nf-graph-png"]').count()) === 1)
const png = await grab('nf-graph-png')
ok('PNG 文件名对', /B10 导出-人物关系图-.*\.png$/.test(png.name), png.name)
ok('PNG 是真 PNG（魔数）', png.buf[0] === 0x89 && png.buf.toString('latin1', 1, 4) === 'PNG', png.buf.subarray(0, 4).toString('hex'))
const pngW = png.buf.readUInt32BE(16)
const pngH = png.buf.readUInt32BE(20)
ok('PNG 有实际尺寸（2 倍图，宽 > 900）', pngW > 900 && pngH > 300, `${pngW}×${pngH}`)
ok('PNG 不是空白（> 8KB）', png.buf.length > 8192, String(png.buf.length))

const svg = await grab('nf-graph-svg')
ok('SVG 文件名对', /B10 导出-人物关系图-.*\.svg$/.test(svg.name), svg.name)
const svgText = svg.buf.toString('utf8')
ok('SVG 有 xml 声明与根节点', svgText.startsWith('<?xml') && svgText.includes('<svg'))
ok('SVG 带 width / height（不会退成 300×150）', /<svg[^>]*width="\d+"/.test(svgText) && /<svg[^>]*height="\d+"/.test(svgText))
ok('SVG 颜色已固化成真值（没有 var(--））', !svgText.includes('var(--'), svgText.slice(0, 120))
ok('SVG 垫了底色 rect（贴进文档不透明）', /<rect[^>]*fill="#[0-9a-fA-F]{3,8}"/.test(svgText))

/* ---------- 8 窄窗口 ---------- */
await page.setViewportSize({ width: 960, height: 620 })
await sleep(900)
const ov = await page.evaluate(() => {
  const m = document.querySelector('main') ?? document.documentElement
  return { main: m.scrollWidth - m.clientWidth, doc: document.documentElement.scrollWidth - document.documentElement.clientWidth }
})
ok('960 横向不溢出', ov.main <= 0 && ov.doc <= 0, JSON.stringify(ov))
ok('960 下两个导出按钮还在', (await page.locator('[data-testid="nf-chars-csv"]').count()) === 1)
await page.locator('[data-testid="nf-char-reverse-open"]').click()
await sleep(600)
const dlgBox = await page.locator('[data-testid="nf-char-reverse-dialog"]').boundingBox()
ok('960 下对话框放得进窗口（宽 ≤ 960）', Boolean(dlgBox) && dlgBox.width <= 960, String(Math.round(dlgBox?.width ?? 0)))
ok('页面没有 JS 报错', errors.length === 0, errors.slice(0, 2).join(' | '))

await browser.close()
server.kill()
console.log(fail.length ? `\nFAILED ${fail.length}: ${fail.join(' / ')}` : '\nALL PASS')
process.exit(fail.length ? 1 : 0)
