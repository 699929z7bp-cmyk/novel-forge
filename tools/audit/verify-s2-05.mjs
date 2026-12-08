import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const BASE = 'http://localhost:4173'
const API = 'http://localhost:8787'
const BACKUP = 'H:\\元页创作平台_恢复合集\\04_数据\\备份快照\\novel-forge-backup-202612061640.json'
const SHOTS = 'H:\\新 小说工作台\\tools\\audit\\shots'
fs.mkdirSync(SHOTS, { recursive: true })

const log = (...a) => console.log('[verify]', ...a)
const shot = async (page, name) => {
  const p = path.join(SHOTS, name)
  await page.waitForTimeout(500)
  await page.screenshot({ path: p, timeout: 20000 })
  log('shot', p)
}

const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 } })
const page = await ctx.newPage()
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))

let failed = 0
const check = (ok, label, extra = '') => {
  log(ok ? 'PASS' : 'FAIL', label, extra)
  if (!ok) failed++
}

// 1) 导入真实备份（走界面，不直接写库）
await page.goto(BASE + '/#/projects')
await page.locator('input[type=file]').setInputFiles(BACKUP)
await page.getByRole('button', { name: '先备份再导入' }).click()
await page.getByText('上朝后 满朝文武都弹劾我').first().waitFor({ timeout: 15000 })
check(true, '导入真实备份后项目出现')

// 2) 侧栏入口 + 文案改真
const aside = page.locator('aside').first()
check(await aside.getByText('同步', { exact: true }).count() > 0, '侧栏有「同步」入口')
check(await aside.getByText('开了「同步」才会上传', { exact: false }).count() > 0, '侧栏文案不再说不实的不上传')

// 3) 进同步页：未登录态
await page.goto(BASE + '/#/sync')
await page.getByRole('heading', { name: '同步', exact: true }).waitFor()
check(await page.getByText('未登录').count() > 0, '初始未登录')
check(await page.getByRole('button', { name: '登录' }).isDisabled(), '未填邮箱+验证码时登录按钮禁用')
await shot(page, 's205-sync-empty.png')

// 4) 发验证码 → 登录
await page.getByPlaceholder('https://…').fill(API)
await page.getByPlaceholder('you@example.com').fill('s205@local.dev')
await page.getByRole('button', { name: '发送验证码' }).click()
await page.getByText(/验证码已生成/).waitFor({ timeout: 15000 })
const msg = await page.getByRole('status').innerText()
const code = (msg.match(/(\d{6})/) ?? [])[1] ?? ''
check(!!code, '开发模式回显 6 位验证码', code)
const codeInput = page.getByPlaceholder('6 位')
check((await codeInput.inputValue()) === code, '验证码自动填进输入框')

await page.getByRole('button', { name: '登录' }).click()
await page.getByText('已登录', { exact: true }).waitFor({ timeout: 15000 })
check(true, '登录成功')
check(await page.getByRole('button', { name: '退出登录' }).count() === 1, '出现「退出登录」')
await shot(page, 's205-signed-in.png')

// 5) 选书 → 登记 → 首次同步
const sel = page.locator('select').first()
await sel.selectOption({ index: 1 })
const projectGid = await page.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
  const rows = await new Promise((res, rej) => {
    const tx = db.transaction('projects', 'readonly')
    const req = tx.objectStore('projects').getAll()
    req.onsuccess = () => res(req.result)
    req.onerror = () => rej(req.error)
  })
  return rows[0]?.gid ?? ''
})
check(!!projectGid, '项目已带 gid', projectGid)

await page.getByRole('button', { name: '登记到云端' }).click()
await page.getByText(/已登记到云端|已经在云上/).waitFor({ timeout: 15000 })
check(true, '登记到云端成功')

await page.getByRole('button', { name: '立即同步' }).click()
await page.getByText('这次同步的结果').waitFor({ timeout: 20000 })
const pushed = await page.locator('div').filter({ hasText: /^推上去$/ }).first().locator('..').innerText()
check(/[1-9]/.test(pushed), '首次同步真的推了数据', pushed.replace(/\s+/g, ' '))
const mergedBox = await page.getByText('被远端顶掉').count()
check(mergedBox > 0, '结果区有「被远端顶掉」这一格')
await shot(page, 's205-sync-first.png')

// 6) 制造一次真实的覆盖：云端先占住更新的时间，再在界面上改同一块
const token = await page.evaluate(() => sessionStorage.getItem('nf:sync-token') ?? '')
const row = await page.evaluate(async (gid) => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
  const all = await new Promise((res, rej) => {
    const tx = db.transaction('projects', 'readonly')
    const req = tx.objectStore('projects').getAll()
    req.onsuccess = () => res(req.result)
    req.onerror = () => rej(req.error)
  })
  return all.find((x) => x.gid === gid)
}, projectGid)
const { id: _drop, ...rest } = row
const future = { ...rest, topicLine: '云端先写的这一句（更晚）', __updatedAt: Date.now() + 600000 }
const craft = await page.evaluate(
  async ({ api, token, gid, payload }) => {
    const r = await fetch(api + '/sync/push', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({
        projectGid: gid,
        ops: [{ opId: 'probe-' + Date.now(), tbl: 'projects', gid, op: 'upsert', payload }],
      }),
    })
    return { status: r.status, body: await r.json() }
  },
  { api: API, token, gid: projectGid, payload: future },
)
check(craft.status === 200, '云端占位推送成功', JSON.stringify(craft.body).slice(0, 120))

await page.goto(BASE + '/#/setup')
const topicBox = page.getByPlaceholder('一个只能看见未来 24 小时报修单的夜班物业……')
await topicBox.waitFor({ timeout: 15000 })
await topicBox.fill('本机刚改的一句话题材（更早）')
await page.getByText('已自动保存').waitFor({ timeout: 10000 })
check(true, '本机改动已自动保存并进待推队列')

await page.goto(BASE + '/#/sync')
await page.locator('select').first().selectOption({ index: 1 })
await page.getByRole('button', { name: '立即同步' }).click()
await page.getByText('这次同步的结果').waitFor({ timeout: 20000 })
const warn = page.getByText(/被云端的新版本覆盖了/)
const hasWarn = await warn.count() > 0
check(hasWarn, '冲突回执 UI 真的出现')
if (hasWarn) {
  const warnText = await warn.innerText()
  log('warn:', warnText.replace(/\s+/g, ' ').slice(0, 160))
  check(/一句话题材|topicLine|项目/.test(await page.getByText(/让位给了更晚的版本/).first().innerText()), '回执点名了具体哪块字段')
}
await shot(page, 's205-merge-warn.png')

// 7) 退出登录：数据仍在，只是不再上传
await page.getByRole('button', { name: '退出登录' }).click()
await page.getByText('未登录').waitFor({ timeout: 10000 })
check(await page.evaluate(() => sessionStorage.getItem('nf:sync-token')) === null, '退出后 token 从会话存储清掉')
await shot(page, 's205-logout.png')

check(errors.length === 0, '无控制台报错', errors.slice(0, 3).join(' | '))

await browser.close()
log(failed === 0 ? 'ALL PASS' : failed + ' FAILED')
process.exit(failed === 0 ? 0 : 1)




