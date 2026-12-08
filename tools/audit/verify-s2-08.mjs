import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const BASE = 'http://localhost:4173'
const API = 'http://127.0.0.1:8791'
const BACKUP = 'H:\\元页创作平台_恢复合集\\04_数据\\备份快照\\novel-forge-backup-202612061640.json'
const SHOTS = 'H:\\新 小说工作台\\tools\\audit\\shots'
const STATE = path.join(SHOTS, 's208-state.json')
fs.mkdirSync(SHOTS, { recursive: true })

const USER = 'nfb' + String(Date.now()).slice(-6)
const PASS = 'pw-' + String(Date.now()).slice(-6)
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
const errors = []

// 第一次来：导入一本、注册账号、把书推上云端
const ctxA = await browser.newContext({ viewport: { width: 1440, height: 960 } })
const a = await ctxA.newPage()
a.on('pageerror', (e) => errors.push('[A] ' + e.message))
await a.goto(BASE + '/#/projects')
await a.locator('input[type=file]').setInputFiles(BACKUP)
await a.getByRole('button', { name: '先备份再导入' }).click()
await a.waitForTimeout(1500)
await a.getByText('上朝后 满朝文武都弹劾我').first().waitFor({ timeout: 20000 })

await a.goto(BASE + '/#/sync')
await a.getByRole('heading', { name: '同步', exact: true }).waitFor()
await a.getByPlaceholder('https://…').fill(API)
await a.getByPlaceholder('penname').fill(USER)
await a.getByPlaceholder('输入密码').fill(PASS)
await a.getByRole('button', { name: '注册新账号' }).click()
await a.getByText('已登录 · ' + USER).waitFor({ timeout: 20000 })
await a.locator('select').first().selectOption({ index: 1 })
await a.getByRole('button', { name: '登记到云端' }).click()
await a.getByText(/已登记到云端|已经在云上/).waitFor({ timeout: 20000 })
await a.getByRole('button', { name: '立即同步' }).click()
await a.getByText('这次同步的结果').waitFor({ timeout: 25000 })
check(true, '账号建好、书已推上云端')

const tokenInLocal = await a.evaluate(() => localStorage.getItem('nf:sync-token') ?? '')
const tokenInSession = await a.evaluate(() => sessionStorage.getItem('nf:sync-token') ?? '')
check(!!tokenInLocal, 'token 落在 localStorage（关掉浏览器还在）', tokenInLocal.slice(0, 12) + '…')
check(!tokenInSession, '会话存储里不再留一份')

// 记下「关掉浏览器」时的状态
await ctxA.storageState({ path: STATE })
await ctxA.close()

// 关掉浏览器再打开：不用再输密码，直接是登录状态
const ctxB = await browser.newContext({ viewport: { width: 1440, height: 960 }, storageState: STATE })
const b = await ctxB.newPage()
b.on('pageerror', (e) => errors.push('[B] ' + e.message))
await b.goto(BASE + '/#/sync')
await b.getByText('已登录 · ' + USER).waitFor({ timeout: 20000 })
check(true, '重新打开浏览器仍是登录状态（不用再输密码）')
const pwEmpty = await b.getByPlaceholder('输入密码').inputValue()
check(pwEmpty === '', '密码框是空的（没把密码存下来）')
await shot(b, 's208-remembered.png')

// 这台电脑库是空的 → 出现「搬回来」提示条
const banner = b.getByText('这台电脑上还没有书')
check((await banner.count()) > 0, '空库时出现「搬回来」提示条')
await shot(b, 's208-banner.png')
await b.getByRole('button', { name: '把账号里的书搬回本机' }).click()
await b.getByText(/账号里共 1 本/).waitFor({ timeout: 25000 })
const pulled = await b.getByRole('status').innerText()
check(/新落到本机 1 本/.test(pulled), '点一下就把书搬回本机', pulled.replace(/\s+/g, ' ').slice(0, 100))
await b.goto(BASE + '/#/projects')
await b.getByText('上朝后 满朝文武都弹劾我').first().waitFor({ timeout: 20000 })
check(true, '项目库里能看到搬到本机的书')
await shot(b, 's208-after-pull.png')

check(errors.length === 0, '无页面报错', errors.slice(0, 3).join(' | '))
await browser.close()
log(failed === 0 ? 'ALL PASS' : failed + ' FAILED')
process.exit(failed === 0 ? 0 : 1)

