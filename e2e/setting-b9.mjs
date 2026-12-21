/**
 * 设定页 · 力量体系的权限与历史（第 1 批 P0-3 回归）。
 *
 * 三件事：
 *   1. 只读身份进「力量体系」，不许顺手 put 一条空记录（写入是作者的动作，不是打开页面的副作用）
 *   2. 只读身份不许改：输入框 disabled、「+ 加一级」不出现、「回到这一版」不出现
 *   3. 作者改一级 → 「改动历史」出现一版 → 点「回到这一版」能退回去
 *
 * 跑法：npm run test:e2e:setting:b9（先 npm run build）
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4189)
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
const stop = () => {
  if (!server.killed) server.kill()
}
process.on('exit', stop)

const fail = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : `  （应为 ${JSON.stringify(expected)}）`}`)
  if (!ok) fail.push(name)
}
const note = (name, actual) => console.log(`INFO  ${name}: ${JSON.stringify(actual)}`)

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })

/** 开一个会话：不带 powerSystems 行，看页面会不会自己补一条 */
async function open({ role = '作者' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } })
  await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(async (role) => {
    localStorage.setItem('nf:theme', 'light')
    localStorage.setItem('nf:sync-token', 's-fake-token')
    localStorage.setItem('nf:active-role', role)
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    await new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const now = Date.now()
        const tx = db.transaction(['projects'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1,
          gid: crypto.randomUUID(),
          title: '力量体系回归',
          genreGroup: '玄幻',
          subGenres: [],
          tags: [],
          pitch: '',
          channel: '男频免费',
          targetWords: 600000,
          chapterWords: 2000,
          dailyWords: 4000,
          stockWords: 0,
          startDate: '2026-01-01',
          createdAt: now,
          updatedAt: now,
        })
        tx.oncomplete = res
      }
    })
  }, role)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)
  return { ctx, page, errors }
}

const powerCount = (page) =>
  page.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => {
          const db = r.result
          const tx = db.transaction('powerSystems', 'readonly')
          const req = tx.objectStore('powerSystems').count()
          req.onsuccess = () => res(req.result)
        }
      }),
  )

/* ---------------- 只读：不许写、不许补空行 ---------------- */
{
  const { ctx, page, errors } = await open({ role: '只读' })
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('力量体系')}`, { waitUntil: 'domcontentloaded' })
  await sleep(1200)

  check('只读：打开力量体系不自动补一条空记录', await powerCount(page), 0)
  check('只读：「+ 加一级」不出现', await page.getByRole('button', { name: /加一级/ }).count(), 0)
  const mainText = await page.locator('main').first().innerText()
  note('只读空态文案', mainText.slice(0, 160))
  check('只读且库里没写：给一句人话，不是骨架屏转到底', /只读身份不能新建/.test(mainText), true)
  check('只读：改动历史里没有「回到这一版」', await page.getByRole('button', { name: '回到这一版' }).count(), 0)
  check('只读：无页面异常', errors, [])
  await ctx.close()
}

/* ---------------- 作者：改一级 → 历史留一版 → 回到这一版 ---------------- */
{
  const { ctx, page, errors } = await open({ role: '作者' })
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('力量体系')}`, { waitUntil: 'domcontentloaded' })
  await sleep(1200)
  check('作者：打开时自动建了那一条力量体系', await powerCount(page), 1)

  const addTier = page.getByRole('button', { name: /加一级/ }).first()
  check('作者：看得到「+ 加一级」', await addTier.count(), 1)
  await addTier.click()
  await sleep(300)

  // 等级表第一级名称：四列里第一个输入框
  const tierName = page.locator('input[placeholder*="炼气"], input[placeholder*="境界"], input').first()
  await tierName.fill('炼气')
  await sleep(900)

  const histSection = page.locator('section, div').filter({ hasText: '改动历史' }).first()
  const histText = await histSection.innerText()
  note('改动历史区', histText.slice(0, 120))
  check('作者：改完出现一版历史', /1 版/.test(histText), true)
  check('历史里写清改了什么字段', /等级表|晋级条件|越级规则/.test(histText), true)

  const back = page.getByRole('button', { name: '回到这一版' }).first()
  check('作者：历史里有「回到这一版」', await back.count(), 1)
  await back.click()
  await sleep(900)
  const tiersAfter = await page.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => {
          const db = r.result
          const tx = db.transaction('powerSystems', 'readonly')
          const req = tx.objectStore('powerSystems').get(1)
          req.onsuccess = () => res((req.result && req.result.tiers ? req.result.tiers.length : 0))
        }
      }),
  )
  check('回到这一版：等级表退回改之前（0 级）', tiersAfter, 0)
  check('作者：无页面异常', errors, [])
  await ctx.close()
}

/* ---------------- 只读 + 库里已有：字段全禁用，仍不写 ---------------- */
{
  const { ctx, page, errors } = await open({ role: '只读' })
  // 先以作者身份建一条，再切回只读看渲染
  await page.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => {
          const db = r.result
          const now = Date.now()
          const tx = db.transaction('powerSystems', 'readwrite')
          tx.objectStore('powerSystems').put({
            projectId: 1,
            tiers: [{ name: '炼气', mark: '御物', condition: '静坐三日' }],
            advance: '',
            jumpRule: '',
            ceiling: '',
            relation: '',
            createdAt: now,
            updatedAt: now,
          })
          tx.oncomplete = res
        }
      }),
  )
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('力量体系')}`, { waitUntil: 'domcontentloaded' })
  await sleep(1000)

  const dis = await page.evaluate(() => {
    const inputs = Array.from(document.querySelectorAll('main input, main textarea'))
    return inputs.length ? inputs.every((el) => el.disabled) : null
  })
  check('只读 + 已有力量体系：看到的是等级表，不是空态', await page.getByRole('button', { name: /加一级/ }).count(), 0)
  check('只读：输入框全部 disabled（不是亮着但点了没反应）', dis, true)
  check('只读：打开页面不新增、不修改库里的行', await powerCount(page), 1)
  check('只读：无页面异常', errors, [])
  await ctx.close()
}

await browser.close()
server.kill()

console.log(fail.length ? `\n${fail.length} 条未通过：${fail.join(' / ')}` : '\n全部通过')
process.exit(fail.length ? 1 : 0)
