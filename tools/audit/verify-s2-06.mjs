import { chromium } from 'playwright'
import path from 'node:path'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const BASE = 'http://localhost:4173'
const API = 'http://localhost:8787'
const BACKUP = 'H:\\元页创作平台_恢复合集\\04_数据\\备份快照\\novel-forge-backup-202612061640.json'
const SHOTS = 'H:\\新 小说工作台\\tools\\audit\\shots'

const log = (...a) => console.log('[collab]', ...a)
let failed = 0
const check = (ok, label, extra = '') => {
  log(ok ? 'PASS' : 'FAIL', label, extra)
  if (!ok) failed++
}
const shot = async (page, name) => {
  await page.waitForTimeout(400)
  await page.screenshot({ path: path.join(SHOTS, name), timeout: 20000 })
  log('shot', name)
}

const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const errors = []

async function newUser(email) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(email + ' pageerror: ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(email + ' console: ' + m.text()) })
  await page.goto(BASE + '/#/sync')
  await page.getByPlaceholder('https://…').fill(API)
  await page.getByPlaceholder('you@example.com').fill(email)
  await page.getByRole('button', { name: '发送验证码' }).click()
  const msg = page.getByRole('status')
  await msg.waitFor({ timeout: 15000 })
  const code = ((await msg.innerText()).match(/(\d{6})/) ?? [])[1]
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.getByText('已登录', { exact: true }).waitFor({ timeout: 15000 })
  check(!!code, `${email} 登录成功`, code)
  return { ctx, page }
}

async function pickProject(page) {
  const sel = page.locator('select').first()
  await page.waitForFunction(() => {
    const s = document.querySelector('select')
    return !!s && s.options.length > 1
  }, null, { timeout: 20000 })
  await sel.selectOption({ index: 1 })
  return sel
}

// ---- A：作者本人 ----
const A = await newUser('author@local.dev')
await A.page.goto(BASE + '/#/projects')
await A.page.locator('input[type=file]').setInputFiles(BACKUP)
await A.page.getByRole('button', { name: '先备份再导入' }).click()
await A.page.getByText('上朝后 满朝文武都弹劾我').first().waitFor({ timeout: 15000 })
// 导入完成后 Layout 会延迟 600ms 强刷一次（切库），等它刷完再往下点，否则请求会被刷掉
await A.page.waitForTimeout(1500)
await A.page.waitForLoadState('load')
await A.page.goto(BASE + '/#/sync')
await pickProject(A.page)
await A.page.getByRole('button', { name: '登记到云端' }).click()
await A.page.getByText(/已登记到云端|已经在云上/).waitFor({ timeout: 15000 })
await A.page.getByRole('button', { name: '立即同步' }).click()
await A.page.getByText('这次同步的结果').waitFor({ timeout: 20000 })

await A.page.getByRole('button', { name: '生成邀请码' }).click()
const codeEl = A.page.locator('code').first()
await codeEl.waitFor({ timeout: 15000 })
const invite = (await codeEl.innerText()).trim()
check(/^[A-Z0-9]{6,10}$/.test(invite), '生成邀请码', invite)
await shot(A.page, 's206-invite.png')

// ---- B：合作者 ----
const B = await newUser('coauthor@local.dev')
await B.page.goto(BASE + '/#/sync')
await B.page.locator('select').first().waitFor()
check((await B.page.locator('select option').count()) <= 1, 'B 本地一开始没有书')
await B.page.getByPlaceholder('邀请码').fill(invite)
await B.page.getByRole('button', { name: '加入' }).click()
const joined = B.page.getByRole('status')
await joined.waitFor({ timeout: 25000 })
const joinedText = await joined.innerText()
log('join msg:', joinedText.replace(/\s+/g, ' '))
check(/已把《上朝后 满朝文武都弹劾我》/.test(joinedText), 'B 用邀请码把书拉到了本地')
check(/带回 \d+ 条数据/.test(joinedText), '加入时带回了云端数据条数')

await B.page.goto(BASE + '/#/projects')
await B.page.getByText('上朝后 满朝文武都弹劾我').first().waitFor({ timeout: 15000 })
check(true, 'B 的项目库里出现了这本书')
await shot(B.page, 's206-joined.png')

// B 改一笔 → 同步 → A 拉下来能看到
await B.page.getByText('上朝后 满朝文武都弹劾我').first().click()
await B.page.goto(BASE + '/#/setup')
const topic = B.page.getByPlaceholder('一个只能看见未来 24 小时报修单的夜班物业……')
await topic.waitFor({ timeout: 15000 })
await topic.fill('B 加的一句话题材')
await B.page.getByText('已自动保存').waitFor({ timeout: 10000 })
await B.page.goto(BASE + '/#/sync')
await pickProject(B.page)
await B.page.getByRole('button', { name: '立即同步' }).click()
await B.page.getByText('这次同步的结果').waitFor({ timeout: 20000 })
check(true, 'B 把自己的改动推上去了')

// A 拉一次，标题/一句话题材应是 B 的值
await pickProject(A.page)
await A.page.getByRole('button', { name: '立即同步' }).click()
await A.page.getByText('这次同步的结果').waitFor({ timeout: 20000 })
await A.page.goto(BASE + '/#/setup')
await A.page.waitForTimeout(800)
const aTopic = await A.page.getByPlaceholder('一个只能看见未来 24 小时报修单的夜班物业……').inputValue()
check(aTopic === 'B 加的一句话题材', 'A 这边收到了 B 的改动', aTopic)
await shot(A.page, 's206-a-sees-b.png')

check(errors.length === 0, '两个会话都无控制台报错', errors.slice(0, 3).join(' | '))
await browser.close()
log(failed === 0 ? 'ALL PASS' : failed + ' FAILED')
process.exit(failed === 0 ? 0 : 1)




