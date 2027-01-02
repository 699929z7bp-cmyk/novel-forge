/**
 * 选题页整页截图（第五批）。跑法：先 npx vite build，再 node e2e/shots-setup.mjs
 *
 * 为什么要单独的脚本：`page.screenshot({ fullPage: true })` 只能截「文档」的滚动区，
 * 而本应用的滚动容器是 #main（height:100% + overflow-y:auto），文档本身不滚。
 * 第四批直接对 #main 截 fullPage，拿到的其实还是视口高度——`批4-满态-整页-1440.png`
 * 与普通截图字节数完全相同（838489B），就是这个 bug 的证据。
 *
 * 这里的做法：把 #main 到 <html> 这一串祖先的 height / max-height / overflow 全部放开，
 * 让页面真的「长」成一整页，再把视口高度撑到内容高度，最后 fullPage 截。
 * 截完用 PNG 头里的像素高跟 DOM 的 scrollHeight 对账：对不上就报错，
 * 免得再交出一张「看着像整页、其实只有一屏」的图。
 */
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const OUT = path.join(root, 'docs', '审图-2027-01-02')
const PORT = Number(process.env.NF_SHOTS_SETUP ?? 4356)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
})
process.on('exit', () => {
  if (!server.killed) server.kill()
})
let up = false
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(BASE)).ok) {
      up = true
      break
    }
  } catch {
    await sleep(250)
  }
}
if (!up) {
  console.error(`preview 没起来（端口 ${PORT}）`)
  process.exit(1)
}

mkdirSync(OUT, { recursive: true })

/** 放开 #main 及其祖先的高度/滚动约束，让整页真的展开 */
const UNCLAMP = () => {
  const main = document.getElementById('main')
  if (!main) return { ok: false, why: 'no #main', height: 0 }
  const before = main.scrollHeight
  for (let el = main; el && el !== document.documentElement; el = el.parentElement) {
    el.style.height = 'auto'
    el.style.maxHeight = 'none'
    el.style.minHeight = '0'
    el.style.overflow = 'visible'
    el.style.overflowY = 'visible'
  }
  document.documentElement.style.height = 'auto'
  document.body.style.height = 'auto'
  document.body.style.overflow = 'visible'
  const after = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)
  return { ok: true, contentHeight: before, pageHeight: after }
}

/** PNG 头里的像素高（IHDR 第 5-8 字节，大端） */
function pngHeight(file) {
  const b = readFileSync(file)
  return b.readUInt32BE(20)
}

async function seed(page, filled) {
  await page.evaluate(async (isFilled) => {
    localStorage.setItem('nf:sync-token', 'e2e')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    await new Promise((resolve) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const now = Date.now()
        const tx = db.transaction(['projects', 'topicBoards', 'benchmarks'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1,
          gid: crypto.randomUUID(),
          title: isFilled ? '选题整页-满态' : '选题整页-空态',
          genreGroup: isFilled ? '幻想类' : '',
          subGenres: isFilled ? ['玄幻'] : [],
          tags: isFilled ? ['群像', '成长', '无敌流'] : [],
          pitch: isFilled ? '一个被规则怪谈卷进夜班的便利店店员，只能靠卖货换线索' : '',
          channel: isFilled ? '男频' : '',
          platform: isFilled ? '番茄' : '',
          targetWords: isFilled ? 2000000 : 0,
          chapterWords: isFilled ? 3000 : 0,
          dailyWords: isFilled ? 6000 : 0,
          verdict: '',
          createdAt: now,
          updatedAt: now,
        })
        if (isFilled) {
          tx.objectStore('topicBoards').put({
            projectId: 1,
            scans: ['榜一', '榜二', '榜三'].map((book, i) => ({
              platform: '番茄',
              genre: '玄幻',
              book,
              point: `爽点${i}`,
              hook: '开局三章',
              pace: '快',
            })),
            risks: ['题材已过时'],
            updatedAt: now,
          })
          ;['对标甲', '对标乙'].forEach((title, i) => {
            tx.objectStore('benchmarks').put({
              projectId: 1,
              title,
              author: `作者${i}`,
              words: 300,
              status: '连载',
              favorites: 100000,
              firstOrder: 8000,
              dailyWords: 6000,
              chapterWords: 2000,
              rating: 4.5,
              tags: ['群像'],
              blurb: '一句话简介',
              opening: '',
              firstOrderEstimate: false,
              createdAt: now,
              updatedAt: now,
            })
          })
        }
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      }
      r.onerror = () => resolve(false)
    })
  }, filled)
}

