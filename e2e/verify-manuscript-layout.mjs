/**
 * 正文页布局回归：三档窗口下量布局，并检查「按钮点得到 / 不横向溢出 / 底部不溢出」。
 * 用法：node e2e/verify-manuscript-layout.mjs   （需先 npm run build）
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_LAYOUT_PORT ?? 4214)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
process.on('exit', () => { if (!server.killed) server.kill() })
let up = false
for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE)).ok) { up = true; break } } catch {} await sleep(250) }
if (!up) { console.error('preview 没起来'); process.exit(1) }

const { chromium } = await import('playwright')
const pdir = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const exe = process.env.NF_CHROMIUM || (existsSync(pdir)
  ? readdirSync(pdir).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => b.split('-')[1] - a.split('-')[1])
      .map((d) => path.join(pdir, d, 'chrome-win64', 'chrome.exe')).find(existsSync)
  : null)
const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) })

const LONG = Array.from({ length: 40 }, () => '他推开窗，雪落在青石阶上，一层一层，很快就把脚印盖住了。').join('\n\n')
const seed = (page, text) => page.evaluate((t) => new Promise((res) => {
  localStorage.setItem('nf:sync-token', 'e2e')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('nf:novel-project', '1')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const now = Date.now()
    const names = Array.from(db.objectStoreNames)
    const need = ['projects', 'chapters', 'characters', 'volumes', 'foreshadows', 'trash', 'snapshots', 'chapterMeta', 'outbox']
    const clear = need.filter((x) => names.includes(x))
    const tx = db.transaction(clear, 'readwrite')
    for (const x of clear) tx.objectStore(x).clear()
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '布局回归', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', chapterWords: 2500, createdAt: now, updatedAt: now })
    tx.objectStore('chapters').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '雪落青石阶上他推开窗看见城门外那面旧旗换了颜色', goal: '目标', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2500, content: t, status: 'draft', createdAt: now, updatedAt: now })
    tx.oncomplete = () => res(true)
    tx.onerror = () => res(false)
  }
  r.onerror = () => res(false)
}), text)

const R = []
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`)
  R.push(ok)
}

const probe = (page) => page.evaluate(() => {
  const q = (s) => document.querySelector(s)
  const ta = q('textarea[aria-label="正文编辑区"]')
  const cs = getComputedStyle(ta)
  const rect = ta.getBoundingClientRect()
  const fs = parseFloat(cs.fontSize)
  const lh = parseFloat(cs.lineHeight)
  const main = q('#main')
  /* textarea 现在包在「底纹层 + 正文」的 wrapper 里（第 5 批），closest 会停在那层 wrapper 上，
     它里面没有工具条按钮 —— 按类名找必然全「absent」假通过。
     改成往上找第一个真的装着「Aa」按钮的祖先，结构再怎么套都不会失效。 */
  const col = (() => {
    let el = ta
    while (el && el !== document.body) {
      if ([...el.querySelectorAll('button')].some((b) => (b.textContent || '').trim() === 'Aa')) return el
      el = el.parentElement
    }
    return document.querySelector('#main')
  })()
  /* 「统计」按钮第 6 批已删（底栏本来就有本轮/字数/位置），这里不再检查它 */
  const labels = ['Aa', '专注', '随查', '批注']
  const hits = {}
  for (const t of labels) {
    const b = [...col.querySelectorAll('button')].find((x) => (x.textContent || '').trim() === t)
    if (!b) { hits[t] = 'absent'; continue }
    const r = b.getBoundingClientRect()
    const el = document.elementFromPoint(Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2))
    hits[t] = el && (b === el || b.contains(el)) ? 'ok' : 'covered'
  }
  return {
    vw: innerWidth, vh: innerHeight,
    taW: Math.round(rect.width), taH: Math.round(rect.height),
    chars: Math.round(rect.width / fs), lines: +(rect.height / lh).toFixed(1),
    mainOverflow: main.scrollHeight - main.clientHeight,
    mainHOverflow: main.scrollWidth - main.clientWidth,
    colOverflow: col.scrollWidth - col.clientWidth,
    hits,
    /* 组分隔线：960 折成两行时不能有单吊在行尾的竖线（R2 复验发现） */
    seps: [...document.querySelectorAll('[data-testid="nf-tb-sep"]')].filter((s) => s.offsetParent !== null).length,
    /* R2-2：底栏高度 = 折了几行。960 原本 99px（三行），收掉「本轮时长/速度」后应 ≤80（两行） */
    footerH: Math.round(document.querySelector('[data-testid="ms-footer"]')?.getBoundingClientRect().height ?? -1),
    /* R2-4：进度条这一段曾被压成 1px，里面的「44%」溢出压在「1,120」上（重叠 36–51px）。
       现在带宽底线，且百分比右边到字数左边至少留 8px */
    foot: (() => {
      const f = document.querySelector('[data-testid="ms-footer"]')
      if (!f) return null
      const bar = f.querySelector('div[class*="h-1.5"]')
      const g = document.querySelector('[data-testid="manuscript-goal"]')?.getBoundingClientRect()
      const wb = document.querySelector('[data-testid="manuscript-words"]')?.getBoundingClientRect()
      return {
        h: Math.round(f.getBoundingClientRect().height),
        asideOpen: !!document.querySelector('aside[aria-label="随查"]'),
        barW: bar ? Math.round(bar.getBoundingClientRect().width) : -1,
        goalGap: g && wb ? Math.round(wb.x - g.right) : -999,
      }
    })(),
    /* R2-3：页头章标题原来只有 input 默认 20 字宽（186px），宽屏也 12 字硬切 */
    title: (() => {
      const inp = document.querySelector('input[aria-label="章节标题"]')
      if (!inp) return null
      const b = inp.getBoundingClientRect()
      const fs = parseFloat(getComputedStyle(inp).fontSize)
      const opt = document.querySelector('#ch-opt-1 button, [id^="ch-opt-"]')
      return { w: Math.round(b.width), chars: Math.floor((b.width - 8) / fs), tip: !!inp.getAttribute('title'), optTip: !!opt?.getAttribute('title') }
    })(),
  }
})

