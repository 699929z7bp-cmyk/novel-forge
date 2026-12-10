import { chromium } from 'playwright'

const EXE = 'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const BASE = 'http://localhost:4173'
const FILE = 'C:\\Users\\Administrator\\Documents\\novel-forge-backups\\novel-forge-backup-202612050742.json'
const browser = await chromium.launch({ headless: true, executablePath: EXE })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
const page = await ctx.newPage()
const errors = []
const downloads = []
page.on('pageerror', (e) => errors.push(e.message.slice(0, 140)))
page.on('download', (d) => downloads.push(d.suggestedFilename()))

// 空库首次启动会进登录页；先塞 token 进主界面，再把库清空（模拟「新机器拿旧备份」）
await page.addInitScript(() => {
  localStorage.setItem('nf:sync-token', 'audit-fake')
  localStorage.setItem('nf:sync-user', 'audit')
})
await page.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
await page.goto(`${BASE}/#/settings?tab=data`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(900)

const tabVisible = await page.evaluate(() => document.body.innerText.includes('导出整库 JSON'))
await page.locator('input[type=file]').setInputFiles(FILE)
await page.waitForTimeout(600)
const ledger = await page.evaluate(() => {
  const t = document.body.innerText
  const m = t.match(/将导入[^\n]*/g)
  const c = t.match(/当前库[^\n]*/g)
  return { importLine: m?.[0] ?? '', currentLine: c?.[0] ?? '' }
})
await page.screenshot({ path: 'tools/audit/audit-v3/shots/p0-03-ledger.png' })

await page.getByText('先备份再导入').click()
await page.waitForTimeout(1500)
const after = await page.evaluate(() => ({
  hash: location.hash,
  articles: document.querySelectorAll('article').length,
  body: document.body.innerText.slice(0, 120).replace(/\n/g, ' | '),
}))
await page.screenshot({ path: 'tools/audit/audit-v3/shots/p0-03-after-import.png' })

// 导出按钮：点一下应拿到一份 novel-forge-backup-*.json
await page.goto(`${BASE}/#/settings?tab=data`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(700)
await page.getByText('导出全库 JSON').click()
await page.waitForTimeout(800)

console.log(JSON.stringify({ tabVisible, ledger, after, downloads, errors }, null, 2))
await browser.close()
