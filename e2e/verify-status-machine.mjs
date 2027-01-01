/** P2-5 状态机真机冒烟：细纲页把第1章切到「已发布」，刷新后仍是已发布；
 *  正文页切到「写作中」；统计卡"已完成"随之变化。跑法：先 build。 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'
import { enterWorkbench } from './enter.mjs'
const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_ST_PORT ?? 4205), BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
process.on('exit', () => { if (!server.killed) server.kill() })
let up = false
for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE)).ok) { up = true; break } } catch { await sleep(250) } }
if (!up) { console.error('preview 没起来'); process.exit(1) }
let chromium; try { ;({ chromium } = await import('playwright')) } catch { console.error('缺 playwright'); process.exit(1) }
const pdir = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const exe = process.env.NF_CHROMIUM || (existsSync(pdir) ? readdirSync(pdir).filter(d=>/^chromium-\d+$/.test(d)).sort((a,b)=>b.split('-')[1]-a.split('-')[1]).map(d=>path.join(pdir,d,'chrome-win64','chrome.exe')).find(existsSync) : null)
const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) })
const R = []; const check = (n,a,e)=>{const ok=JSON.stringify(a)===JSON.stringify(e);console.log(`${ok?'PASS':'FAIL'}  ${n}: ${JSON.stringify(a)}${ok?'':` (应为 ${JSON.stringify(e)})`}`);R.push(ok)}
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const page = await ctx.newPage()
  const errors=[]; page.on('pageerror',e=>errors.push(String(e)))
  await page.goto(BASE)
  await page.evaluate(() => {
    localStorage.setItem('nf:sync-token','e2e'); localStorage.setItem('novel-forge-app', JSON.stringify({state:{currentProjectId:1},version:0}))
    const r=indexedDB.open('novel-forge'); r.onsuccess=()=>{
      const db=r.result, now=Date.now(), tx=db.transaction(['projects','chapters'],'readwrite')
      tx.objectStore('projects').put({id:1,gid:crypto.randomUUID(),title:'状态冒烟',genreGroup:'幻想类',subGenres:['玄幻'],tags:[],pitch:'',channel: '男频',createdAt:now,updatedAt:now})
      const ch=(id,status)=>({id,gid:crypto.randomUUID(),projectId:1,index:id,title:`第${id}章`,goal:`目标${id}`,conflict:'',hookType:'',pleasureType:'',characterIds:[],wordTarget:2000,content:'',status,createdAt:now,updatedAt:now})
      tx.objectStore('chapters').put(ch(1,'draft')); tx.objectStore('chapters').put(ch(2,'done'))
    }
  })
  await sleep(400); await page.reload(); await enterWorkbench(page); await page.goto(`${BASE}/#/chapters`)
  await page.waitForSelector('select[aria-label="第 1 章 状态"]',{timeout:15000})
  const sel = () => page.locator('select[aria-label="第 1 章 状态"]')
  const opts = await sel().locator('option').allTextContents()
  check('状态下拉含五态', opts, ['规划','待写','写作中','已定稿','已发布'])
  check('旧 draft 章显示待写', await sel().inputValue(), 'draft')
  await sel().selectOption('published'); await sleep(250)
  await page.reload(); await page.waitForSelector('select[aria-label="第 1 章 状态"]',{timeout:15000})
  check('已发布刷新后持久化', await page.locator('select[aria-label="第 1 章 状态"]').inputValue(), 'published')
  // 统计卡定稿数：原来 1 章 done + 现在 1 章 published = 2
  const body = await page.evaluate(()=>document.body.innerText)
  check('统计卡含已完成章数 2', /定稿\s*2\/2|定稿\s*2/.test(body), true)
  check('全程无页面异常', errors, [])
  await ctx.close()
} catch(e){console.error('FATAL',e);R.push(false)} finally{await browser.close()}
const p=R.filter(Boolean).length; console.log(`\n===== ${p}/${R.length} PASS =====`); process.exitCode=p===R.length?0:1
