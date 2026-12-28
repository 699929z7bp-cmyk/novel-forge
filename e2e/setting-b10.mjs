/**
 * 设定页 · 第 2 批回归（P1-2 / P1-4 / P1-6）。
 *
 * 四件事：
 *   1. 等级表能上下移：顺序真的换、落库顺序跟着换、刷新还在，每级带上稳定 uid
 *   2. 窄窗（960）等级表改两行卡片：名称和能力不在同一行，不出横向滚动
 *   3. 金手指标了不存在的章：自检报红，输入框 max = 全书章数
 *   4. 跨表重名：名词表和人物谱系同名，自检出现「跨表重名」
 *
 * 跑法：npm run test:e2e:setting:b10（先 npm run build）
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4191)
const BASE = `http://127.0.0.1:${PORT}`

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

const { chromium } = await import('playwright')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
})
for (let i = 0; i < 80; i++) {
  try {
    if ((await fetch(BASE)).ok) break
  } catch {
    await sleep(250)
  }
}
process.on('exit', () => !server.killed && server.kill())

const fail = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : `  （应为 ${JSON.stringify(expected)}）`}`)
  if (!ok) fail.push(name)
}
const note = (name, actual) => console.log(`INFO  ${name}: ${JSON.stringify(actual)}`)

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })

async function open({ width = 1280, height = 840, seed = 'tiers' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } })
  await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(async (kind) => {
    localStorage.setItem('nf:theme', 'light')
    localStorage.setItem('nf:sync-token', 's-fake-token')
    localStorage.setItem('nf:active-role', '作者')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    await new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const now = Date.now()
        const base = {
          id: 1,
          gid: crypto.randomUUID(),
          projectId: 1,
          name: '李剑',
          aliases: [],
          role: '主角',
          appearance: '',
          personality: '',
          want: '',
          obstacle: '',
          relationCurve: '',
          catchphrase: '',
          keepsake: '',
          faction: '',
          arc: '',
          firstChapter: null,
          createdAt: now,
          updatedAt: now,
        }
        if (kind === 'tiers') {
          const tx = db.transaction(['projects', 'powerSystems'], 'readwrite')
          tx.objectStore('projects').put({
            id: 1, gid: crypto.randomUUID(), title: '第2批回归', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '',
            channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
            startDate: '2026-01-01', createdAt: now, updatedAt: now,
          })
          tx.objectStore('powerSystems').put({
            projectId: 1,
            tiers: [
              { name: '第一级', mark: '能看见夜', condition: '入门' },
              { name: '第二级', mark: '能改夜', condition: '三年' },
              { name: '第三级', mark: '能借夜', condition: '十年' },
            ],
            advance: '', jumpRule: '', ceiling: '', relation: '', createdAt: now, updatedAt: now,
          })
          tx.oncomplete = res
          return
        }
        const tx = db.transaction(['projects', 'chapters', 'terms', 'characters', 'goldenFingers'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1, gid: crypto.randomUUID(), title: '第2批自检', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '',
          channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
          startDate: '2026-01-01', createdAt: now, updatedAt: now,
        })
        for (let i = 1; i <= 3; i++) {
          tx.objectStore('chapters').put({
            id: i, gid: crypto.randomUUID(), projectId: 1, index: i, title: `第${i}章`, goal: '', conflict: '',
            hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000,
            content: `第 ${i} 章的正文，里面没有出现设定名。`, status: 'draft', createdAt: now, updatedAt: now,
          })
        }
        // 名词表和人物谱系同名：跨表重名
        tx.objectStore('terms').put({
          id: 1, gid: crypto.randomUUID(), projectId: 1, name: '李剑', type: '人物', definition: '一个名词条目',
          aliases: [], note: '', createdAt: now, updatedAt: now, ...(false ? {} : {}),
        })
        tx.objectStore('characters').put(base)
        // 标了第 30 章才第一次用，可全书只有 3 章
        tx.objectStore('goldenFingers').put({
          id: 1, gid: crypto.randomUUID(), projectId: 1, name: '夜班表', ability: '夜里的活都能派给纸人',
          boundary: '', cost: '', growthPath: '', failCondition: '', counter: '',
          revealVolume: 1, awakeningChapter: 30, createdAt: now, updatedAt: now,
        })
        tx.oncomplete = res
      }
    })
  }, seed)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)
  return { ctx, page, errors }
}

const readTiers = (page) =>
  page.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => {
          const req = r.result.transaction('powerSystems').objectStore('powerSystems').get(1)
          req.onsuccess = () => res((req.result?.tiers ?? []).map((t) => ({ name: t.name, uid: Boolean(t.uid) })))
        }
      }),
  )

/* ---------------- 1. 1280：等级表 + 上下移 + 落库 ----------------
   0.4.0 去断点后，等级表在任何窗口都是「名称一行，能力 / 条件第二行并排」，
   不再有 1280 六列一行 —— 六列在详情列里挤不开，这个决定写进了 SettingPage 的注释。 */
{
  const { ctx, page, errors } = await open({ seed: 'tiers' })
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('力量体系')}`, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-tier-row]').first().waitFor({ timeout: 15000 })
  await sleep(600)

  const geo = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('[data-tier-row]')]
    const r0 = rows[0]
    const box = (sel) => {
      const el = r0.querySelector(sel)
      if (!el) return null
      const b = el.getBoundingClientRect()
      return { y: Math.round(b.top), x: Math.round(b.left) }
    }
    return {
      rows: rows.length,
      name: box('input[aria-label*="级名称"]'),
      mark: box('input[aria-label*="标志性能力"]'),
      cond: box('input[aria-label*="晋级条件"]'),
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    }
  })
  note('1280 几何', geo)
  check('1280：三级都在', geo.rows, 3)
  check('1280：名称在第一行', !!(geo.name && geo.mark && geo.cond) && geo.mark.y > geo.name.y, true)
  check('1280：能力与条件在第二行并排', !!geo.mark && !!geo.cond && geo.mark.y === geo.cond.y && geo.cond.x > geo.mark.x, true)
  check('1280：无横向溢出', geo.overflowX <= 0, true)

  const order0 = await page.evaluate(() =>
    [...document.querySelectorAll('[data-tier-row]')].map((r) => r.querySelector('input[aria-label*="级名称"]').value),
  )
  check('初始顺序', order0, ['第一级', '第二级', '第三级'])

  await page.locator('[data-tier-row]').first().locator('button[aria-label*="下移"]').click()
  await sleep(700)
  const order1 = await page.evaluate(() =>
    [...document.querySelectorAll('[data-tier-row]')].map((r) => r.querySelector('input[aria-label*="级名称"]').value),
  )
  check('点「下移」后第 1 位换成第二级', order1, ['第二级', '第一级', '第三级'])
  const saved = await readTiers(page)
  check('落库顺序跟着换', saved.map((t) => t.name), ['第二级', '第一级', '第三级'])
  check('每级都带上了稳定 uid', saved.every((t) => t.uid), true)

  // 第 1 位的「上移」与最后一行的「下移」要禁用
  check('第 1 级的上移禁用', await page.locator('[data-tier-row]').first().locator('button[aria-label*="上移"]').isDisabled(), true)
  check('第 3 级的下移禁用', await page.locator('[data-tier-row]').last().locator('button[aria-label*="下移"]').isDisabled(), true)

  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('[data-tier-row]').first().waitFor({ timeout: 15000 })
  await sleep(600)
  const order2 = await page.evaluate(() =>
    [...document.querySelectorAll('[data-tier-row]')].map((r) => r.querySelector('input[aria-label*="级名称"]').value),
  )
  check('刷新顺序还在（真落库了，不是只改了界面）', order2, ['第二级', '第一级', '第三级'])
  check('1280：无页面异常', errors, [])
  await ctx.close()
}

/* ---------------- 2. 960：两行卡片 ---------------- */
{
  const { ctx, page, errors } = await open({ width: 960, height: 620, seed: 'tiers' })
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('力量体系')}`, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-tier-row]').first().waitFor({ timeout: 15000 })
  await sleep(600)
  const geo = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('[data-tier-row]')]
    const r0 = rows[0]
    const box = (sel) => {
      const el = r0.querySelector(sel)
      if (!el) return null
      const b = el.getBoundingClientRect()
      return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width) }
    }
    return {
      rows: rows.length,
      rowH: Math.round(r0.getBoundingClientRect().height),
      name: box('input[aria-label*="级名称"]'),
      mark: box('input[aria-label*="标志性能力"]'),
      cond: box('input[aria-label*="晋级条件"]'),
      vol: box('input[aria-label*="解锁卷"]'),
      up: box('button[aria-label*="上移"]'),
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    }
  })
  note('960 几何', geo)
  check('960：能力掉到第二行（y 比名称大）', geo.mark.y > geo.name.y, true)
  check('960：条件也在第二行、和能力并排', geo.cond.y === geo.mark.y && geo.cond.x > geo.mark.x, true)
  check('960：卷次和名称同一行（不占第二行）', geo.vol.y === geo.name.y, true)
  check('960：上下移按钮在名称这一行右侧', geo.up.y <= geo.name.y + 8, true)
  check('960：行高够两行（> 80）', geo.rowH > 80, true)
  check('960：无横向溢出', geo.overflowX <= 0, true)
  check('960：无页面异常', errors, [])
  await ctx.close()
}

