/**
 * 定稿截图：选题 / 方向 / 正文 × 空态 / 满态 × 1440 / 1280 / 960，共 18 张，存 docs/shots/。
 * 跑法：先 npm run build，再 cd e2e && node shots-doc.mjs
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { chromiumLaunchOptions } from './chromium.mjs'
import { enterWorkbench } from './enter.mjs'

const require = createRequire(import.meta.url)
const root = path.resolve(import.meta.dirname, '..')
const OUT = path.join(root, 'docs', 'shots')
const PORT = Number(process.env.NF_SHOTS ?? 4357)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
fs.mkdirSync(OUT, { recursive: true })

const server = spawn(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
process.on('exit', () => { if (!server.killed) server.kill() })
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(BASE)).ok) break } catch { await sleep(250) }
}

const { chromium } = require('playwright')
const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })

async function seed(page, full) {
  await page.goto(BASE)
  await page.evaluate(async (isFull) => {
    localStorage.setItem('nf:sync-token', 'e2e')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    await new Promise((resolve) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const now = Date.now()
        const tx = db.transaction(['projects', 'direction', 'topicBoards', 'chapters', 'volumes'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1,
          gid: crypto.randomUUID(),
          title: isFull ? '规则怪谈那本' : '新书',
          genreGroup: isFull ? '都市' : '',
          subGenres: isFull ? ['都市异能'] : [],
          tags: isFull ? ['规则怪谈', '无女主'] : [],
          pitch: isFull ? '一个被规则怪谈卷进夜班的便利店店员，只能靠卖货换线索。' : '',
          channel: isFull ? '男频免费' : '',
          targetWords: isFull ? 2000000 : 0,
          chapterWords: isFull ? 2000 : 0,
          dailyWords: isFull ? 6000 : 0,
          stockWords: isFull ? 150000 : 0,
          createdAt: now,
          updatedAt: now,
        })
        {
          const para = '便利店的灯在凌晨三点会自己闪两下。他数过，不多不少，两下。第三下的时候，货架上的关东煮自己开了盖。'
          const mk = (id, index, title, content) => ({
            id, gid: crypto.randomUUID(), projectId: 1, index, title,
            goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [],
            wordTarget: 2000, content, status: content ? 'draft' : 'todo', storyDay: index,
            createdAt: now, updatedAt: now,
          })
          tx.objectStore('volumes').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第一卷 夜班', fromChapter: 1, toChapter: 3, createdAt: now, updatedAt: now })
          tx.objectStore('chapters').put(mk(1, 1, isFull ? '第三只货架' : '第一章', isFull ? Array.from({ length: 16 }, () => para).join('\n\n') : ''))
          tx.objectStore('chapters').put(mk(2, 2, '夜班守则', isFull ? Array.from({ length: 8 }, () => para).join('\n\n') : ''))
          tx.objectStore('chapters').put(mk(3, 3, '换班的人', ''))
        }
        if (isFull) {
          tx.objectStore('topicBoards').put({
            projectId: 1,
            rings: { topic: 20, selling: 18, competition: 15, compliance: 20 },
            scans: [
              { platform: '番茄', genre: '都市异能', book: '夜班守则', point: '规则怪谈', hook: '悬念钩', pace: '快' },
              { platform: '七猫', genre: '都市异能', book: '便利店怪谈', point: '经营流', hook: '危机钩', pace: '中' },
              { platform: '起点', genre: '都市异能', book: '我在怪谈里做账', point: '账本爽点', hook: '反转钩', pace: '快' },
            ],
            risks: ['开场拖沓'],
            updatedAt: now,
          })
          tx.objectStore('direction').put({
            projectId: 1,
            pov: '第三人称限知',
            structure: '单线推进',
            tone: '冷幽默',
            style: '口语短句',
            mainPleasure: '规则破解',
            mainHook: '悬念钩',
            likeWhat: '《我在便利店收规则怪谈的租》',
            different: '爽点落在账本和库存上，不靠战斗力',
            oneLine: '一个只能靠卖货换线索的夜班店员，在规则怪谈里做账。',
            discipline: ['不写超过 300 字的设定说明文', '不让主角连续两章被动挨打', '不为了让读者爽而让反派降智'],
            note: '这次想试单线，写到 20 章回来复盘。',
            pillars: { 'core.theme': '不肯认命', 'aud.platform': '番茄' },
            updatedAt: now,
            version: 3,
            history: [],
          })
        }
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      }
      r.onerror = () => resolve(false)
    })
  }, full)
  await sleep(500)
  await page.reload()
  await enterWorkbench(page)
}

const shot = async (page, name, width) => {
  await page.setViewportSize({ width, height: 1000 })
  await sleep(500)
  const h = await page.evaluate(() => {
    const m = document.getElementById('main')
    return m ? m.scrollHeight : 1000
  })
  await page.setViewportSize({ width, height: Math.min(Math.max(h + 24, 800), 4200) })
  await sleep(400)
  await page.evaluate(() => document.getElementById('main')?.scrollTo({ top: 0 }))
  await sleep(300)
  const file = path.join(OUT, `${name}.png`)
  await page.screenshot({ path: file, fullPage: false })
  console.log(`${name}.png  ${width}×${Math.min(Math.max(h + 24, 800), 4200)}`)
}

for (const full of [false, true]) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  await seed(page, full)
  for (const w of [1440, 1280, 960]) {
    await page.goto(`${BASE}/#/setup`)
    await page.waitForSelector('#sec-genre', { timeout: 20000 })
    await sleep(400)
    await shot(page, `setup-${full ? 'full' : 'empty'}-${w}`, w)
  }
  for (const w of [1440, 1280, 960]) {
    await page.goto(`${BASE}/#/direction`)
    await page.waitForSelector('#sec-pov', { timeout: 20000 })
    await sleep(400)
    await shot(page, `direction-${full ? 'full' : 'empty'}-${w}`, w)
  }
  /* 正文页是「一屏定高」的页面（h-[calc(100vh-3.5rem)]），不能用 shot() 那套按内容撑高：
     撑高之后正文区会跟着长，拍出来的图不是作者真看到的那一屏。这里按窗口高度直接拍。 */
  for (const [w, h] of [[1440, 900], [1280, 840], [960, 620]]) {
    await page.goto(`${BASE}/#/manuscript`)
    await page.waitForSelector('#manuscript-body', { timeout: 20000 })
    await page.setViewportSize({ width: w, height: h })
    await sleep(700)
    const name = `manuscript-${full ? 'full' : 'empty'}-${w}`
    await page.screenshot({ path: path.join(OUT, `${name}.png`) })
    console.log(`${name}.png  ${w}×${h}`)
  }
  await ctx.close()
}

await browser.close()
server.kill()
console.log('18 张已写入 docs/shots/（选题 6 + 方向 6 + 正文 6）')
process.exit(0)
