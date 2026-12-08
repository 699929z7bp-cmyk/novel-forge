import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const BASE = 'http://localhost:4173'
const SHOTS = 'H:\\新 小说工作台\\tools\\audit\\shots'
fs.mkdirSync(SHOTS, { recursive: true })

const MOCK = '他抬眼，笑意停在嘴角之前，没往眼睛里走。'
const log = (...a) => console.log('[verify]', ...a)
let failed = 0
const check = (ok, label, extra = '') => { log(ok ? 'PASS' : 'FAIL', label, extra); if (!ok) failed++ }
const shot = async (page, name) => {
  const p = path.join(SHOTS, name)
  await page.waitForTimeout(500)
  await page.screenshot({ path: p, timeout: 20000 })
  log('shot', p)
}

const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 } })
// 开局就把 AI 打开：设置项走 localStorage，Key 走会话存储（和真用一样）
await ctx.addInitScript(() => {
  const raw = localStorage.getItem('novel-forge-app')
  const state = raw ? JSON.parse(raw) : { state: {}, version: 0 }
  // 第 7 步要验「AI 关掉」：用会话里的开关控制，免得 init script 每次刷新都把 AI 又打开
  const off = sessionStorage.getItem('nf-ai-off') === '1'
  state.state = {
    ...(state.state ?? {}),
    ai: { enabled: !off, baseUrl: 'http://localhost:4173/v1', apiKey: '', model: 'fake-model', temperature: 0.8 },
  }
  localStorage.setItem('novel-forge-app', JSON.stringify(state))
  sessionStorage.setItem('nf:ai-key', 'sk-fake')
})
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))

let asked = 0
await page.route('**/v1/chat/completions', async (route) => {
  asked++
  const body = route.request().postData() ?? ''
  log('收到请求，原文带上了吗：', /原文（只改这一段/.test(body) ? '是' : '否', '| 禁止续写：', /不要续写/.test(body) ? '是' : '否')
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ choices: [{ message: { content: MOCK } }] }),
  })
})

// 1) AI 辅助页的说法要和真实能力对上
await page.goto(BASE + '/#/ai')
await page.getByRole('heading', { name: 'AI 辅助' }).waitFor({ timeout: 20000 })
check((await page.getByText('只有三处').count()) > 0, 'AI 页写清「三处」')
check((await page.getByText(/选中一段，可以润色/).count()) > 0, 'AI 页提到正文可润色/降重/降 AI 味')
check((await page.getByText(/没有「生成正文」/).count()) > 0, 'AI 页明说没有生成正文入口')
await shot(page, 's209-ai-page.png')

// 2) 载入示例数据，进正文页
await page.goto(BASE + '/#/projects')
await page.getByRole('button', { name: '载入示例数据' }).first().click()
await page.waitForTimeout(2500)
await page.goto(BASE + '/#/manuscript')
const body_ = page.locator('#manuscript-body')
await body_.waitFor({ timeout: 20000 })
const original = await body_.inputValue()
check(original.length > 80, '正文页有可改的文字', String(original.length) + ' 字')

// 3) 选中一段 → 出现改写条
await body_.evaluate((el) => {
  el.focus()
  el.setSelectionRange(0, 60)
  el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
})
await page.getByText(/^选中 \d+ 字/).waitFor({ timeout: 10000 })
const barText = await page.getByText(/^选中 \d+ 字/).innerText()
check(/选中 60 字/.test(barText), '选中后出现改写条', barText)
check((await page.getByRole('button', { name: '润色', exact: true }).count()) === 1, '有「润色」')
check((await page.getByRole('button', { name: '降重', exact: true }).count()) === 1, '有「降重」')
check((await page.getByRole('button', { name: '降 AI 味', exact: true }).count()) === 1, '有「降 AI 味」')
check((await page.getByText('AI 只改写法，情节不动').count()) === 1, '改写条写明边界')
await shot(page, 's209-selected.png')

// 4) 点润色 → 结果面板（还没进正文）
await page.getByRole('button', { name: '润色', exact: true }).click()
await page.getByText('润色结果').waitFor({ timeout: 20000 })
check(asked === 1, '只发了一次请求', '次数=' + asked)
check((await page.getByText(MOCK).count()) > 0, '结果面板显示改写稿')
check((await body_.inputValue()) === original, '没点替换时正文一个字都没变')
await shot(page, 's209-result.png')

// 5) 替换 → 正文变了，并且能撤
await page.getByRole('button', { name: '替换这一段' }).click()
await page.waitForTimeout(300)
const afterReplace = await body_.inputValue()
check(afterReplace.startsWith(MOCK), '替换后正文以改写稿开头')
check(afterReplace.length === original.length - 60 + MOCK.length, '只换了选中那 60 字，其余没动')
await page.getByText('刚替换了一段。').waitFor({ timeout: 5000 })
check(true, '替换后出现撤销条')
await shot(page, 's209-replaced.png')

// 6) 撤销 → 回到原文
await page.getByRole('button', { name: '撤销', exact: true }).click()
await page.waitForTimeout(300)
check((await body_.inputValue()) === original, '撤销后一字不差地回到原文')

// 7) AI 关掉时不该出现任何 AI 按钮
await page.evaluate(() => sessionStorage.setItem('nf-ai-off', '1'))
await page.reload()
await page.locator('#manuscript-body').waitFor({ timeout: 20000 })
await page.locator('#manuscript-body').evaluate((el) => {
  el.focus()
  el.setSelectionRange(0, 60)
  el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
})
await page.waitForTimeout(600)
check((await page.getByRole('button', { name: '润色', exact: true }).count()) === 0, 'AI 关闭时正文页没有 AI 按钮')
check(asked === 1, '也没偷偷发请求')

check(errors.length === 0, '无页面报错', errors.slice(0, 3).join(' | '))
await browser.close()
log(failed === 0 ? 'ALL PASS' : failed + ' FAILED')
process.exit(failed === 0 ? 0 : 1)



