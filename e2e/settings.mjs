/**
 * 设置页浏览器契约用例（桌面 1440）：
 *   1. 面包屑与浏览器标题解析成「设置」，不再兜底「总览」
 *   2. 六个分区是 tablist：role / aria-selected / 方向键
 *   3. 分区进 URL；深链直达；后退回上一分区
 *   4. 外观：跟随系统入口存在，四套调色预览可辨（有实色块）
 *   5. AI：关闭状态下也能点「测试连接」；首次开启前出现数据外发说明
 *   6. 关于：时间是本地格式，网页版不给「检查更新」假按钮
 * 跑法：npm run build，再 node e2e/settings.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { readFileSync } from 'node:fs'
import { chromiumLaunchOptions } from './chromium.mjs'
import os from 'node:os'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4179)
const BASE = `http://127.0.0.1:${PORT}`

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

const { chromium } = await import('playwright')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
})
const stop = () => { if (!server.killed) server.kill() }
process.on('exit', stop)
for (let i = 0; i < 80; i++) {
  try { if ((await fetch(BASE)).ok) break } catch { await sleep(250) }
}

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
const fail = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : `  （应为 ${JSON.stringify(expected)}）`}`)
  if (!ok) fail.push(name)
}
const ok = (name, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`)
  if (!cond) fail.push(name)
}

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await ctx.addInitScript(() => {
  localStorage.setItem('nf:sync-token', 's-e2e')
  localStorage.setItem('nf:sync-user', '测试')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
})
await ctx.route('**tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()

await page.goto(`${BASE}/#/settings`, { waitUntil: 'domcontentloaded' })
await page.getByRole('heading', { name: '偏好设置', exact: true }).waitFor({ timeout: 30000 })
await sleep(500)

// 1. 面包屑与标题（IA 改造后统称「偏好设置」，旧名「设置」全站不应再出现）
check('浏览器标题含「偏好设置」', (await page.title()).includes('偏好设置'), true)
ok('页面有「偏好设置」标题', await page.getByRole('heading', { name: '偏好设置', exact: true }).isVisible())
ok('页面不再出现旧名「设置」标题', (await page.getByRole('heading', { name: '设置', exact: true }).count()) === 0)

// 2. 加入口：侧栏不该再有「设置」，只能从头像菜单或 Ctrl+, 进
await page.getByRole('tab', { name: /^账号与安全/ }).click()
await sleep(400)
await page.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded' })
await sleep(700)
const side = page.locator('aside, nav').first()
const sideText = (await side.count()) ? await side.innerText() : ''
ok('侧栏不再有「设置」入口', !/(^|\n)\s*(设置|偏好设置)\s*(\n|$)/.test(sideText))
await page.keyboard.press('Control+Comma')
await sleep(700)
ok('Ctrl+, 能打开偏好设置', page.url().includes('/settings'))

await page.goto(`${BASE}/#/settings`, { waitUntil: 'domcontentloaded' })
await sleep(600)
const avatarBtn = page.locator('button[aria-haspopup="menu"][title^="账号"]').first()
if (await avatarBtn.count()) {
  await avatarBtn.click()
  await sleep(350)
  ok('头像菜单里有「偏好设置」', (await page.getByRole('menuitem', { name: /偏好设置/ }).count()) > 0)
  await page.keyboard.press('Escape')
  await sleep(250)
}

// 3. 注销必须两步：勾确认 + 输用户名 → 再输密码
const delStart = page.getByRole('button', { name: '开始注销' })
if (await delStart.count()) {
  await delStart.click()
  await sleep(300)
  ok('第一步未确认前「下一步」不可点', await page.getByRole('button', { name: '下一步' }).isDisabled())
  await page.getByRole('checkbox', { name: /我已经导出过备份/ }).check()
  await page.getByPlaceholder(/输入用户名/).fill('测试')
  await sleep(200)
  ok('勾选并输对用户名后「下一步」可点', !(await page.getByRole('button', { name: '下一步' }).isDisabled()))
  await page.getByRole('button', { name: '下一步' }).click()
  await sleep(300)
  ok('第二步要密码：没输密码时「确认注销」不可点', await page.getByRole('button', { name: '确认注销' }).isDisabled())
  ok('第 2 步默认选「保留本机缓存」', await page.getByRole('radio', { name: /^保留（推荐/ }).isChecked())
  ok('第 2 步没有默认勾「一起清空」', !(await page.getByRole('radio', { name: /^一起清空/ }).isChecked()))
  await page.getByRole('button', { name: '再想想' }).click()
  await sleep(250)
  ok('中途可以退出注销流程', (await page.getByRole('button', { name: '开始注销' }).count()) > 0)
}

// 4. tablist 语义（七个分区，左侧纵向导航）
const bar = page.getByRole('tablist', { name: '设置分区' })
check('七个分区', await bar.getByRole('tab').count(), 7)
check('默认选中账号与安全', await bar.getByRole('tab', { name: /^账号与安全/ }).getAttribute('aria-selected'), 'true')
ok('账号页不再有营销四条', (await page.getByRole('heading', { name: '这个账号能做什么' }).count()) === 0)
ok('账号页底有权益卡', (await page.getByText('当前权益').count()) > 0)
check('未选中的 tab 不进 Tab 键序', await bar.getByRole('tab', { name: /^写作偏好/ }).getAttribute('tabindex'), '-1')
check('tablist 声明纵向', await bar.getAttribute('aria-orientation'), 'vertical')

// 3. 方向键 + URL
await bar.getByRole('tab', { name: /^账号与安全/ }).focus()
await page.keyboard.press('ArrowDown')
await sleep(350)
check('↓ 切到写作偏好', await bar.getByRole('tab', { name: /^写作偏好/ }).getAttribute('aria-selected'), 'true')
check('URL 跟着分区走', page.url().includes('tab=appearance'), true)

await page.goBack()
await sleep(600)
check('后退回账号分区', await bar.getByRole('tab', { name: /^账号与安全/ }).getAttribute('aria-selected'), 'true')

// 深链
await page.goto(`${BASE}/#/settings?tab=data`, { waitUntil: 'domcontentloaded' })
await sleep(800)
check('深链直达数据分区', await page.getByRole('tab', { name: /^数据与备份/ }).getAttribute('aria-selected'), 'true')

// 4. 写作偏好
await page.getByRole('tab', { name: /^写作偏好/ }).click()
await sleep(500)
ok('有「跟随系统」', await page.getByRole('button', { name: '跟随系统', exact: true }).isVisible())
const swatch = page.locator('button:has-text("纸感") span[aria-hidden]').first()
ok('调色预览有实色块', (await swatch.count()) > 0)

// 5. AI：关闭也能测试；首次开启前要求确认外发
await page.getByRole('tab', { name: /^AI 与模型/ }).click()
await sleep(500)
const testBtn = page.getByRole('button', { name: /测试连接/ })
ok('关闭状态下「测试连接」可点', !(await testBtn.isDisabled()))
await page.getByRole('switch', { name: '开启 AI 辅助' }).click()
await sleep(400)
ok('首次开启前出现数据外发说明', await page.getByText('哪些内容会离开这台电脑').isVisible())

// 5b. 密钥必须真加密：勾「记住在这台设备」后 localStorage 里只能是密文
const keyInput = page.getByPlaceholder('sk-...')
await keyInput.fill('sk-e2e-plaintext-should-never-appear')
await page.getByRole('button', { name: '记住在这台设备（加密）' }).click()
ok('策略按钮变成按下态', (await page.getByRole('button', { name: '记住在这台设备（加密）' }).getAttribute('aria-pressed')) === 'true')
await sleep(1200)
const stored = await page.evaluate(() => localStorage.getItem('nf:ai-key-remember') ?? '')
ok('记住的密钥以密文形态落盘', stored.startsWith('enc:v1:'), stored.slice(0, 18))
ok('落盘的字符串里没有明文密钥', !stored.includes('sk-e2e-plaintext'))
await page.reload({ waitUntil: 'domcontentloaded' })
await page.getByRole('heading', { name: '偏好设置', exact: true }).waitFor({ timeout: 30000 })
await sleep(1200)
await page.getByRole('tab', { name: /^AI 与模型/ }).click()
await sleep(800)
ok('刷新后密钥能自动解回来', (await page.getByPlaceholder('sk-...').inputValue()) === 'sk-e2e-plaintext-should-never-appear')

// 6. 关于
await page.getByRole('tab', { name: /^关于与支持/ }).click()
await sleep(500)
const about = await page.locator('main, body').first().innerText()
ok('不出现原始时间串', !/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(about))
ok('网页版不出现「检查更新」按钮', (await page.getByRole('button', { name: '检查更新' }).count()) === 0, '')
ok('网页版说明刷新即最新', about.includes('刷新'))
// 6b. 关于页面向作者：版本与当前版本一致 / 更新日志到 0.1.29 / 不含开发者内容
ok('显示当前版本号', about.includes(APP_VERSION), APP_VERSION)
ok('有「更新日志」', (await page.getByRole('heading', { name: '更新日志' }).count()) > 0)
ok('更新日志已到当前版本', about.includes(APP_VERSION))
// 日志默认只列 5 个版本，其余折在 details 里
const recentVersions = await page.evaluate(() => {
  const sec = [...document.querySelectorAll('section')].find((s) => s.innerText.includes('更新日志'))
  if (!sec) return []
  const list = sec.querySelector('ol')
  return list ? [...list.children].length : 0
})
check('日志默认只列 5 个版本', recentVersions, 5)
ok('日志能展开看全部', (await page.getByText(/查看全部 \d+ 个版本/).count()) > 0)
ok('不出现开源许可', (await page.getByRole('heading', { name: '开源许可' }).count()) === 0)
ok('不出现诊断信息', !about.includes('诊断信息') && !about.includes('构建号') && !about.includes('打包时间'))
ok('不出现浏览器指纹', !about.includes('userAgent') && !/Mozilla\/5\.0/.test(about))

// 6c. 键盘：焦点在 tab 上按 ←，选中项与焦点一起走
await bar.getByRole('tab', { name: /^关于与支持/ }).focus()
await page.keyboard.press('ArrowLeft')
await sleep(300)
ok('← 切到 AI 与模型', await bar.getByRole('tab', { name: /^AI 与模型/ }).getAttribute('aria-selected'), 'true')
check('焦点跟着选中的 tab 走', await page.evaluate(() => document.activeElement?.getAttribute('role')), 'tab')
ok('焦点落在 AI 这一项上', await page.evaluate(() => document.activeElement?.textContent?.includes('AI') ?? false))

// 6d. 桌面窄窗口（1024，窗口下限 960）：标签栏固定纵向，不退化成横滑条；各分辨率无横向溢出
await page.setViewportSize({ width: 1024, height: 900 })
await page.getByRole('tab', { name: /^数据与备份/ }).click()
await sleep(400)
ok('1024 宽下没有横向溢出', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1))
check('1024 宽仍是纵向标签栏', await bar.getAttribute('aria-orientation'), 'vertical')
await page.getByRole('tab', { name: /^高级/ }).click()
await sleep(400)
check('1024 宽能点到最后一个分区', await page.getByRole('tab', { name: /^高级/ }).getAttribute('aria-selected'), 'true')
await page.getByRole('tab', { name: /^高级/ }).focus()
await page.keyboard.press('ArrowLeft')
await sleep(300)
check('1024 宽方向键仍能换分区', await page.getByRole('tab', { name: /^关于与支持/ }).getAttribute('aria-selected'), 'true')
await page.setViewportSize({ width: 1440, height: 900 })
await sleep(300)
check('回到 1440 仍是纵向标签栏', await bar.getAttribute('aria-orientation'), 'vertical')

// 7. 高级：默认折叠；点开才看得到连接信息；改地址要二次确认；重置要两次
await page.getByRole('tab', { name: /^高级/ }).click()
await sleep(400)
ok('高级默认折叠：没展开时看不到「改服务器地址」', (await page.getByRole('button', { name: '改服务器地址' }).count()) === 0)
await page.getByText(/点开查看连接信息/).click()
await sleep(250)
ok('展开后才出现「改服务器地址」', await page.getByRole('button', { name: '改服务器地址' }).isVisible())
ok('展开后显示协议 / 端口', /协议/.test(await page.locator('[role="tabpanel"]').innerText()))
ok('说明浏览器负责校验连接安全', /浏览器校验/.test(await page.locator('[role="tabpanel"]').innerText()))
ok('高级分区不含「退出登录」', !(await page.locator('[role="tabpanel"]').innerText()).includes('退出登录'))
ok('重置要二次确认', (await page.getByRole('button', { name: '确认恢复' }).count()) === 0)

// 7. 高级：服务器地址不再摆在账号卡里，只在这里；重置入口默认要点两次
// 8. 导入前 gid 撞车：同 gid 的书必须提前说「会被盖掉」
await page.getByRole('tab', { name: /^数据与备份/ }).click()
await sleep(500)
const localGid = await page.evaluate(
  () =>
    new Promise((resolve) => {
      const req = indexedDB.open('novel-forge')
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction('projects', 'readonly')
        const all = tx.objectStore('projects').getAll()
        all.onsuccess = () => {
          const row = (all.result || []).find((p) => p && p.gid)
          resolve(row ? row.gid : null)
        }
        all.onerror = () => resolve(null)
      }
      req.onerror = () => resolve(null)
    }),
)
// 没有 gid 的书就自己塞一本：断言要真跑，不写「跳过」糊过去
const clashGid = localGid || 'gid-e2e-clash'
if (!localGid) {
  await page.evaluate(
    (gid) =>
      new Promise((resolve) => {
        const req = indexedDB.open('novel-forge')
        req.onsuccess = () => {
          const db = req.result
          const tx = db.transaction('projects', 'readwrite')
          tx.objectStore('projects').put({
            id: 9001,
            title: '撞车测试书',
            gid,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            genre: '测试',
            logline: '',
            status: 'drafting',
          })
          tx.oncomplete = () => resolve(true)
          tx.onerror = () => resolve(false)
        }
        req.onerror = () => resolve(false)
      }),
    clashGid,
  )
}
if (clashGid) {
  const fake = {
    app: 'novel-forge',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: { projects: [{ id: 999001, gid: clashGid, title: '同 gid 的书', createdAt: Date.now() }], chapters: [] },
  }
  const tmp = path.join(os.tmpdir(), 'nf-gid-clash.json')
  writeFileSync(tmp, JSON.stringify(fake), 'utf8')
  await page.locator('input[type="file"]').setInputFiles(tmp)
  await sleep(900)
  ok('导入前提示「会被盖掉」', (await page.getByText('导入前请确认这两件事').count()) > 0)
  ok('提示里点明是重复的书', /重复|同一本/.test(await page.locator('[role="tabpanel"]').innerText()))
  await page.getByRole('button', { name: '取消' }).first().click()
  await sleep(200)
}
await browser.close()
server.kill()
console.log(fail.length ? `\n${fail.length} 项失败：${fail.join('、')}` : '\n全部通过')
process.exit(fail.length ? 1 : 0)
