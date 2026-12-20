/**
 * 正文界面审查（2026-12-18）P0/P1 修复的真机冒烟。
 *
 * 覆盖报告执行附录 F 里登记的三条建议：
 *   1) 只读身份一行字都改不了（textarea / 标题 / 状态 / Ctrl+S 全门控）
 *   2) Ctrl+S 在没有新改动时也留下一个存档点（修复前连按 Ctrl+S 快照数始终 0）
 *   3) 冲突二次确认：第一次点只出确认条、不覆盖；确认后才写库，并给被覆盖版留底
 *
 * 跑法：先 npm run build，再 node e2e/verify-manuscript-audit.mjs
 * 独立端口，避免和别的 e2e 脚本抢 preview。
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_MAN_PORT ?? 4208)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
process.on('exit', () => { if (!server.killed) server.kill() })
let up = false
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(BASE)).ok) { up = true; break } } catch { /* 还没起来 */ }
  await sleep(250)
}
if (!up) { console.error('preview 没起来'); process.exit(1) }

let chromium
try { ;({ chromium } = await import('playwright')) } catch { console.error('缺 playwright'); process.exit(1) }
const pdir = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const exe = process.env.NF_CHROMIUM || (existsSync(pdir)
  ? readdirSync(pdir).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => b.split('-')[1] - a.split('-')[1])
      .map((d) => path.join(pdir, d, 'chrome-win64', 'chrome.exe')).find(existsSync)
  : null)
console.log('STEP  launch chromium:', exe || '(playwright default)')
const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) })
console.log('STEP  chromium launched')

