import { chromium } from 'playwright'
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const BASE = 'http://localhost:4173'
const API = 'http://localhost:8787'
const BACKUP = 'H:\\元页创作平台_恢复合集\\04_数据\\备份快照\\novel-forge-backup-202612061640.json'
const b = await chromium.launch({ executablePath: EDGE, headless: true })
const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 } })
const p = await ctx.newPage()
p.on('pageerror', (e) => console.log('PAGEERROR', e.message))
p.on('console', (m) => console.log('CONSOLE', m.type(), m.text().slice(0, 200)))
p.on('framenavigated', (f) => { if (f === p.mainFrame()) console.log('NAV', f.url()) })
p.on('requestfailed', (r) => console.log('REQFAIL', r.url(), r.failure()?.errorText))

await p.goto(BASE + '/#/sync')
await p.getByPlaceholder('https://…').fill(API)
await p.getByPlaceholder('you@example.com').fill('dbg@local.dev')
await p.getByRole('button', { name: '发送验证码' }).click()
await p.getByRole('status').waitFor()
const code = ((await p.getByRole('status').innerText()).match(/(\d{6})/) ?? [])[1]
await p.getByRole('button', { name: '登录', exact: true }).click()
await p.getByText('已登录', { exact: true }).waitFor()
console.log('logged in with', code)

await p.goto(BASE + '/#/projects')
await p.locator('input[type=file]').setInputFiles(BACKUP)
await p.getByRole('button', { name: '先备份再导入' }).click()
await p.getByText('上朝后 满朝文武都弹劾我').first().waitFor({ timeout: 15000 })
console.log('imported')

await p.goto(BASE + '/#/sync')
await p.waitForFunction(() => { const s = document.querySelector('select'); return !!s && s.options.length > 1 }, null, { timeout: 20000 })
const opts = await p.locator('select option').allTextContents()
console.log('options', JSON.stringify(opts))
await p.locator('select').first().selectOption({ index: 1 })
console.log('value after select', await p.locator('select').first().inputValue())
const btn = p.getByRole('button', { name: '登记到云端' })
console.log('登记 disabled?', await btn.isDisabled())
await btn.click()
await p.waitForTimeout(2500)
console.log('URL now', p.url())
const status = await p.getByRole('status').allTextContents()
console.log('status', JSON.stringify(status))
await p.screenshot({ path: 'shots/dbg-collab.png', timeout: 20000 })
await b.close()
