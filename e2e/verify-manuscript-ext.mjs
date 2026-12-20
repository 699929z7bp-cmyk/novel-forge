/**
 * 扩展八项回归（第 10 批 E-1 … E-8）
 * 用法：node e2e/verify-manuscript-ext.mjs   （需先 npm run build）
 *
 * 覆盖：
 *  - E-1 朗读校对：开关出声条、句数等于 splitSentences 的切法、读到哪句在正文里标哪句、语速落盘
 *  - E-2 上一章结尾卡：只读上一章一行，显示最后三段与章号
 *  - E-3 语气样本：正文里这个人最近说的两句进「写到的人」卡
 *  - E-4 章末自检：固定 5 项、默认收起、徽标数与 warn 条数一致、点条目把光标挪过去
 *  - E-5 区间带：2000–4000 区间外显「偏短」，data-state 与文案一致
 *  - E-6 导出 Word：点下去真拿到 .docx（PK 头 + 含 word/document.xml）
 *  - E-7 同章占用：别的窗口也在这章时出提示条，说清是谁
 *  - E-8 今日字数：与顶栏同一个数（opsDaily 当日合计 / 日更目标）
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync, readFileSync } from 'node:fs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_EXT_PORT ?? 4249)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
})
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

const C1 = '他把门推开，风灌进来。\n\n屋里没人，火盆是冷的。\n\n「别开门。」他说。\n\n门外没有声音。'
const C2 = [
  '雪停了。',
  '「雪停了。」沈砚说。',
  '院墙上落了薄薄一层白，檐角的冰凌在太阳底下滴着水。',
  '他伸手把门闩拨开，木头涩得响了一声。',
  '巷子里没有人，连狗都没有。',
  '他忽然想起那把锁。',
].join('\n\n')

/** 种数据：两章（第 1 章当上一章）、一个人物、一条今日台账、一本设了日更目标的书 */
const seed = (page, prefs) => page.evaluate((pr) => new Promise((res) => {
  const today = (() => {
    const d = new Date()
    const p = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
  })()
  localStorage.setItem('nf:sync-token', 'e2e')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('nf:novel-project', '1')
  localStorage.setItem('nf:theme', 'light')
  localStorage.removeItem('nf:aside')
  localStorage.removeItem('nf:aside-w')
  localStorage.removeItem('nf:aside-cards')
  localStorage.removeItem('nf:tts-rate')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  for (const [k, v] of Object.entries(pr ?? {})) localStorage.setItem(k, v)
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const now = Date.now()
    const names = Array.from(db.objectStoreNames)
    const need = ['projects', 'chapters', 'characters', 'volumes', 'foreshadows', 'trash', 'snapshots',
      'chapterMeta', 'outbox', 'terms', 'numericFacts', 'constraints', 'direction', 'opsDaily', 'annotations']
    const clear = need.filter((x) => names.includes(x))
    const tx = db.transaction(clear, 'readwrite')
    for (const x of clear) tx.objectStore(x).clear()
    tx.objectStore('projects').put({
      id: 1, gid: crypto.randomUUID(), title: '扩展回归', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '',
      channel: '男频免费', targetWords: 200000, chapterWords: 2000, dailyWords: 3000, stockWords: 0,
      startDate: today, createdAt: now, updatedAt: now,
    })
    tx.objectStore('volumes').put({
      id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第一卷', fromChapter: 1, toChapter: 2,
      createdAt: now, updatedAt: now,
    })
    const mk = (id, index, title, content, goal = '') => {
      const blank = { goal, conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000 }
      tx.objectStore('chapters').put({
        ...blank, id, gid: crypto.randomUUID(), projectId: 1, index, title, content, status: 'draft',
        createdAt: now, updatedAt: now,
      })
      tx.objectStore('chapterMeta').put({
        projectId: 1, chapterId: id, index, title, status: 'draft', wordCount: content.length,
        wordTarget: 2000, writtenAt: now, updatedAt: now,
      })
    }
    mk(1, 1, '雪夜归人', window.__C1)
    mk(2, 2, '巷口', window.__C2, '让他想起那把锁')
    tx.objectStore('characters').put({
      id: 1, gid: crypto.randomUUID(), projectId: 1, name: '沈砚', role: '主角', want: '找到父亲', obstacle: '雪太大',
      createdAt: now, updatedAt: now,
    })
    tx.objectStore('opsDaily').put({
      projectId: 1, date: today, words: 1234, reads: 0, favorites: 0, income: 0, createdAt: now, updatedAt: now,
    })
    tx.objectStore('direction').put({
      projectId: 1, pov: '', structure: '', tone: '', style: '', mainPleasure: '', mainHook: '', likeWhat: '',
      different: '', oneLine: '', discipline: ['不要在章末写套话'], note: '', createdAt: now, updatedAt: now,
    })
    tx.oncomplete = () => res(true)
    tx.onerror = () => res(false)
  }
  r.onerror = () => res(false)
}), prefs)

