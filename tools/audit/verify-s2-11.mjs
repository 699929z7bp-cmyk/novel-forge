import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const BASE = 'http://localhost:4173'
const API = 'http://127.0.0.1'
const BACKUP = 'H:\\元页创作平台_恢复合集\\04_数据\\备份快照\\novel-forge-backup-202612061640.json'
const SHOTS = 'H:\\新 小说工作台\\tools\\audit\\shots'
fs.mkdirSync(SHOTS, { recursive: true })

const USER = 'nft' + String(Date.now()).slice(-6)
const PASS = 'pw-' + String(Date.now()).slice(-6)
const CH_GID = crypto.randomUUID()

const log = (...a) => console.log('[verify]', ...a)
let failed = 0
const check = (ok, label, extra = '') => {
  log(ok ? 'PASS' : 'FAIL', label, extra)
  if (!ok) failed++
}
const shot = async (page, name) => {
  const p = path.join(SHOTS, name)
  await page.waitForTimeout(450)
  await page.screenshot({ path: p, timeout: 20000 })
  log('shot', p)
}

const call = async (token, p, body) => {
  const r = await fetch(API + p, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    body: JSON.stringify(body),
  })
  return { status: r.status, data: await r.json().catch(() => ({})) }
}

const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const errors = []
const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 } })
const a = await ctx.newPage()
a.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
a.on('pageerror', (e) => errors.push('pageerror: ' + e.message))

// 导入真实备份 → 注册 → 登记 → 首次同步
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

const st = await a.evaluate(async () => {
  const token = localStorage.getItem('nf:sync-token')
  const gid = await new Promise((res, rej) => {
    const rq = indexedDB.open('novel-forge')
    rq.onsuccess = () => {
      const d = rq.result
      const req = d.transaction('projects', 'readonly').objectStore('projects').getAll()
      req.onsuccess = () => res(req.result[0]?.gid)
      req.onerror = () => rej(req.error)
    }
    rq.onerror = () => rej(rq.error)
  })
  return { token, gid }
})
check(!!st.token && !!st.gid, '拿到本地 token 与项目 gid', st.gid)

// 远端塞一章（模拟另一台设备写进来），界面上拉下来
const now = Date.now()
await call(st.token, '/sync/push', { projectGid: st.gid, ops: [{ opId: crypto.randomUUID(), tbl: 'chapters', gid: CH_GID, op: 'upsert', payload: { index: 1, title: '会被删的一章', content: '正文', updatedAt: now - 5000, __updatedAt: now - 5000 } }] })
await a.getByRole('button', { name: '立即同步' }).click()
await a.waitForTimeout(2500)
const hasCh = async () => a.evaluate(async (gid) => {
  const d = await new Promise((res, rej) => {
    const rq = indexedDB.open('novel-forge')
    rq.onsuccess = () => res(rq.result)
    rq.onerror = () => rej(rq.error)
  })
  return await new Promise((res, rej) => {
    const req = d.transaction('chapters', 'readonly').objectStore('chapters').getAll()
    req.onsuccess = () => res(req.result.some((r) => r.gid === gid))
    req.onerror = () => rej(req.error)
  })
}, CH_GID)
check(await hasCh(), '远端那一章被拉进本机')

// 远端删掉它，再同步：本地要跟着没，且结果里报「删除 1 条」
await call(st.token, '/sync/push', { projectGid: st.gid, ops: [{ opId: crypto.randomUUID(), tbl: 'chapters', gid: CH_GID, op: 'delete', payload: { __updatedAt: now } }] })
await a.getByRole('button', { name: '立即同步' }).click()
await a.waitForTimeout(2500)
const msg = await a.getByRole('status').innerText()
check(/删除 [1-9]/.test(msg), '同步结果里报了删除条数', msg.replace(/\s+/g, ' ').slice(0, 90))
check(!(await hasCh()), '本地那一章被墓碑清掉了')
await shot(a, 's211-tomb.png')

// 再同步一次：墓碑每次都下发，不能反复报删除
await a.getByRole('button', { name: '立即同步' }).click()
await a.waitForTimeout(2000)
const msg2 = await a.getByRole('status').innerText()
check(!/删除 [1-9]/.test(msg2), '第二次同步不重复删（墓碑幂等）', msg2.replace(/\s+/g, ' ').slice(0, 90))

check(errors.length === 0, '控制台没有报错', errors.slice(0, 3).join(' | '))
await browser.close()
log(failed === 0 ? 'ALL PASS' : failed + ' FAILED')
process.exit(failed === 0 ? 0 : 1)