/* ---------------- 3+4. 金手指章号上限 + 跨表重名 ---------------- */
{
  const { ctx, page, errors } = await open({ seed: 'audit' })
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('金手指')}`, { waitUntil: 'domcontentloaded' })
  await sleep(1200)

  const maxAttr = await page.locator('input[data-setting-field="awakeningChapter"]').first().getAttribute('max')
  check('金手指「首次使用章」的 max = 全书章数 3', maxAttr, '3')

  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
  await sleep(1200)
  // 自检默认收起，先展开
  const expand = page.getByRole('button', { name: /展开/ }).last()
  if (await expand.count()) {
    await expand.click()
    await sleep(500)
  }
  const auditTextOf = () =>
    page.evaluate(() => {
      const sec = [...document.querySelectorAll('section, div')].find((el) => /设定自检/.test(el.textContent ?? ''))
      return sec ? sec.innerText : ''
    })
  let auditText = await auditTextOf()
  note('自检聚合视图', auditText.slice(0, 400))
  check('聚合：「出现太晚」一行带 1 条', /出现太晚\s*1 条/.test(auditText), true)
  check('聚合：「跨表重名」一行带 2 条', /跨表重名\s*2 条/.test(auditText), true)
  check('聚合：预览里直接看到撞的名字（李剑）', /李剑/.test(auditText), true)
  check('聚合：类型行不超过 13 行（45 条也不铺满一屏）', (await page.locator('[data-audit-groups] li').count()) <= 13, true)

  await page.locator('[data-audit-group="late"]').click()
  await sleep(500)
  auditText = await auditTextOf()
  note('点聚合行后的明细', auditText.slice(0, 300))
  check('点「出现太晚」聚合行 → 筛到这一类', /出现太晚/.test(auditText), true)
  check('明细说清「只有 3 章」（不存在的章号）', /只有 3 章/.test(auditText), true)
  await page.getByRole('button', { name: /回到全部类型/ }).click()
  await sleep(400)
  check('点「← 回到全部类型」回到聚合视图', await page.locator('[data-audit-groups]').count(), 1)
  check('无页面异常', errors, [])
  await ctx.close()
}

await browser.close()
server.kill()

console.log(fail.length ? `\n${fail.length} 条未通过：${fail.join(' / ')}` : '\n全部通过')
process.exit(fail.length ? 1 : 0)
