/**
 * P3-1 细纲历史版本真机冒烟：注入 2 章 → 改目标 → 打开历史（自动留底）→
 * 再改目标 → 打开历史 → 恢复上一版 → 断言目标回退。跑法：先 build。
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_HIST_PORT ?? 4203)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
process.on('exit', () => { if (!server.killed) server.kill() })
let up = false
for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE)).ok) { up = true; break } } catch { await sleep(250) } }
if (!up) { console.error('preview 没起来'); process.exit(1) }

let chromium
try { ;({ chromium } = await import('playwright')) } catch { console.error('缺 playwright'); process.exit(1) }
const pdir = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const exe = process.env.NF_CHROMIUM || (existsSync(pdir)
  ? readdirSync(pdir).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => b.split('-')[1] - a.split('-')[1])
      .map((d) => path.join(pdir, d, 'chrome-win64', 'chrome.exe')).find(existsSync)
  : null)
const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) })
const results = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : ` (应为 ${JSON.stringify(expected)})`}`)
  results.push(ok)
}

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(BASE)
  await page.evaluate(() => {
    localStorage.setItem('nf:sync-token', 'e2e'); localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const db = r.result, now = Date.now()
      const tx = db.transaction(['projects', 'chapters', 'snapshots'], 'readwrite')
      tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '历史冒烟', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', createdAt: now, updatedAt: now })
      const ch = (id, goal) => ({ id, gid: crypto.randomUUID(), projectId: 1, index: id, title: `第${id}章`, goal, conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: '', status: 'draft', createdAt: now, updatedAt: now })
      tx.objectStore('chapters').put(ch(1, '原始目标'))
      tx.objectStore('chapters').put(ch(2, '第二章目标'))
      tx.objectStore('snapshots').clear()
    }
  })
  await sleep(400)
  await page.reload()
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/chapters`)
  await page.waitForSelector('table tbody tr[data-ch="1"]', { timeout: 15000 })

  const goalInput = () => page.locator('table tbody tr[data-ch="1"] input[aria-label="第 1 章 本章目标"]')
  // 第一次打开历史：自动留一版「原始目标」
  await page.locator('button[aria-label="第 1 章 细纲历史"]').click()
  await page.waitForSelector('[role="dialog"][aria-label="细纲历史版本"]')
  const snapCount1 = await page.locator('[role="dialog"][aria-label="细纲历史版本"] li').count()
  check('首次打开历史留有 1 版兜底', snapCount1, 1)
  await page.getByRole('button', { name: '收起' }).click()

  // 改成「改过的目标」并落库
  await goalInput().fill('改过的目标')
  await goalInput().press('Tab')
  await sleep(200)

  // 第二次打开历史：应自动把「改过的目标」留一版（现在 2 版）
  await page.locator('button[aria-label="第 1 章 细纲历史"]').click()
  await page.waitForSelector('[role="dialog"][aria-label="细纲历史版本"]')
  const snapCount2 = await page.locator('[role="dialog"][aria-label="细纲历史版本"] li').count()
  check('改动后打开历史留有 2 版', snapCount2, 2)
  // 列表第一项（最近）应是「改过的目标」
  const firstText = await page.locator('[role="dialog"][aria-label="细纲历史版本"] li').first().innerText()
  check('最近一版是改过的目标', firstText.includes('改过的目标'), true)
  // 第二项是「原始目标」——点恢复（两次确认）
  const second = page.locator('[role="dialog"][aria-label="细纲历史版本"] li').nth(1)
  await second.getByRole('button', { name: '恢复这一版' }).click()
  await second.getByRole('button', { name: '确认恢复' }).click()
  await sleep(300)
  const restored = await goalInput().inputValue()
  const dbGoal = await page.evaluate(() => {
    const r = indexedDB.open('novel-forge')
    return new Promise((res) => {
      r.onsuccess = () => {
        const g = r.result.transaction(['chapters']).objectStore('chapters').get(1)
        g.onsuccess = () => res(g.result?.goal ?? null)
      }
    })
  })
  console.log('  DBG 恢复后 input=', JSON.stringify(restored), '库里=', JSON.stringify(dbGoal))
  check('恢复后库里目标回到原始', dbGoal, '原始目标')
  check('全程无页面异常', errors, [])
  await ctx.close()
} catch (e) {
  console.error('FATAL', e)
  results.push(false)
} finally {
  await browser.close()
}
const pass = results.filter(Boolean).length
console.log(`\n===== ${pass}/${results.length} PASS =====`)
process.exitCode = pass === results.length ? 0 : 1
