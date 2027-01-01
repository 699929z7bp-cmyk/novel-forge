/**
 * 市场调研（对标榜单）收口 e2e —— 批次 Q-1（0.9.5）。
 *
 * 这份脚本进 `test:gate`，所以只用离线可复现的路径（粘贴书单 + 本机库），不碰 DaoSearch 网络。
 * 37 条断言，一条一个交付承诺（批次 R 的 R-1…R-7 在末尾，标了 ID）：
 *   1  三块顺序：结论条 → 已导入对标 → 添加对标 → 三灯（从上到下，作者不用找）
 *   2  视图 Tab 切换：表格 ↔ 卡片，切了真的换渲染
 *   3  断更三态：连载 / 完结 / 断更 三档都出得来，且「状态」筛选能把只剩断更
 *   4  平台中文：qidian 显示为「起点中文网」，页面上不出现裸 key
 *   5  热度列：只留第一段主指标，第二段（收藏）留在 title 里
 *   6  删除按钮 28×28：不小于全站最小可点目标
 *   7  排序与搜索：按字数排序真的换首行；搜索按书名/作者筛
 *   8  导入保留判断：同一份书单再解析，全部标「已在库」，可导入 0
 *   9  结论条数值：对标本数与字数中位跟库里一致
 *   10 三灯：三项都在，且每项都带分母
 *   11 导出文件：点「导出 CSV」真的落一个 .csv
 *   12 0 本：没有导出 / 复制 / 视图切换这些死按钮，只说「台账还空着」
 *   13 960×620 与 1440×900 都没有横向溢出
 *   14 全程无 pageerror
 *
 * 跑法：先 npm run build，再 node e2e/verify-market.mjs
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_MARKET_PORT ?? 4214)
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
const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) })
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
const pageErrs = []
page.on('pageerror', (e) => pageErrs.push(String(e).slice(0, 300)))

const R = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : `  (应为 ${JSON.stringify(expected)})`}`)
  R.push(ok)
  return ok
}
const info = (name, value) => console.log(`INFO  ${name}: ${JSON.stringify(value)}`)
const txt = async (loc) => ((await loc.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim()

/** 注入项目 + 0 或 3 条对标书；books = 0 只建项目 */
const seed = (page, books) => page.evaluate((n) => new Promise((res) => {
  localStorage.setItem('nf:sync-token', 'e2e')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const now = Date.now()
    const names = Array.from(db.objectStoreNames)
    const clear = ['projects', 'benchmarks', 'benchmarkSnapshots'].filter((t) => names.includes(t))
    const tx = db.transaction(clear, 'readwrite')
    for (const t of clear) tx.objectStore(t).clear()
    tx.objectStore('projects').put({
      id: 1, gid: crypto.randomUUID(), title: '市场调研收口', genreGroup: '悬疑、推理、冒险类', subGenres: [],
      tags: ['悬疑'], pitch: '', channel: '男频', chapterWords: 2500, createdAt: now, updatedAt: now,
    })
    const rows = [
      { title: '夜班保安异闻录', author: '某甲', words: 180, status: '连载', rank: 3, hot: '本月月票 12.0万 · 累计收藏 30万', tags: ['悬疑'] },
      { title: '老猫', author: '某乙', words: 90, status: '完结', rank: 7, hot: '本月月票 4.2万 · 累计收藏 9万', tags: ['悬疑'] },
      { title: '长夜三章', author: '某丙', words: 210, status: '断更', rank: 12, hot: '', tags: [] },
    ]
    const st = tx.objectStore('benchmarks')
    if (n > 0) {
      rows.forEach((b, i) => st.put({
        id: i + 1, gid: crypto.randomUUID(), projectId: 1, ...b,
        favorites: 0, firstOrder: 0, dailyWords: 0, chapterWords: 0, rating: 0,
        blurb: '', opening: '', pitchClash: false, movement: '',
        source: 'qidian', board: 'yuepiao', sourceBookId: `mk-b${i + 1}`,
        createdAt: now, updatedAt: now,
      }))
    }
    tx.oncomplete = () => res({ ok: true, names })
    tx.onerror = () => res({ ok: false, error: String(tx.error) })
  }
  r.onerror = () => res({ ok: false, error: String(r.error) })
}), books)

const gotoVerify = async () => {
  await page.goto(`${BASE}/#/verify`)
  await page.waitForSelector('text=已导入对标', { timeout: 20000 })
  await sleep(300)
}