for (const [w, h] of [[1440, 900], [1280, 840], [960, 620]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } })
  const page = await ctx.newPage()
  await page.goto(BASE)
  await seed(page, LONG)
  await page.goto(BASE + '/#/manuscript?index=1')
  await page.waitForSelector('textarea[aria-label="正文编辑区"]', { timeout: 20000 })
  await sleep(900)
  const m = await probe(page)
  const tag = `${w}x${h}`
  console.log(`INFO  ${tag}: 纸面 ${m.taW}px×${m.taH}px，${m.chars} 字/行，${m.lines} 行/屏，列溢出 ${m.colOverflow}`)
  check(`${tag} 无横向溢出`, m.mainHOverflow === 0 && m.colOverflow === 0, { main: m.mainHOverflow, col: m.colOverflow })
  check(`${tag} 底部不溢出`, m.mainOverflow === 0, m.mainOverflow)
  check(`${tag} 按钮都点得到`, Object.values(m.hits).every((v) => v === 'ok'), m.hits)
  /* 960 的下限按三栏并排后的真实纸面算：960 - 侧栏 224 - 章列表 210 - 纸边 66 = 460px，
     16px 字下是 28.75 字/行（实测 29）。30 是当年还没有章列表列时的数字，纸面到不了。 */
  const [minLines, minChars] = w >= 1440 ? [20, 38] : w >= 1280 ? [18, 33] : [10, 28]
  check(`${tag} 一屏 ≥${minLines} 行且 ≥${minChars} 字/行`, m.lines >= minLines && m.chars >= minChars, { lines: m.lines, chars: m.chars })
  /* 工具条在 960 也是单行（0.3.x 收口后按钮从 14 个减到 10 个），分隔线不再吊在折行行尾，三档都该在。 */
  check(`${tag} 组分隔线在（2 根）`, m.seps === 2, m.seps)
  /* 行数按「随查当下是不是开着」判：1440 默认就开着，底栏允许两行（R2-4 用换行换掉重叠） */
  const footMax = m.foot.asideOpen || w < 1280 ? 80 : 56
  check(`${tag} 底栏不超过 ${footMax === 56 ? 1 : 2} 行（≤${footMax}px）`, m.foot.h > 0 && m.foot.h <= footMax, { h: m.foot.h, asideOpen: m.foot.asideOpen })
  check(`${tag} 进度百分比不压到字数（间距 ≥8px，条 ≥24px）`, m.foot.goalGap >= 8 && m.foot.barW >= 24, { gap: m.foot.goalGap, barW: m.foot.barW })
  const minTitle = w >= 1280 ? 40 : 24
  check(`${tag} 页头章标题 ≥` + minTitle + ` 字宽且悬停看全名`, !!m.title && m.title.chars >= minTitle && m.title.tip && m.title.optTip, m.title)

  /* 3-1 遗留：窄窗点「随查」不能只亮灯。960 太窄（开了正文只剩 460px 左右），
     应当给一条 1.8s 提示且不亮灯、不出栏；1280 够宽，点了要真的出栏。 */
  const clickAside = () =>
    page.evaluate(() => {
      const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').trim() === '随查')
      if (!b) return 'absent'
      b.click()
      return b.getAttribute('aria-pressed')
    })

  if (w === 960) {
    const before = await clickAside()
    await sleep(150)
    const st = await page.evaluate(() => ({
      hint: document.querySelector('[data-testid="aside-hint"]')?.textContent?.trim() ?? null,
      aside: !!document.querySelector('aside[aria-label="随查"]'),
    }))
    check('960 点随查：给提示、不亮灯、不出栏', !!st.hint && !st.aside && before !== 'true', { ...st, pressed: before })
    await sleep(2200)
    const gone = await page.evaluate(() => !document.querySelector('[data-testid="aside-hint"]'))
    check('960 提示 1.8 秒后自动消失', gone, gone)
  } else {
    /* 1440 默认就常驻着，第一次点击是「收起」；1280 是「打开」。只断言翻转，不假设初始态 */
    const was = await page.evaluate(() => !!document.querySelector('aside[aria-label="随查"]'))
    await clickAside()
    await sleep(250)
    const now = await page.evaluate(() => ({
      aside: !!document.querySelector('aside[aria-label="随查"]'),
      hint: !!document.querySelector('[data-testid="aside-hint"]'),
    }))
    check(`${tag} 点随查能真的开/关`, now.aside !== was && !now.hint, { was, now })
    /* 随查开着时栏宽被吃掉，底栏必须仍然 ≤2 行（R2-2：1280 开栏曾挤成三行 99px） */
    const fh = await page.evaluate(() => Math.round(document.querySelector('[data-testid="ms-footer"]').getBoundingClientRect().height))
    check(`${tag} 随查${now.aside ? '开着' : '收起'}时底栏 ≤2 行`, fh <= (now.aside ? 80 : 56), fh)
  }

  await ctx.close()
}