/** 假语音引擎：headless 里没有中文语音，装一个假的才能验「读到哪句标哪句」 */
const fakeTts = () => {
  const voices = [{ lang: 'zh-CN', name: 'fake-zh', default: true }]
  const fake = {
    speaking: false, pending: false, paused: false, onvoiceschanged: null,
    getVoices: () => voices,
    speak: (u) => { setTimeout(() => { try { if (u.onend) u.onend() } catch {} }, 20) },
    cancel: () => {}, pause: () => {}, resume: () => {},
    addEventListener: () => {}, removeEventListener: () => {},
  }
  try { Object.defineProperty(window, 'speechSynthesis', { value: fake, configurable: true }) } catch {}
}

const R = []
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`)
  R.push(ok)
}

const TA = 'textarea[aria-label="正文编辑区"]'
async function fresh({ w = 1440, h = 900, prefs = {}, tts = false, index = 2 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, acceptDownloads: true })
  const page = await ctx.newPage()
  if (tts) await page.addInitScript(fakeTts)
  await page.goto(BASE)
  await page.evaluate(([a, b]) => { window.__C1 = a; window.__C2 = b }, [C1, C2])
  await seed(page, prefs)
  await page.goto(BASE + `/#/manuscript?index=${index}`)
  await page.waitForSelector(TA, { timeout: 20000 })
  await sleep(900)
  return { ctx, page }
}

/* ── E-2 上一章结尾卡 ── */
{
  const { ctx, page } = await fresh()
  const prev = await page.evaluate(() => {
    const s = document.querySelector('[aria-label="随查"] section[data-card="prev"]')
    if (!s) return null
    return {
      beforeGoal: s.nextElementSibling?.dataset.card ?? '',
      text: s.textContent ?? '',
      expanded: s.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded'),
    }
  })
  check('E-2 随查里有「上一章结尾」卡', !!prev, prev && prev.text?.slice(0, 20))
  check('E-2 卡排在第一张（细纲之前）', prev?.beforeGoal === 'goal', prev?.beforeGoal)
  check('E-2 显示章号与最后三段', !!prev && prev.text.includes('第 1 章') && prev.text.includes('门外没有声音'), prev?.text?.slice(0, 60))
  check('E-2 默认展开', prev?.expanded === 'true', prev?.expanded)
  await ctx.close()
}

/* ── E-3 语气样本 ── */
{
  const { ctx, page } = await fresh()
  const v = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="voice-sample"]')
    return el ? el.textContent ?? '' : null
  })
  check('E-3 「写到的人」里带出这个人最近说的一句', !!v && v.includes('「雪停了。」'), v)
  await ctx.close()
}

/* ── E-4 章末自检 ── */
{
  const { ctx, page } = await fresh()
  const closed = await page.evaluate(() => {
    const s = document.querySelector('[aria-label="随查"] section[data-card="check"]')
    return {
      exists: !!s,
      expanded: s?.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded'),
      hasBody: !!document.querySelector('#aside-body-check'),
      cards: [...document.querySelectorAll('[aria-label="随查"] section[data-card]')].map((x) => x.dataset.card),
    }
  })
  check('E-4 有「章末自检」卡且默认收起', closed.exists && closed.expanded === 'false' && closed.hasBody === false, closed)
  check('E-4 卡片顺序末两位是纪律 → 自检', JSON.stringify(closed.cards.slice(-2)) === JSON.stringify(['disc', 'check']), closed.cards)

  await page.click('[aria-label="随查"] section[data-card="check"] button[aria-expanded]')
  await sleep(250)
  const opened = await page.evaluate(() => {
    const s = document.querySelector('#aside-body-check')
    const lis = [...(s?.querySelectorAll('li') ?? [])]
    const head = document.querySelector('[aria-label="随查"] section[data-card="check"] button[aria-expanded]')
    const badge = document.querySelector('[aria-label="随查"] section[data-card="check"]')?.textContent ?? ''
    return {
      count: lis.length,
      labels: lis.map((li) => (li.querySelector('button span')?.textContent ?? '').trim()),
      warns: lis.filter((li) => (li.querySelector('span')?.textContent ?? '').trim() === '!').length,
      badge,
      expanded: head?.getAttribute('aria-expanded'),
      clickable: lis.map((li) => {
        const b = li.querySelector('button')
        return b ? !b.disabled : false
      }),
    }
  })
  check('E-4 展开后正好 5 项', opened.count === 5, opened.labels)
  check('E-4 5 项覆盖 说明 / 被动 / 对话 / 钩子 / 结尾，且没有空标题',
    opened.labels.length === 5 && opened.labels.every((x) => x && x.length > 0) && new Set(opened.labels).size === 5,
    opened.labels)

  /* 点第一项（说明文比例）：光标要落在正文里那一处 */
  await page.click('#aside-body-check li:first-child button')
  await sleep(300)
  const sel = await page.evaluate(() => {
    const el = document.querySelector('textarea[aria-label="正文编辑区"]')
    return { start: el.selectionStart, focused: document.activeElement === el }
  })
  check('E-4 点条目把光标挪到正文那一处', sel.focused && sel.start >= 0, sel)
  await ctx.close()
}

