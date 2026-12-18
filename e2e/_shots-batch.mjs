/**
 * P2-4 多选 + 批量改字段回归：宽表的勾选态、批量操作条、应用落库。
 * 起 vite preview → seed 注入十章 → 勾选首章 → 断言批量条与控件 → 截图。
 * 一次性脚本，不进 CI。
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = 4197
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
    const ch = (id, index, title, hookType, pleasureType, status) => ({
      id, gid: crypto.randomUUID(), projectId: 1, index, title, goal: '目标', conflict: '冲突', hookType, pleasureType,
      characterIds: [1], wordTarget: 3000, content: '', status, storyDay: index, writtenAt: null, createdAt: now, updatedAt: now,
    })
    const cs = [
      ch(1, 1, '雪夜入门', '悬念', '打脸', 'done'),
      ch(2, 2, '断刀重铸', '反转', '升级', 'done'),
      ch(3, 3, '夜探藏经阁', '', '揭秘', 'draft'),
      ch(4, 4, '旧友重逢', '', '', 'draft'),
      ch(5, 5, '假账本', '新信息', '获得', 'draft'),
    ]
    const chars = tx.objectStore('characters')
    chars.put({ id: 1, gid: crypto.randomUUID(), projectId: 1, name: '沈砚', aliases: [], role: '主角', appearance: '', personality: '', want: '', obstacle: '', relationCurve: '', catchphrase: '', keepsake: '', faction: '', arc: '', firstChapter: 1, createdAt: now, updatedAt: now })
    for (const c of cs) tx.objectStore('chapters').put(c)
    tx.oncomplete = res
  }
}), theme)

/** 批量条渲染体检：已选计数、四控件、应用/清空按钮、勾选框数量 */
const inspectBatch = (page) => page.evaluate(() => {
  const text = document.body.innerText
  const checks = document.querySelectorAll('input[type="checkbox"]')
  const batchHook = !!document.querySelector('select[aria-label="批量设置钩子类型"]')
  const batchPleasure = !!document.querySelector('select[aria-label="批量设置爽点类型"]')
  const batchStatus = !!document.querySelector('select[aria-label="批量设置章节状态"]')
  const batchWords = !!document.querySelector('input[aria-label="批量目标字数"]')
  const applyBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent.includes('应用到所选'))
  const clearBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent.includes('清空选择'))
  return {
    selectedText: (text.match(/已选\s*\d+\s*章/) || [''])[0],
    checkCount: checks.length,
    batchHook, batchPleasure, batchStatus, batchWords,
    applyVisible: !!applyBtn && applyBtn.offsetParent !== null,
    clearVisible: !!clearBtn && clearBtn.offsetParent !== null,
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
  }
})

const { chromium } = await import('playwright')
const CHROME = process.env.PW_CHROME ?? 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const browser = await chromium.launch({ headless: true, ...(existsSync(CHROME) ? { executablePath: CHROME } : {}) })
const failures = []

const cases = [
  { name: 'chapter-batch-desktop.png', theme: 'light', viewport: { width: 1600, height: 1000 } },
]

for (const c of cases) {
  const ctx = await browser.newContext({ viewport: c.viewport, deviceScaleFactor: 2 })
  await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
  const page = await ctx.newPage()
  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await seed(page, c.theme)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/chapters`, { waitUntil: 'domcontentloaded' })
  await sleep(900)

  await page.getByLabel('勾选第 1 章').check()
  await sleep(300)
  const probe = await inspectBatch(page)
  await page.screenshot({ path: path.join(OUT, c.name), fullPage: false })
  console.log(c.name, JSON.stringify(probe))

  if (!probe.selectedText.includes('1')) failures.push(`${c.name}: 已选计数异常 ${probe.selectedText}`)
  if (!probe.batchHook || !probe.batchPleasure || !probe.batchStatus || !probe.batchWords) failures.push(`${c.name}: 批量控件不齐`)
  if (!probe.applyVisible || !probe.clearVisible) failures.push(`${c.name}: 应用/清空按钮不可见`)
  if (probe.checkCount < 2) failures.push(`${c.name}: 勾选框数量=${probe.checkCount}`)
  if (probe.overflow) failures.push(`${c.name}: 页面横向溢出`)

  // 应用落库：状态改草稿 → 点应用 → 批量条应消失、选中清空
  await page.selectOption('select[aria-label="批量设置章节状态"]', 'draft')
  await page.getByRole('button', { name: '应用到所选' }).click()
  await sleep(500)
  const after = await page.evaluate(() => ({
    barGone: !document.querySelector('select[aria-label="批量设置章节状态"]'),
    toast: document.body.innerText.includes('已批量更新'),
  }))
  console.log('apply', JSON.stringify(after))
  if (!after.barGone) failures.push(`${c.name}: 应用后批量条未清空`)
  if (!after.toast) failures.push(`${c.name}: 应用成功 toast 未出现`)
  await ctx.close()
}

await browser.close()
if (failures.length) {
  console.error('批量回归失败：')
  for (const f of failures) console.error(' - ' + f)
  process.exit(1)
}
console.log('多选 + 批量回归通过，截图见 .tmp-shots/')
process.exit(0)