/* R2-5：四个浮层的键盘闭环 —— Aa / 朗读 / 查找 / 批注 都要能被 Esc 收起，
   并且批注里混进「半截导入」的坏记录时，不许把整页正文拖白。
   高度判据用「Esc 后回到基线 ±6px」，不写死 173px，字号/行距再调也不会假红。 */
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } })
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push(e.message))
  await page.goto(BASE)
  await seed(page, LONG)
  const annOk = await page.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const db = r.result
      if (!db.objectStoreNames.contains('annotations')) return res(false)
      const now = Date.now()
      const tx = db.transaction(['annotations'], 'readwrite')
      const st = tx.objectStore('annotations')
      st.clear()
      for (let i = 0; i < 3; i++) {
        st.put({ gid: crypto.randomUUID(), projectId: 1, chapterNo: 1, start: 4 + i * 20, end: 8 + i * 20,
          anchor: '推开窗', body: '这句留白太长', author: '编辑甲', role: '编辑', status: 'open', createdAt: now, updatedAt: now })
      }
      /* 半截导入的坏记录：没有 anchor / body —— 只该这一行显示成「没有留下正文」 */
      st.put({ gid: crypto.randomUUID(), projectId: 1, chapterNo: 1, start: 0, end: 1,
        author: '导入', role: '编辑', status: 'open', createdAt: now, updatedAt: now })
      tx.oncomplete = () => res(true)
      tx.onerror = () => res(false)
    }
    r.onerror = () => res(false)
  }))
  check('批注样本写入（含 1 条缺 anchor/body 的坏记录）', annOk === true, annOk)

  await page.goto(BASE + '/#/manuscript?index=1')
  await page.waitForSelector('textarea[aria-label="正文编辑区"]', { timeout: 20000 })
  await sleep(900)
  const paper = () => page.evaluate(() => Math.round(document.querySelector('textarea[aria-label="正文编辑区"]')?.clientHeight ?? -1))
  const base = await paper()

  const layer = async (name, open) => {
    const before = await paper()
    await open()
    await sleep(650)
    const opened = await paper()
    await page.keyboard.press('Escape')
    await sleep(650)
    const after = await paper()
    check(`1280 ${name}：开时压纸面、Esc 收回基线`, opened > 0 && opened < before && Math.abs(after - base) <= 6, { before, opened, after, base })
  }

  await layer('Aa 排版面板', () => page.locator('button', { hasText: /^Aa$/ }).first().click())
  await layer('朗读条', () => page.locator('[data-testid="tts-toggle"]').click())
  await layer('查找条（Ctrl+F）', async () => { await page.locator('textarea[aria-label="正文编辑区"]').click(); await page.keyboard.press('Control+f') })

  /* 批注是模态框：正文不消失、框能开、Esc 能关 */
  const beforeAnn = await paper()
  await page.locator('button', { hasText: /^批注/ }).first().click()
  await sleep(800)
  const ann = await page.evaluate(() => ({
    dlg: document.querySelectorAll('[role="dialog"]').length,
    modal: !!document.querySelector('[role="dialog"][aria-modal="true"]'),
    ta: !!document.querySelector('textarea[aria-label="正文编辑区"]'),
    badRow: /（这条批注没有留下正文）/.test(document.body.innerText),
    rows: document.querySelectorAll('li[id^="ann-"]').length,
  }))
  check('1280 批注：模态框打开且正文还在', ann.dlg === 1 && ann.modal && ann.ta && ann.rows >= 4, ann)
  check('1280 批注：缺 anchor/body 的坏记录按「没有留下正文」显示', ann.badRow, ann.badRow)
  await page.keyboard.press('Escape')
  await sleep(600)
  const closed = await page.evaluate(() => ({
    dlg: document.querySelectorAll('[role="dialog"]').length,
    h: Math.round(document.querySelector('textarea[aria-label="正文编辑区"]')?.clientHeight ?? -1),
    crash: /出了点问题/.test(document.body.innerText),
  }))
  check('1280 批注：Esc 关得掉、纸面复原、没有崩白', closed.dlg === 0 && Math.abs(closed.h - beforeAnn) <= 6 && !closed.crash, { ...closed, beforeAnn })
  check('1280 全程无未捕获异常', errs.length === 0, errs.slice(0, 2))

  await ctx.close()
}

await browser.close()
server.kill()
const ok = R.every(Boolean)
console.log(`\n${R.filter(Boolean).length}/${R.length} PASS`)
process.exit(ok ? 0 : 1)
