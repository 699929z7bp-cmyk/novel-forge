/**
 * 五支柱「落地检查」冒烟（P1 · 面向资深作家的一批）。
 *
 * 验五件事：
 * 1. 方向页定了第一人称 / 母题「复仇」/ 情绪内核「肃杀」/ 三条卖点，
 *    正文四条规则各踩一次，总览第 4 格「定调落地」报 4 条；
 * 2. 点这一格直接落到 /revision?type=pillar，四条的标题都在，且只列这一类；
 * 3. 修订页类型 chip 变成 5 个，「定调」那格数字与总览一致；
 * 4. 刷新不丢；把方向删掉（等于没定调）整类不跑，总览改口「干净 0」；
 * 5. 全程无未捕获异常。
 *
 * 跑法：先 npm run build，再 node e2e/verify-pillar-checks.mjs
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_PC_ST ?? 4353)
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
  console.error('preview 没起来')
  process.exit(1)
}

let chromium
try {
  ;({ chromium } = await import('playwright'))
} catch {
  console.error('缺 playwright')
  process.exit(1)
}
const pdir = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const exe =
  process.env.NF_CHROMIUM ||
  (existsSync(pdir)
    ? readdirSync(pdir)
        .filter((d) => /^chromium-\d+$/.test(d))
        .sort((a, b) => b.split('-')[1] - a.split('-')[1])
        .map((d) => path.join(pdir, d, 'chrome-win64', 'chrome.exe'))
        .find(existsSync)
    : null)

const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) })
const R = []
const check = (n, a, e) => {
  const ok = JSON.stringify(a) === JSON.stringify(e)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}: ${JSON.stringify(a)}${ok ? '' : ` (应为 ${JSON.stringify(e)})`}`)
  R.push(ok)
}

/** 四段正文：①我 ②全是他（踩人称规则）③我 ④出现母题。都 ≥100 字，且不含肃杀词与卖点词 */
const T1 =
  '我握着那把修了半年的剑，站在山门外的雪地里等天亮。风把袖子吹得贴在身上，我想起师父说过的话：剑要修得直，人要站得稳。' +
  '我把剑举到眼前看了一眼，纹路顺着手腕一直走到剑尖。我深吸一口气，往前迈了一步，脚下的雪被踩出很轻的一声。' +
  '雪落在肩上，我抬手拂了一下，指节有点僵。远处传来打更的声音，一下，又一下。'
const T2 =
  '他从雪地里站起来，把那把剑横在身前。山门上的铜铃被风撞响了三下，他抬头看了一眼，又低下头去。' +
  '他知道今天不会有人来替他说话，也不会有人替他把剑举起来。他往前走了两步，雪一直没到脚踝。' +
  '他把袖口往上卷了卷，露出手腕上那道旧伤。铜铃又响了一声，这一次他没有抬头。'
const T3 =
  '我沿着山路往下走，灯在很远的地方亮着。我把剑收进鞘里，手指在鞘口停了一下，那里有一道旧痕。' +
  '我想起半年前第一次进这道门，身上什么都没有，只有一把钝剑和一句没人信的话。我笑了一下，继续往下走。' +
  '风从背后吹过来，我把领口拢紧，脚步没有停。半山腰有一户人家，窗上透着黄黄的光。'
