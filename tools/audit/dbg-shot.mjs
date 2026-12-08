import { chromium } from 'playwright'
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const BACKUP = 'H:\\元页创作平台_恢复合集\\04_数据\\备份快照\\novel-forge-backup-202612061640.json'
const b = await chromium.launch({ executablePath: EDGE, headless: true })
const p = await (await b.newContext({ viewport: { width: 1440, height: 960 } })).newPage()
const shoot = async (name) => {
  try { await p.screenshot({ path: 'shots/' + name, timeout: 8000 }); console.log(name, 'ok') } catch (e) { console.log(name, 'FAIL', e.message.split('\n')[0]) }
}
await p.goto('http://localhost:4173/#/projects')
await p.waitForTimeout(800)
await shoot('dbg-a-before-import.png')
await p.locator('input[type=file]').setInputFiles(BACKUP)
await p.getByRole('button', { name: '先备份再导入' }).click()
await p.getByText('上朝后 满朝文武都弹劾我').first().waitFor({ timeout: 15000 })
await shoot('dbg-b-after-import.png')
await p.goto('http://localhost:4173/#/sync')
await p.getByRole('heading', { name: '同步', exact: true }).waitFor()
await p.waitForTimeout(600)
await shoot('dbg-c-sync.png')
// 试 CDP 直接抓
try {
  const cdp = await p.context().newCDPSession(p)
  const r = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  const fs = await import('node:fs')
  fs.writeFileSync('shots/dbg-d-cdp.png', Buffer.from(r.data, 'base64'))
  console.log('cdp ok', r.data.length)
} catch (e) { console.log('cdp FAIL', e.message.split('\n')[0]) }
await b.close()
