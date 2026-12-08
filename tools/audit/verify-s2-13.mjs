import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const SHOTS = 'H:\\新 小说工作台\\tools\\audit\\shots'
const PUB = 'http://h2b6c646.natappfree.cc'
fs.mkdirSync(SHOTS, { recursive: true })
let failed = 0
const check = (ok, label, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', label, extra); if (!ok) failed++ }
const shot = async (page, name) => {
  const p = path.join(SHOTS, name)
  await page.waitForTimeout(500)
  await page.screenshot({ path: p, timeout: 20000 })
  console.log('shot', p)
}

const browser = await chromium.launch({ executablePath: EDGE, headless: true })

// 1) 本机 80：一个端口既发页面又发 API
const c1 = await browser.newContext({ viewport: { width: 1440, height: 960 } })
const a = await c1.newPage()
const errs = []
a.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })
a.on('pageerror', (e) => errs.push('pageerror: ' + e.message))
await a.goto('http://127.0.0.1/#/sync')
await a.getByRole('heading', { name: '同步', exact: true }).waitFor({ timeout: 20000 })
const v1 = await a.getByPlaceholder('https://…').inputValue()
check(v1 === 'http://127.0.0.1', '服务器地址自动填成当前域名', v1)

const user = 'nfs' + String(Date.now()).slice(-6)
await a.getByPlaceholder('penname').fill(user)
await a.getByPlaceholder('输入密码').fill('pw-123456')
await a.getByRole('button', { name: '注册新账号' }).click()
await a.getByText('已登录 · ' + user).waitFor({ timeout: 20000 })
check(true, '在同源页面里直接注册成功（不用填服务器地址）')
await shot(a, 's213-same-origin.png')

// 2) 公网隧道：同一份页面从外网打开
const c2 = await browser.newContext({ viewport: { width: 1440, height: 960 } })
const b = await c2.newPage()
const errs2 = []
b.on('pageerror', (e) => errs2.push('pageerror: ' + e.message))
await b.goto(PUB + '/#/sync', { timeout: 60000 })
await b.getByRole('heading', { name: '同步', exact: true }).waitFor({ timeout: 40000 })
const v2 = await b.getByPlaceholder('https://…').inputValue()
check(v2 === PUB, '公网网址打开后地址自动填成公网域名', v2)
await shot(b, 's213-public.png')

check(errs.length === 0, '本机页面无报错', errs.slice(0, 2).join(' | '))
check(errs2.length === 0, '公网页面无报错', errs2.slice(0, 2).join(' | '))
await browser.close()
console.log(failed === 0 ? 'ALL PASS' : failed + ' FAILED')
process.exit(failed === 0 ? 0 : 1)