const R = []
/** 严格断言：JSON 相等才 PASS，逐条打印实测值 */
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : `  (应为 ${JSON.stringify(expected)})`}`)
  R.push(ok)
  return ok
}
const info = (name, value) => console.log(`INFO  ${name}: ${JSON.stringify(value)}`)

/** 注入一个项目 + 一章带正文的章；只清项目相关表，保留库结构 */
const seed = (page) => page.evaluate(() => new Promise((res) => {
  localStorage.setItem('nf:sync-token', 'e2e')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const now = Date.now()
    const names = Array.from(db.objectStoreNames)
    const need = ['projects', 'chapters', 'characters', 'volumes', 'foreshadows', 'trash', 'snapshots', 'chapterMeta', 'outbox']
    const clear = need.filter((t) => names.includes(t))
    const tx = db.transaction(clear, 'readwrite')
    for (const t of clear) tx.objectStore(t).clear()
    tx.objectStore('projects').put({
      id: 1, gid: crypto.randomUUID(), title: '正文审查冒烟', genreGroup: '玄幻', subGenres: [],
      tags: [], pitch: '', channel: '男频免费', chapterWords: 2500, createdAt: now, updatedAt: now,
    })
    tx.objectStore('chapters').put({
      id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第一章',
      goal: '目标', conflict: '', hookType: '', pleasureType: '', characterIds: [],
      wordTarget: 2500, content: '原始正文内容。', status: 'draft', createdAt: now, updatedAt: now,
    })
    tx.oncomplete = () => res({ ok: true })
    tx.onerror = () => res({ ok: false, error: String(tx.error) })
  }
  r.onerror = () => res({ ok: false, error: String(r.error) })
}))

const readChapter = (page) => page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const q = r.result.transaction('chapters', 'readonly').objectStore('chapters').get(1)
    q.onsuccess = () => res(q.result)
    q.onerror = () => res(null)
  }
}))

const readSnaps = (page) => page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const q = r.result.transaction('snapshots', 'readonly').objectStore('snapshots').getAll()
    q.onsuccess = () => res((q.result || []).filter((s) => s.chapterId === 1))
    q.onerror = () => res([])
  }
}))

/** 用原生 value setter + input 事件模拟改动；readonly textarea 也拦不住，专门测写入口门控 */
const injectInput = (page, sel, extra) => page.evaluate(({ sel, extra }) => {
  const el = document.querySelector(sel)
  if (!el) return false
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, el.value + extra)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  return true
}, { sel, extra })

const gotoManuscript = async (page) => {
  await page.goto(`${BASE}/#/manuscript?index=1`)
  await page.waitForSelector('textarea[aria-label="正文编辑区"]', { timeout: 15000 })
}

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))

  // ---------- 起手：作者身份，建库 ----------
  console.log('STEP  goto BASE')
  await page.goto(BASE)
  console.log('STEP  seeding')
  const seeded = await seed(page)
  check('种子数据写入成功', seeded.ok, true)
  await sleep(400)
  await page.reload()
  await enterWorkbench(page)
  await gotoManuscript(page)
  info('起手章节内容', (await readChapter(page))?.content)

  // ---------- 1) 只读身份：一行字都改不了 ----------
  // 正文页监听 focus/storage 事件实时同步身份；改 localStorage 后派发 focus，
  // 不刷新也能生效——顺带真机验证「中途切身份不用刷新」这条。
  const setRole = (role) => page.evaluate((r) => {
    localStorage.setItem('nf:active-role', r)
    window.dispatchEvent(new Event('focus'))
  }, role)
  await setRole('只读')
  await sleep(200)

  const banner = await page.evaluate(() => document.body.innerText)
  check('只读横幅出现', /当前身份「只读」只能看和批注，正文不可改/.test(banner), true)
  check('正文 textarea 只读', await page.locator('textarea[aria-label="正文编辑区"]').getAttribute('readonly') !== null, true)
  check('标题 input 只读', await page.locator('input[aria-label="章节标题"]').getAttribute('readonly') !== null, true)
  check('状态下拉禁用', await page.locator('select[aria-label="本章状态"]').isDisabled(), true)

  const beforeRO = (await readChapter(page))?.content
  await injectInput(page, 'textarea[aria-label="正文编辑区"]', '\n只读身份偷改的一行')
  await page.keyboard.press('Control+s')
  await sleep(350)
  check('只读身份改正文不落库', (await readChapter(page))?.content, beforeRO)

  // ---------- 2) Ctrl+S 在无新改动时仍留下存档点 ----------
  await setRole('作者')
  await sleep(200)

  const snapBefore = await readSnaps(page)
  info('保存前快照数', snapBefore.length)
  const ta = page.locator('textarea[aria-label="正文编辑区"]')
  await ta.click()
  await page.keyboard.type('第二行正文，按保存留一个存档点。')
  await sleep(350) // 等 20ms 防抖落库完成，让 Ctrl+S 走到「没有新改动」那条路
  await page.keyboard.press('Control+s')
  await sleep(350)
  const snapAfter = await readSnaps(page)
  check('Ctrl+S 产生手动存档快照', snapAfter.some((s) => s.reason === '手动保存前'), true)
  info('保存后快照', snapAfter.map((s) => s.reason))

  // ---------- 3) 冲突：二次确认 + 覆盖前留底 ----------
  // 先让本地多写一段并落库，使「我的这版」与上一版快照不同——否则覆盖前的留底
  // 会命中内容去重（同一内容不存），断言不到「留底」这条路径。
  await injectInput(page, 'textarea[aria-label="正文编辑区"]', '\n我这一版的新内容')
  await sleep(350)
  const MINE = (await readChapter(page))?.content
  info('覆盖前的我的版本', MINE)

  // 再造一个未落库改动，同时模拟另一标签页写库（赶在 20ms 防抖之前），制造真实冲突
  const THEIRS = '另一窗口改过的版本。'
  await injectInput(page, 'textarea[aria-label="正文编辑区"]', '\n我这边的改动')
  await page.evaluate((theirs) => new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const st = r.result.transaction('chapters', 'readwrite').objectStore('chapters')
      const q = st.get(1)
      q.onsuccess = () => {
        const c = q.result
        if (c) { c.content = theirs; c.updatedAt = Date.now() + 10000; st.put(c) }
        res(!!c)
      }
    }
  }), THEIRS)
  await page.waitForFunction(() => document.body.innerText.includes('这一章在另一个标签页被改过'), null, { timeout: 6000 })
  check('冲突条出现', true, true)

  await page.getByRole('button', { name: '用对方的覆盖我' }).click()
  await sleep(200)
  const confirmBody = await page.evaluate(() => document.body.innerText)
  check('第一次点击只出确认条，不直接覆盖', /被覆盖的一版会存进历史，仍要继续？/.test(confirmBody), true)
  check('未确认时库里仍是对方版本（尚未执行覆盖）', (await readChapter(page))?.content, THEIRS)

  const snapsPreCover = await readSnaps(page)
  await page.getByRole('button', { name: '确认覆盖' }).click()
  await sleep(400)
  check('确认后本地采用对方版本', (await readChapter(page))?.content, THEIRS)
  const snapsPostCover = await readSnaps(page)
  const backup = snapsPostCover.find((s) => s.reason === '冲突覆盖前留底')
  check('覆盖前给被覆盖版留底', !!backup, true)
  check('留底内容正是被覆盖的那一版', backup?.content, MINE)
  info('覆盖前后快照数', [snapsPreCover.length, snapsPostCover.length])

  // ---------- 4) 第 4 批：两个手写浮层换成 Dialog 之后，Esc 与滚动锁 ----------
  await page.evaluate(() => document.querySelector('[data-testid="save-dot"]').closest('button').click())
  await page.waitForSelector('[role="dialog"][aria-label="历史版本"]', { timeout: 6000 })
  const locked = await page.evaluate(() => document.body.style.overflow)
  check('历史面板打开时锁住页面滚动', locked, 'hidden')
  const histText = await page.evaluate(() => document.querySelector('[role="dialog"][aria-label="历史版本"]').innerText)
  check('历史里能看见两条不同来源（手动保存前 / 冲突覆盖前留底）',
    [histText.includes('手动保存前'), histText.includes('冲突覆盖前留底')], [true, true])
  await page.keyboard.press('Escape')
  await sleep(250)
  const afterEsc = await page.evaluate(() => ({
    open: !!document.querySelector('[role="dialog"][aria-label="历史版本"]'),
    overflow: document.body.style.overflow,
  }))
  check('历史面板 Esc 关掉且滚动锁恢复', [afterEsc.open, afterEsc.overflow === ''], [false, true])

  await page.getByRole('button', { name: /^批注/ }).click()
  await page.waitForSelector('[role="dialog"][aria-label="本章批注"]', { timeout: 6000 })
  await page.keyboard.press('Escape')
  await sleep(250)
  const annClosed = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim().startsWith('批注'))
    return {
      open: !!document.querySelector('[role="dialog"][aria-label="本章批注"]'),
      focusOnAnn: document.activeElement === btn,
    }
  })
  check('批注面板 Esc 关掉且焦点回到「批注」按钮', annClosed, { open: false, focusOnAnn: true })

  // ---------- 5) 第 8 批：替换范围三档 + 单处替换真生效 ----------
  await page.locator('textarea[aria-label="正文编辑区"]').click()
  await page.keyboard.press('Control+f')
  await page.waitForSelector('#nf-find', { timeout: 6000 })
  await page.fill('#nf-find', '另一窗口')
  await sleep(300)
  const scope = await page.evaluate(() => {
    const el = document.querySelector('[aria-label="替换范围"]')
    if (!el) return null
    return { value: el.value, opts: [...el.querySelectorAll('option')].map((o) => o.textContent) }
  })
  check('替换范围默认「本章」且三档可选（本章 / 本卷 / 全书）',
    scope ? [scope.value, scope.opts] : null, ['chapter', ['本章', '本卷', '全书']])

  await page.fill('#nf-repl', '这一窗口')
  await sleep(200)
  await page.click('[data-testid="nf-replace-one"]')
  await sleep(400)
  const bodyAfter = await page.evaluate(() => document.querySelector('textarea[aria-label="正文编辑区"]').value)
  check('单处替换生效（第一处换成新词，其余不动）', bodyAfter, '这一窗口改过的版本。')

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
process.exitCode = p === R.length ? 0 : 1