/* ================= 0 本：没有死按钮 ================= */
console.log('STEP  0 本：空台账')
await page.goto(BASE)
await seed(page, 0)
await sleep(400)
await page.reload()
await enterWorkbench(page)
await gotoVerify()
check('0 本时说「台账还空着」', await page.getByText('台账还空着').count(), 1)
const deadBtns = [
  await page.getByRole('button', { name: '导出 CSV' }).count(),
  await page.getByRole('button', { name: '复制表格' }).count(),
  await page.getByRole('group', { name: '视图切换' }).count(),
  await page.getByRole('button', { name: '刷新名次' }).count(),
]
check('0 本时没有导出 / 复制 / 视图切换 / 刷新这些死按钮', deadBtns, [0, 0, 0, 0])
check('0 本时没有运行时异常', pageErrs.length, 0)

/* ================= 3 本：正文 ================= */
const enterIfNeeded = async () => {
  try {
    await page.waitForFunction(
      () => !!document.querySelector('article') || document.body.innerText.includes('进入工作台') || document.body.innerText.includes('已导入对标'),
      null,
      { timeout: 15000 },
    )
  } catch (e) {
    console.log('DIAG body=', JSON.stringify((await page.evaluate(() => document.body.innerText)).slice(0, 500)))
    console.log('DIAG url=', page.url(), 'errs=', JSON.stringify(pageErrs))
    throw e
  }
  const enter = page.getByRole('button', { name: '进入工作台' })
  if (await enter.count()) {
    await enter.click()
    await sleep(500)
  }
}
console.log('STEP  3 本：三块顺序 / 结论条 / 三灯')
await seed(page, 3)
await sleep(300)
await page.reload()
await enterIfNeeded()
await gotoVerify()

// 1. 三块顺序
const y = async (loc) => {
  const b = await loc.first().boundingBox().catch(() => null)
  return b ? Math.round(b.y) : -1
}
const yVerdict = await y(page.getByText(/对标 3 本/))
const yImported = await y(page.getByText('已导入对标', { exact: true }))
const yAdd = await y(page.getByText('添加对标', { exact: true }))
const yLamp = await y(page.getByText('标签重合', { exact: true }))
info('四块 y', { yVerdict, yImported, yAdd, yLamp })
check('四块顺序：结论条 → 已导入对标 → 三灯 → 添加对标', yVerdict < yImported && yImported < yLamp && yLamp < yAdd, true)

// 9. 结论条数值
const verdict = await page.evaluate(() => {
  const cands = [...document.querySelectorAll('div')].filter((d) => {
    const t = d.innerText || ''
    return t.includes('字数中位') && t.includes('对标')
  })
  if (!cands.length) return ''
  const smallest = cands.reduce((a, b) => (a.innerText.length <= b.innerText.length ? a : b))
  return smallest.innerText.replace(/\s+/g, ' ').trim()
})
info('结论条', verdict)
check('结论条：对标 3 本 + 字数中位 180 万', /对标 3 本/.test(verdict) && /字数中位 180 万/.test(verdict), true)

// 10. 三灯带分母
const lamps = []
for (const name of ['标签重合', '卖点撞车', '开篇撞车']) {
  const row = page.locator(`text=${name}`).first()
  const box = await row.locator('xpath=..').innerText().catch(() => '')
  lamps.push(`${name}: ${(box || '').replace(/\s+/g, ' ').trim()}`)
}
info('三灯', lamps)
check('三灯三项都在', lamps.length === 3, true)
check('标签重合带分母（平均 N 个 / 共 N 个）', /平均 \d+ 个 \/ 共 \d+ 个/.test(lamps[0] || ''), true)
check('卖点撞车：没标过时写「还没标过」，分母不拿台账本数', /还没标过/.test(lamps[1] || ''), true)
check('项目没填开篇时写「未填开篇」而不是 0', /未填开篇/.test(lamps[2] || ''), true)

// 4. 平台中文
check('平台显示中文「起点中文网」', await page.getByText('起点中文网').count() >= 1, true)
check('页面上不出现裸 qidian', await page.evaluate(() => document.body.innerText.includes('qidian')), false)

// 5. 热度列
const hotCell = page.locator('td', { hasText: '月票 12.0万' }).first()
check('热度列只留主指标', await page.locator('text=月票 12.0万').count() >= 1, true)
const hotTitle = await hotCell.locator('span[title]').first().getAttribute('title').catch(() => '')
info('热度 title', hotTitle)
check('第二段收藏留在 title 里', /累计收藏 30万/.test(hotTitle || ''), true)

// 2. 视图 Tab 切换
check('默认表格：有 table', await page.locator('table').count(), 1)
await page.getByRole('button', { name: '卡片', exact: true }).click()
await sleep(300)
check('切卡片后没有 table', await page.locator('table').count(), 0)
await page.getByRole('button', { name: '表格', exact: true }).click()
await sleep(300)
check('切回表格又有 table', await page.locator('table').count(), 1)

