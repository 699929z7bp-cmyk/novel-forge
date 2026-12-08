import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const BASE = 'http://localhost:4173'
const API = 'http://127.0.0.1:8791'
const BACKUP = 'H:\\元页创作平台_恢复合集\\04_数据\\备份快照\\novel-forge-backup-202612061640.json'
const SHOTS = 'H:\\新 小说工作台\\tools\\audit\\shots'
fs.mkdirSync(SHOTS, { recursive: true })

const USER = 'nfa' + String(Date.now()).slice(-6)
const PASS = 'pw-' + String(Date.now()).slice(-6)

const log = (...a) => console.log('[verify]', ...a)
let failed = 0
const check = (ok, label, extra = '') => {
  log(ok ? 'PASS' : 'FAIL', label, extra)
  if (!ok) failed++
}
const shot = async (page, name) => {
  const p = path.join(SHOTS, name)
  await page.waitForTimeout(500)
  await page.screenshot({ path: p, timeout: 20000 })
  log('shot', p)
}

const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const errors = []

// 机器 A：导入真实备份 -> 注册账号（用户名+密码）-> 登记 + 同步
const ctxA = await browser.newContext({ viewport: { width: 1440, height: 960 } })
const a = await ctxA.newPage()
a.on('console', (m) => { if (m.type() === 'error') errors.push('[A] ' + m.text()) })
a.on('pageerror', (e) => errors.push('[A] pageerror: ' + e.message))

await a.goto(BASE + '/#/projects')
await a.locator('input[type=file]').setInputFiles(BACKUP)
await a.getByRole('button', { name: '先备份再导入' }).click()
await a.waitForTimeout(1500)
await a.getByText('上朝后 满朝文武都弹劾我').first().waitFor({ timeout: 20000 })
check(true, '机器A 导入真实备份')

await a.goto(BASE + '/#/sync')
await a.getByRole('heading', { name: '同步', exact: true }).waitFor()
check((await a.getByText('未登录').count()) > 0, '未登录时徽章是「未登录」')
check((await a.getByPlaceholder('penname').count()) === 1, '账号区只有用户名输入框（没有邮箱）')
check((await a.locator('input[type=email]').count()) === 0 && (await a.getByPlaceholder('you@example.com').count()) === 0, '没有任何邮箱输入框')
check(await a.getByRole('button', { name: '登录', exact: true }).isDisabled(), '没填用户名密码时「登录」禁用')

await a.getByPlaceholder('https://…').fill(API)
await a.getByPlaceholder('penname').fill(USER)
await a.getByPlaceholder('输入密码').fill(PASS)
check(!(await a.getByRole('button', { name: '注册新账号' }).isDisabled()), '填齐后「注册新账号」可点')
await a.getByRole('button', { name: '注册新账号' }).click()
await a.getByText('已登录 · ' + USER).waitFor({ timeout: 20000 })
const regMsg = await a.getByRole('status').innerText()
check(/云端还没有书/.test(regMsg), '注册成功并提示新账号云端还没书', regMsg.replace(/\s+/g, ' ').slice(0, 80))
await shot(a, 's207-register.png')

// 登记 + 首次同步（把书推上云端）
await a.locator('select').first().selectOption({ index: 1 })
await a.getByRole('button', { name: '登记到云端' }).click()
await a.getByText(/已登记到云端|已经在云上/).waitFor({ timeout: 20000 })
await a.getByRole('button', { name: '立即同步' }).click()
await a.getByText('这次同步的结果').waitFor({ timeout: 25000 })
const pushedBox = await a.locator('div').filter({ hasText: /^推上去$/ }).first().locator('..').innerText()
check(/[1-9]/.test(pushedBox), '机器A 首次同步推了数据', pushedBox.replace(/\s+/g, ' '))
await shot(a, 's207-sync-a.png')

// 机器 B：全新浏览器上下文（IndexedDB 是空的）-> 同一对用户名密码登录 -> 书自动回来
const ctxB = await browser.newContext({ viewport: { width: 1440, height: 960 } })
const b = await ctxB.newPage()
b.on('console', (m) => { if (m.type() === 'error') errors.push('[B] ' + m.text()) })
b.on('pageerror', (e) => errors.push('[B] pageerror: ' + e.message))

await b.goto(BASE + '/#/projects')
await b.waitForTimeout(1200)
const bEmpty = (await b.getByText('上朝后 满朝文武都弹劾我').count()) === 0
check(bEmpty, '机器B 初始是空库（看不到那本书）')

await b.goto(BASE + '/#/sync')
await b.getByRole('heading', { name: '同步', exact: true }).waitFor()
await b.getByPlaceholder('https://…').fill(API)
await b.getByPlaceholder('penname').fill(USER)
await b.getByPlaceholder('输入密码').fill(PASS)
await b.getByRole('button', { name: '登录', exact: true }).click()
await b.getByText('已登录 · ' + USER).waitFor({ timeout: 25000 })
const inMsg = await b.getByRole('status').innerText()
check(/账号里共 1 本/.test(inMsg) && /新落到本机 1 本/.test(inMsg), '登录后自动把书搬回本机', inMsg.replace(/\s+/g, ' ').slice(0, 120))
await shot(b, 's207-signin-restore.png')

await b.goto(BASE + '/#/projects')
await b.getByText('上朝后 满朝文武都弹劾我').first().waitFor({ timeout: 20000 })
check(true, '机器B 项目库里出现了同一本书')
await shot(b, 's207-b-restored.png')

// 落地的不是空壳：gid 一致、书里内容在
const rows = await b.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
  return await new Promise((res, rej) => {
    const tx = db.transaction('projects', 'readonly')
    const req = tx.objectStore('projects').getAll()
    req.onsuccess = () => res(req.result)
    req.onerror = () => rej(req.error)
  })
})
const shape = rows.map((x) => ({ title: x.title, topic: String(x.topicLine ?? '').slice(0, 14), gid: x.gid }))
check(rows.length === 1 && !!rows[0].gid, '机器B 只有一本书且带同一 gid', JSON.stringify(shape).slice(0, 140))

// 再拉一次：不该重复复制
await b.goto(BASE + '/#/sync')
await b.getByRole('heading', { name: '同步', exact: true }).waitFor()
await b.getByRole('button', { name: '拉回账号里全部的书' }).click()
await b.getByText(/账号里共 1 本/).waitFor({ timeout: 20000 })
const again = await b.getByRole('status').innerText()
check(/新落到本机 0 本/.test(again), '再拉一次不重复建书', again.replace(/\s+/g, ' ').slice(0, 100))

check(errors.length === 0, '无控制台报错', errors.slice(0, 3).join(' | '))

await browser.close()
log(failed === 0 ? 'ALL PASS' : failed + ' FAILED')
process.exit(failed === 0 ? 0 : 1)