const T4 =
  '我坐在祠堂的台阶上，把那本旧册子翻到最后一页。上面写着父亲的名字，也写着那场还没结束的复仇。' +
  '我把册子合上，放回原处。雪从屋檐上落下来，落在我的肩上，我没有拂开。我想，这件事总要有人接着做下去。' +
  '我把手放在膝盖上，等雪停下来。祠堂里很安静，只有香灰落下去的声音。'

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))

  await page.goto(BASE)
  await page.evaluate(
    async ({ T1, T2, T3, T4 }) => {
      localStorage.setItem('nf:sync-token', 'e2e')
      localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
      await new Promise((resolve) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => {
          const db = r.result
          const now = Date.now()
          const tx = db.transaction(['projects', 'direction', 'chapters'], 'readwrite')
          tx.objectStore('projects').put({
            id: 1,
            gid: crypto.randomUUID(),
            title: '定调冒烟',
            genreGroup: '玄幻',
            subGenres: ['东方玄幻'],
            tags: ['升级流'],
            pitch: '一个替人修剑的废柴，修出自己的剑心',
            channel: '男频免费',
            targetWords: 1000000,
            chapterWords: 2000,
            dailyWords: 6000,
            createdAt: now,
            updatedAt: now,
          })
          tx.objectStore('direction').put({
            id: 1,
            projectId: 1,
            pov: '第一人称',
            structure: '',
            tone: '',
            style: '',
            mainPleasure: '',
            mainHook: '',
            likeWhat: '',
            different: '',
            oneLine: '一个替人修剑的废柴，修出自己的剑心',
            discipline: [],
            note: '',
            updatedAt: now,
            pillars: {
              'core.theme': '复仇',
              'emo.core': '肃杀',
              'sell.list': '退婚逆袭\n当众打脸\n身份反转',
            },
          })
          const ch = (id, index, content) => ({
            id,
            gid: crypto.randomUUID(),
            projectId: 1,
            index,
            title: `第 ${index} 章`,
            goal: '',
            conflict: '',
            hookType: '',
            pleasureType: '',
            characterIds: [],
            wordTarget: 2000,
            content,
            status: 'draft',
            createdAt: now,
            updatedAt: now,
          })
          const store = tx.objectStore('chapters')
          store.put(ch(1, 1, T1))
          store.put(ch(2, 2, T2))
          store.put(ch(3, 3, T3))
          store.put(ch(4, 4, T4))
          tx.oncomplete = () => resolve(true)
          tx.onerror = () => resolve(false)
        }
        r.onerror = () => resolve(false)
      })
    },
    { T1, T2, T3, T4 },
  )
  await sleep(500)
  await page.reload()
  await enterWorkbench(page)

  /** 总览「写作」区默认收起：点开标题才渲染卡片 */
  const openWriting = async () => {
    for (let i = 0; i < 3; i++) {
      if (await page.locator('[data-testid="ov-pillar-landing"]').isVisible().catch(() => false)) return
      const head = page.getByRole('button', { name: /写作/ }).first()
      await head.click({ timeout: 8000 }).catch((e) => console.log('click fail', String(e).slice(0, 80)))
      await sleep(500)
    }
  }

  /* ---------- 总览第 4 格 ---------- */
  await page.goto(`${BASE}/#/overview`)
  await openWriting()
  await page.waitForSelector('[data-testid="ov-pillar-landing"]', { timeout: 25000 })
  await sleep(6500)
  const tile = await page.locator('[data-testid="ov-pillar-landing"]').innerText()
  check('定调落地报 4 条', /(^|\D)4(\D|$)/.test(tile), true)
  check('徽章说待确认', tile.includes('待确认'), true)
  check('说明写明查哪四类', tile.includes('人称') && tile.includes('母题') && tile.includes('卖点'), true)

  /* ---------- 点格子 → 修订页只看定调 ---------- */
  await page.locator('[data-testid="ov-pillar-landing"]').click()
  await page.waitForURL(/revision\?type=pillar/, { timeout: 15000 })
  await page.waitForSelector('text=前 3 章没碰到主题母题', { timeout: 20000 })
  const body = await page.locator('main').innerText().catch(() => page.locator('body').innerText())
  check('人称口径那条：第 2 章整章没「我」', body.includes('第 2 章按第一人称写，整章却没出现「我」'), true)
  check('情绪内核那条：0/4 章', body.includes('情绪内核「肃杀」只落在 0/4 章'), true)
  check('主题母题那条：前 3 章没碰到', body.includes('前 3 章没碰到主题母题'), true)
  check('黄金三章那条：一条都没兑现', body.includes('黄金三章一条卖点都没兑现（清单 3 条）'), true)
  check('标题写成「定调问题」', body.includes('定调问题'), true)

  /* ---------- 类型 chip 五个，定调那格 4 ---------- */
  const chip = await page
    .locator('div.grid.grid-cols-5 > button')
    .filter({ hasText: '定调' })
    .first()
    .innerText()
  check('chip 定调 = 4', chip.replace(/\s+/g, ''), '定调4')
  // 0.4.4 起五类计数零值是灰格（div，不可点）、非零才是按钮；数格子不数 button
  check('类型 chip 共 5 个', await page.locator('div.grid.grid-cols-5 > *').count(), 5)

  /* ---------- 刷新不丢 ---------- */
  await page.reload()
  await page.waitForSelector('text=前 3 章没碰到主题母题', { timeout: 20000 })
  check('刷新后 URL 仍是定调筛选', page.url().includes('type=pillar'), true)

  /* ---------- 没定调 → 整类不跑，总览改口干净 ---------- */
  await page.evaluate(async () => {
    await new Promise((resolve) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const tx = db.transaction(['direction'], 'readwrite')
        tx.objectStore('direction').clear()
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      }
      r.onerror = () => resolve(false)
    })
  })
  await page.goto(`${BASE}/#/overview`)
  await openWriting()
  await page.waitForSelector('[data-testid="ov-pillar-landing"]', { timeout: 25000 })
  await sleep(6500)
  const tile2 = await page.locator('[data-testid="ov-pillar-landing"]').innerText()
  check('没定调时总览报 0', /(^|\D)0(\D|$)/.test(tile2), true)
  check('没定调时徽章说干净', tile2.includes('干净'), true)

  check('全程无页面异常', errors, [])
  await ctx.close()
} catch (e) {
  console.error('FATAL', e)
  R.push(false)
} finally {
  await browser.close()
}
const p = R.filter(Boolean).length
console.log(`\n===== ${p}/${R.length} PASS =====`)
// preview 子进程会抱住事件循环，必须显式杀掉再退，否则 gate 会挂在这一步
server.kill()
await sleep(300)
process.exit(p === R.length ? 0 : 1)