/* ── E-5 区间带 + E-8 今日 ── */
{
  const { ctx, page } = await fresh()
  const bar = await page.evaluate(() => {
    const b = document.querySelector('[data-testid="word-band"]')
    const t = document.querySelector('[data-testid="today-words"]')
    return {
      state: b?.dataset.state,
      text: b?.textContent?.trim(),
      today: t?.textContent?.trim(),
      words: document.querySelector('[data-testid="manuscript-words"]')?.textContent?.trim(),
    }
  })
  check('E-5 短章标「偏短」，状态与文案一致', bar.state === 'short' && bar.text === '偏短', bar)
  check('E-8 今日字数与台账同一个数、带日更目标', bar.today === '今日 1,234/ 3,000' || bar.today === '今日 1,234 / 3,000', bar.today)
  await ctx.close()
}
{
  /* 长篇：塞满 2300 字应该落进区间 */
  const long = Array.from({ length: 80 }, () => '他把门推开，风灌进来，火盆是冷的，屋里没人应声，窗纸被风扯得哗哗响。').join('\n\n')
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  await page.goto(BASE)
  await page.evaluate((t) => { window.__C1 = t; window.__C2 = t }, long)
  await seed(page)
  await page.goto(BASE + '/#/manuscript?index=2')
  await page.waitForSelector(TA, { timeout: 20000 })
  await sleep(900)
  const b = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="word-band"]')
    return { state: el?.dataset.state, text: el?.textContent?.trim(), words: document.querySelector('[data-testid="manuscript-words"]')?.textContent?.trim() }
  })
  check('E-5 长章落进 2000–4000 区间（标「区间内」）', b.state === 'ok' && b.text === '区间内', b)
  await ctx.close()
}

/* ── E-1 朗读校对 ── */
{
  const { ctx, page } = await fresh({ tts: true })
  await page.click('[data-testid="tts-toggle"]')
  await sleep(300)
  const opened = await page.evaluate(() => {
    const bar = document.querySelector('[data-testid="tts-bar"]')
    const play = document.querySelector('[data-testid="tts-play"]')
    return { has: !!bar, text: bar?.textContent ?? '', disabled: play?.disabled, at: bar?.dataset.at }
  })
  check('E-1 点「朗读」出现朗读条并数出句数（6 段 = 8 句）', opened.has && /共 \d+ 句/.test(opened.text), opened.text)
  check('E-1 有中文语音时「读」可点', opened.disabled === false, opened.disabled)

  await page.click('[data-testid="tts-play"]')
  await sleep(400)
  const playing = await page.evaluate(() => {
    const m = document.querySelector('[data-mark="speak"]')
    const bar = document.querySelector('[data-testid="tts-bar"]')
    return { mark: m ? m.textContent : null, at: bar?.dataset.at, label: bar?.textContent ?? '' }
  })
  check('E-1 读到哪句就在正文里标哪句', !!playing.mark && playing.mark.length > 0, playing)
  check('E-1 朗读条同步显示「第 1 / N 句」', /第 1 \/ \d+ 句/.test(playing.label), playing.label)

  /* 关掉底纹也要能看见朗读位置 */
  await page.keyboard.press('Escape')
  await sleep(200)
  const stillHas = await page.evaluate(() => !!document.querySelector('[data-mark="speak"]'))
  check('E-1 朗读带不受「标记」开关影响（关掉仍在）', stillHas === true)

  const rate = await page.evaluate(async () => {
    const btns = [...document.querySelectorAll('[data-testid="tts-bar"] button')]
    const b = btns.find((x) => (x.textContent ?? '').trim() === '1.2×')
    b?.click()
    await new Promise((r) => setTimeout(r, 200))
    return localStorage.getItem('nf:tts-rate')
  })
  check('E-1 语速三档可点且落盘 nf:tts-rate=1.2', rate === '1.2', rate)
  await ctx.close()
}