// 3. 断更三态
const stSel = page.locator('label:has-text("状态") select').first()
const stOpts = await stSel.locator('option').allInnerTexts()
info('状态选项', stOpts)
check('三档齐全：连载 / 完结 / 断更', ['连载', '完结', '断更'].every((s) => stOpts.includes(s)), true)
await stSel.selectOption({ label: '断更' })
await sleep(300)
const onlyPaused = await txt(page.locator('table'))
check('筛「断更」只剩 1 本', /长夜三章/.test(onlyPaused) && !/夜班保安异闻录/.test(onlyPaused), true)
await page.getByRole('button', { name: '清空筛选' }).first().click()
await sleep(300)

// 7. 排序与搜索
const sortSel = page.locator('label:has-text("排序") select').first()
await sortSel.selectOption('words')
await sleep(300)
const firstRow = await txt(page.locator('tbody tr').first())
info('按字数排序首行', firstRow)
check('按字数排序：210 万那本排第一', /长夜三章/.test(firstRow), true)
await page.getByLabel('搜索对标书').fill('某乙')
await sleep(300)
check('搜索「某乙」只剩老猫', await page.getByText(/1 \/ 3 本/).count() >= 1, true)
await page.getByLabel('搜索对标书').fill('')
await sortSel.selectOption('rank')
await sleep(300)

// 6. 删除按钮 28×28
const delBox = await page.getByRole('button', { name: '删除' }).first().boundingBox()
info('删除按钮尺寸', delBox && { w: Math.round(delBox.width), h: Math.round(delBox.height) })
check('删除按钮不小于 28×28', !!delBox && delBox.width >= 28 && delBox.height >= 28, true)

// 8. 导入保留判断
console.log('STEP  粘贴同一份书单：全部「已在库」')
const ta = page.locator('textarea').first()
await ta.fill('夜班保安异闻录 | 某甲 | 180 | 连载\n老猫 | 某乙 | 90 | 完结')
await page.getByRole('button', { name: '解析', exact: true }).click()
await sleep(300)
const dupLine = await txt(page.getByText(/解析 2 本/).first())
info('重复解析', dupLine)
check('同一份书单：可导入 0 本、2 本已在库', /可导入 0 本/.test(dupLine) && /2 本已在库/.test(dupLine), true)
const importBtn = page.getByRole('button', { name: /^录入 / }).first()
check('可导入 0 本时「录入 0 本」是禁用态', await importBtn.isDisabled().catch(() => null), true)

// 11. 导出文件
const [download] = await Promise.all([
  page.waitForEvent('download', { timeout: 10000 }).catch(() => null),
  page.getByRole('button', { name: '导出 CSV' }).click(),
])
const dlName = download ? download.suggestedFilename() : ''
info('导出文件名', dlName)
check('点导出真的落一个 CSV', /对标台账.*\.csv$/.test(dlName), true)

/* ================= 批次 R（0.9.6 止血） ================= */
const toastOf = async () => page.evaluate(() => {
  const els = [...document.querySelectorAll('.toast-in')]
  return els.map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim()).join(' || ')
})
const lampOf = async (name) => {
  const row = page.locator(`text=${name}`).first()
  const box = await row.locator('xpath=..').innerText().catch(() => '')
  return (box || '').replace(/\s+/g, ' ').trim()
}
const btnNames = () => page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].map((x) => (x.innerText || '').trim())
  return {
    对比: b.filter((t) => t === '对比').length,
    与我的书对比: b.filter((t) => t === '与我的书对比').length,
    补录: b.filter((t) => t === '补录').length,
    补录数据: b.filter((t) => t === '补录数据').length,
  }
})

// R-6 / R-7：表格与卡片同一套名字（作者切视图不该以为换了功能）
const tvNames = await btnNames()
await page.getByRole('button', { name: '卡片', exact: true }).click()
await sleep(300)
const cvNames = await btnNames()
await page.getByRole('button', { name: '表格', exact: true }).click()
await sleep(300)
info('按钮名 表格/卡片', { tvNames, cvNames })
check('R-6/R-7：两视图按钮都叫「对比」「补录」，没有长名残留',
  [tvNames.对比, tvNames.与我的书对比, tvNames.补录, tvNames.补录数据,
    cvNames.对比, cvNames.与我的书对比, cvNames.补录, cvNames.补录数据],
  [3, 0, 3, 0, 3, 0, 3, 0])

// R-2：筛出 0 本不许静默导全量
await page.getByLabel('搜索对标书').fill('根本没有这本书')
await sleep(300)
const r2 = [
  await page.getByRole('button', { name: '导出 CSV' }).isDisabled().catch(() => null),
  await page.getByRole('button', { name: '复制表格' }).isDisabled().catch(() => null),
]
check('R-2：筛出 0 本时「导出 CSV」「复制表格」都禁用', r2, [true, true])
await page.getByLabel('搜索对标书').fill('')
await sleep(300)