const { chromium } = await import('playwright')
const browser = await chromium.launch(chromiumLaunchOptions())
let failures = 0
const rows = []

for (const filled of [false, true]) {
  for (const width of [1440, 1280, 960]) {
    const ctx = await browser.newContext({ viewport: { width, height: 1000 }, deviceScaleFactor: 1 })
    const page = await ctx.newPage()
    await page.goto(BASE)
    await seed(page, filled)
    await sleep(400)
    await page.reload()
    await enterWorkbench(page)
    await page.goto(`${BASE}/#/setup`)
    await page.waitForSelector('#sec-genre', { timeout: 20000 })
    await sleep(500)

    const info = await page.evaluate(UNCLAMP)
    if (!info.ok) {
      console.error('  ✗ 找不到 #main')
      failures++
      await ctx.close()
      continue
    }
    await sleep(250)
    // 视口撑到内容高度：sticky 右栏、fixed 顶栏都按新视口重排，截出来才是「一整页」
    await page.setViewportSize({ width, height: Math.min(info.pageHeight + 24, 8000) })
    await sleep(400)

    const mode = filled ? '满态' : '空态'
    const file = path.join(OUT, `批5-${mode}-${width}-整页.png`)
    await page.screenshot({ path: file, fullPage: true })
    const px = pngHeight(file)
    const dom = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight))
    const bytes = statSync(file).size
    const okShot = px >= dom - 8 && px > 1200
    if (!okShot) failures++
    /* 真整页的高才是「最坏高度」：e2e 里把视口压到 1000 时右栏被 max-h 截断，
       量出来的 1662 是加载状态下的数；放开之后右栏长到自然高度，才是用户滚到底的总长。
       1800 是 L2 的满态 1440 验收线（原 1750，实测真整页已 1742，只剩 8px，抬到 1800 留 58px 余量），
       在这里也守一次 —— 它的本意是「别退回 2000+ 的长页」，不是卡住当下像素。 */
    const overLimit = filled && width === 1440 && dom > 1800
    if (overLimit) {
      failures++
      console.error(`  ✗ 满态 1440 真整页高 ${dom} 超过 1800 验收线`)
    }
    rows.push({ mode, width, dom, px, bytes, ok: okShot })
    console.log(
      `  ${okShot ? '✓' : '✗'} ${mode} ${width}: DOM=${dom}px 图片=${px}px ${(bytes / 1024).toFixed(0)}KB`
    )
    await ctx.close()
  }
}

/* 960 满态的「避雷展开」：L3 把 12 个避雷 chip 收进 <details>，展开态才是这一屏的最高点，
   旧图 `批4-满态-960-展开.png` 早于横条字数进度，已经不能代表现版，这里重拍一张。 */
{
  const width = 960
  const ctx = await browser.newContext({ viewport: { width, height: 1000 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  await page.goto(BASE)
  await seed(page, true)
  await sleep(400)
  await page.reload()
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/setup`)
  await page.waitForSelector('#sec-market', { timeout: 20000 })
  await sleep(500)
  const opened = await page.$$eval('#sec-market details', (els) => {
    els.forEach((d) => {
      d.open = true
    })
    return els.length
  })
  if (!opened) {
    failures++
    console.error('  ✗ #sec-market 里没有 <details>，避雷展开态无从截')
  }
  await sleep(400)
  const info = await page.evaluate(UNCLAMP)
  await sleep(250)
  await page.setViewportSize({ width, height: Math.min(info.pageHeight + 24, 8000) })
  await sleep(400)
  const file = path.join(OUT, `批5-满态-${width}-展开-整页.png`)
  await page.screenshot({ path: file, fullPage: true })
  const px = pngHeight(file)
  const dom = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight))
  const bytes = statSync(file).size
  const okShot = px >= dom - 8 && px > 1200
  if (!okShot) failures++
  rows.push({ mode: '满态-展开', width, dom, px, bytes, ok: okShot })
  console.log(`  ${okShot ? '✓' : '✗'} 满态-展开 ${width}: DOM=${dom}px 图片=${px}px ${(bytes / 1024).toFixed(0)}KB`)
  await ctx.close()
}

await browser.close()
server.kill()

console.log('\n名字 | 宽度 | DOM 高 | 图片高 | 大小')
for (const r of rows) console.log(`${r.mode} | ${r.width} | ${r.dom} | ${r.px} | ${(r.bytes / 1024).toFixed(0)}KB`)
if (failures) {
  console.error(`\n${failures} 张没截成整页`)
  process.exit(1)
}
console.log(`\n全部${rows.length}张都是真整页（图片高 ≥ DOM 高）`)