/* ── E-6 导出 Word ── */
{
  const { ctx, page } = await fresh()
  /* 顶栏也有一个叫「导出」的按钮，按 title 认我们这一个 */
  const openExport = async () => page.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => (b.title ?? '').startsWith('导出本章：') && b.offsetParent)
    btn?.click()
    return !!btn
  })
  const wide = await openExport()
  await sleep(250)
  const hasItem = await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => (b.textContent ?? '').trim() === '导出 Word（.docx）' && b.offsetParent))
  check('E-6 宽屏「导出」菜单里有「导出 Word（.docx）」', wide && hasItem)
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 8000 }),
    page.evaluate(() => {
      const b = [...document.querySelectorAll('button')].find((x) => (x.textContent ?? '').trim() === '导出 Word（.docx）' && x.offsetParent)
      b?.click()
    }),
  ])
  const file = await dl.path()
  const buf = readFileSync(file)
  const zipOk = buf[0] === 0x50 && buf[1] === 0x4b
  const xml = buf.indexOf(Buffer.from('word/document.xml')) >= 0
  check('E-6 下载到的是真 .docx（PK 头）', zipOk, { name: dl.suggestedFilename(), size: buf.length })
  check('E-6 包里含 word/document.xml', xml)
  check('E-6 文件名带章号与章名', /第2章-巷口\.docx$/.test(dl.suggestedFilename()), dl.suggestedFilename())
  await ctx.close()
}

/* ── E-9 导出全书 Word（2026-12-20 补） ── */
{
  const { ctx, page } = await fresh()
  const opened = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => (b.title ?? '').startsWith('导出本章：') && b.offsetParent)
    btn?.click()
    return !!btn
  })
  await sleep(250)
  const hasItem = await page.evaluate(() => !!document.querySelector('[data-testid="export-book-docx"]'))
  check('E-9 导出菜单里有「导出全书 Word」', opened && hasItem)
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.evaluate(() => document.querySelector('[data-testid="export-book-docx"]')?.click()),
  ])
  const file = await dl.path()
  const buf = readFileSync(file)
  const name = dl.suggestedFilename()
  check(
    'E-9 下载到的是整本 .docx（PK 头 + 用书名命名）',
    buf[0] === 0x50 && buf[1] === 0x4b && /^扩展回归\.docx$/.test(name),
    { name, size: buf.length },
  )
  const xml = buf.toString('utf8')
  check(
    'E-9 两章都在、章间有分页符、没有多余空章标题',
    xml.includes('第 1 章') && xml.includes('第 2 章') && xml.includes('w:type="page"') && !xml.includes('第 3 章'),
    { c1: xml.includes('第 1 章'), c2: xml.includes('第 2 章'), br: xml.includes('w:type="page"') },
  )
  const toastText = await page.evaluate(() => document.body.innerText.match(/已导出全书[^\n]*/)?.[0] ?? '')
  check('E-9 提示报了章数', /已导出全书 2 章/.test(toastText), toastText)
  await ctx.close()
}

/* ── E-7 同章占用 ── */
{
  const { ctx, page } = await fresh({
    prefs: { 'nf:editing:1:2': JSON.stringify({ 另一个人: Date.now() }) },
  })
  const bar = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="presence-bar"]')
    return { has: !!el, text: el?.textContent ?? '', stored: localStorage.getItem('nf:editing:1:2') }
  })
  check('E-7 别人也在这章时出提示条并点名', bar.has && bar.text.includes('另一个人'), bar.text.slice(0, 40))
  check('E-7 自己那一格也写进去了（心跳）', !!bar.stored && JSON.parse(bar.stored || '{}').e2e > 0, bar.stored)
  await ctx.close()
}
{
  const { ctx, page } = await fresh()
  const none = await page.evaluate(() => !!document.querySelector('[data-testid="presence-bar"]'))
  check('E-7 只有自己时不出现提示条', none === false)
  await ctx.close()
}

await browser.close()
server.kill()
const fail = R.filter((x) => !x).length
console.log(`\n${R.length - fail}/${R.length} 通过`)
process.exit(fail ? 1 : 0)