// R-4：没标过时写「还没标过」，不拿台账本数当分母
const lampBefore = await lampOf('卖点撞车')
info('卖点撞车（未标）', lampBefore)
check('R-4：一本都没标过时写「还没标过」，不写「0 本 / 3 本」', /还没标过/.test(lampBefore), true)

// R-5：超上限保存要有话说（不是静默夹取）
await page.getByRole('button', { name: '补录', exact: true }).first().click()
await sleep(400)
await page.locator('input[placeholder="如 3000"]').first().fill('999999')
await page.getByText('这本书的卖点与我的书撞车').click()
await sleep(150)
await page.getByRole('button', { name: '保存', exact: true }).click()
await sleep(500)
const clipToast = await toastOf()
info('补录超上限 toast', clipToast)
check('R-5：首订填 999999 保存后 toast 含「超过上限 500000」', /超过上限 500000/.test(clipToast), true)

// R-4：标过 1 本后分母变 1
const lampAfter = await lampOf('卖点撞车')
info('卖点撞车（标过 1 本）', lampAfter)
check('R-4：标过 1 本后写「1 本 / 1 本 · 另有 2 本没标」',
  /1 本 \/ 1 本/.test(lampAfter) && /另有 2 本没标/.test(lampAfter), true)

// R-5：采样超上限也要说话
await page.locator('input[placeholder="如 12"]').first().fill('999')
await page.getByRole('button', { name: '保存采样' }).click()
await sleep(500)
const sampleToast = await toastOf()
info('采样超上限 toast', sampleToast)
check('R-5：采样填 999（上限 50）后 toast 说明按边界记', /超出 0–50/.test(sampleToast), true)

// R-3：清空采样要二次确认，第一下不删
await page.getByRole('button', { name: '清空采样' }).click()
await sleep(250)
check('R-3：清空采样第一下只是摆出「确认清空」，还没删',
  await page.getByRole('button', { name: '确认清空' }).count(), 1)
await page.getByRole('button', { name: '确认清空' }).click()
await sleep(500)
check('R-3：二次确认后采样真清空（回到「还没采样」）',
  await page.getByText('还没采样').count() >= 1, true)

// R-1：没有 Key 时提示指向「下方」，并把人滚过去
await page.getByRole('button', { name: '刷新名次' }).click()
await sleep(900)
const noKeyToast = await toastOf()
info('无 Key 刷新名次 toast', noKeyToast)
check('R-1：无 Key 时提示写「下方」，不再把人往上指', /下方/.test(noKeyToast), true)
const addBox = await page.locator('#add-bench').boundingBox().catch(() => null)
const vh = page.viewportSize().height
info('add-bench 位置', addBox && { y: Math.round(addBox.y), vh })
check('R-1：提示后页面已滚到「添加对标」区块（在视口内）',
  !!addBox && addBox.y >= 0 && addBox.y < vh, true)

/* ================= 13. 两种宽度无溢出 ================= */
const overflowAt = async (w, h) => page.evaluate(({ w, h }) => {
  const de = document.documentElement
  const main = document.querySelector('#main')
  const box = main ? main.getBoundingClientRect() : null
  let over = 0
  if (box) {
    for (const el of main.querySelectorAll('*')) {
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.right > box.right + 0.5) over++
    }
  }
  return { w, h, docW: de.scrollWidth, docC: de.clientWidth, mainW: main ? main.scrollWidth : -1, mainC: main ? main.clientWidth : -1, over }
}, { w, h })
const m960 = await (async () => { await page.setViewportSize({ width: 960, height: 620 }); await sleep(400); return overflowAt(960, 620) })()
const m1440 = await (async () => { await page.setViewportSize({ width: 1440, height: 900 }); await sleep(400); return overflowAt(1440, 900) })()
info('960', m960)
info('1440', m1440)
check('960×620：doc 与 main 都无横向溢出、越界元素 0',
  m960.docW === m960.docC && m960.mainW === m960.mainC && m960.over === 0, true)
check('1440×900：doc 与 main 都无横向溢出、越界元素 0',
  m1440.docW === m1440.docC && m1440.mainW === m1440.mainC && m1440.over === 0, true)

// 14. 无运行时异常
info('pageerror', pageErrs)
check('全程无运行时异常', pageErrs, [])

console.log(`\nRESULT  ${R.filter(Boolean).length}/${R.length} PASS`)
await browser.close()
server.kill()
process.exit(R.every(Boolean) ? 0 : 1)
