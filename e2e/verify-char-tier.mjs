/**
 * 人物档案弹窗 × 戏份档位 冒烟（0.1.83）。
 *
 * 要证的就是「档位决定作者要填多少」这件事真的落到界面上：
 *   1. 点「+ 加一个人物」不再直接塞一张空卡，而是开档案弹窗；
 *   2. 切档位，弹窗里字段跟着变（小配角 0 个多行格，配角 4 个，主角 5 个）；
 *   3. 每一档的必填项数写在档位卡上（3 / 4 / 6）；
 *   4. 缺必填也能存（资深作者是先占位后补写），但库里 / 卡片 / 体检条都会记着缺几项；
 *   5. 新建时顺手挂的关系真进了 relations 表；
 *   6. 同一弹窗也能编辑已有档案。
 *
 * 断言直接读 IndexedDB，不看界面文字是否「像」。
 *
 * 跑法：先 npm run build，再 node e2e/verify-char-tier.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_CT_ST ?? 4531)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(
  process.execPath,
  [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  { cwd: root, stdio: 'ignore' },
)
process.on('exit', () => {
  if (!server.killed) server.kill()
})
let up = false
for (let i = 0; i < 80; i++) {
  try {
    if ((await fetch(BASE)).ok) {
      up = true
      break
    }
  } catch {
    await sleep(250)
  }
}
if (!up) {
  console.error('preview 没起来')
  process.exit(1)
}

const { chromium } = await import('playwright')
const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const R = []
const check = (n, a, e) => {
  const ok = JSON.stringify(a) === JSON.stringify(e)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}: ${JSON.stringify(a)}${ok ? '' : ` (应为 ${JSON.stringify(e)})`}`)
  R.push(ok)
}
const has = (n, s, needle) => check(n, String(s).includes(needle), true)

/** 读库里的两张表：人物 / 关系 */
const readDb = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => {
          const db = r.result
          const tx = db.transaction(['characters', 'relations'], 'readonly')
          const c = tx.objectStore('characters').getAll()
          const rel = tx.objectStore('relations').getAll()
          let chars = []
          let rels = []
          c.onsuccess = () => {
            chars = c.result ?? []
          }
          rel.onsuccess = () => {
            rels = rel.result ?? []
          }
          tx.oncomplete = () => resolve({ chars, rels })
          tx.onerror = () => resolve({ chars: [], rels: [] })
        }
        r.onerror = () => resolve({ chars: [], rels: [] })
      }),
  )

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))

  await page.goto(BASE)
  await page.evaluate(async () => {
    localStorage.setItem('nf:sync-token', 'e2e')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    await new Promise((resolve) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const now = Date.now()
        const tx = db.transaction(['projects'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1, gid: crypto.randomUUID(), title: '档位冒烟', genreGroup: '玄幻',
          subGenres: ['东方玄幻'], tags: [], pitch: '', channel: '男频免费',
          targetWords: 500000, chapterWords: 2000, dailyWords: 4000, createdAt: now, updatedAt: now,
        })
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      }
    })
  })
  await sleep(400)
  await page.reload()
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/characters`)
  await sleep(1500)

  /* ① 空页：加人按钮还在，点它应该开弹窗而不是塞空卡 */
  const addBtn = page.getByRole('button', { name: '+ 加一个人物' }).first()
  await addBtn.waitFor({ timeout: 25000 })
  check('还没有人物时库里是 0 行', (await readDb(page)).chars.length, 0)
  await addBtn.click()
  const dlg = page.locator('[role="dialog"][aria-label="新建人物档案"]')
  await dlg.waitFor({ timeout: 15000 })
  check('点「加一个人物」开的是档案弹窗，不是直接加空卡', await dlg.count(), 1)
  check('弹窗开着的时候库里仍然 0 行（没先塞空卡）', (await readDb(page)).chars.length, 0)

  /* ② 默认档位 */
  const tierBtns = dlg.locator('[data-testid="nf-tier-pick"] button')
  check('档位三选', await tierBtns.count(), 3)
  const pressed = await tierBtns.evaluateAll((els) => els.map((e) => e.getAttribute('aria-pressed')))
  check('默认选「配角」（比默认小配角安全）', pressed, ['false', 'true', 'false'])
  check('配角档 4 个多行格', await dlg.locator('textarea').count(), 4)
  has('配角档必填 4 项', await tierBtns.nth(1).innerText(), '必填 4 项')
  has('配角档写明大致字数', await tierBtns.nth(1).innerText(), '200–400')

  /* ③ 切到小配角：多行格清零 —— 这一档就不该写长文 */
  await tierBtns.nth(2).click()
  await sleep(400)
  check('小配角档 0 个多行格', await dlg.locator('textarea').count(), 0)
  has('小配角档必填 3 项', await tierBtns.nth(2).innerText(), '必填 3 项')
  has('小配角档提示只要 30–80 字', await tierBtns.nth(2).innerText(), '30–80')
  has('底部进度条按这一档算', await dlg.locator('[data-testid="nf-tier-miss"]').innerText(), '姓名')

  /* ④ 切到主角：弧光出现，多行格 5 个 */
  await tierBtns.nth(0).click()
  await sleep(400)
  check('主角档 5 个多行格（三件套 + 背景小传 + 弧光）', await dlg.locator('textarea').count(), 5)
  check('主角档出现「人物弧光」字段', await dlg.locator('[data-field="arc"]').count(), 1)
  has('主角档必填 6 项', await tierBtns.nth(0).innerText(), '必填 6 项')
  has('主角档写明字数上限', await tierBtns.nth(0).innerText(), '800–1,200')

  /* ⑤ 回到小配角，只填名字就存 —— 缺必填不硬拦 */
  await tierBtns.nth(2).click()
  await sleep(300)
  await dlg.locator('[data-field="name"] input').fill('王五')
  const createBtn = dlg.getByRole('button', { name: /创建「王五」/ })
  check('创建按钮上直接写名字（不用再猜点哪个）', await createBtn.count(), 1)
  await createBtn.click()
  await sleep(1600)
  check('弹窗关掉了', await page.locator('[role="dialog"][aria-label="新建人物档案"]').count(), 0)
  const db1 = await readDb(page)
  check('库里多了 1 个人', db1.chars.length, 1)
  check('档位落库是小配角', db1.chars[0]?.tier, '小配角')
  check('缺的必填（性格）确实留空，但行存下来了', db1.chars[0]?.personality, '')
  check('功能位有默认值，不至于空着', db1.chars[0]?.role, '助力者')

  /* ⑥ 卡片上带档位徽章 + 影响体检条 */
  await page.getByRole('button', { name: /展开「王五」/ }).first().waitFor({ timeout: 15000 })
  await page.getByRole('button', { name: /展开「王五」/ }).first().click()
  await sleep(600)
  const cardText = await page.locator('#nf-char-1').innerText()
  has('卡片头部带档位徽章', cardText, '小配角')
  has('档位徽章上记着还差几项', await page.locator('[data-testid="nf-char-tier"]').first().innerText(), '小配角档 · 缺 1 项')
  // 0.5.0（人物谱系批次 A · D2）：体检条不再重复「档位 主角 x/x 配角 x/x 小配角 x/x」这套聚合 ——
  // 它和卡上「配角档 · 缺 N 项」是同一件事，而且分母里混着按设计不需要弧线的小配角。
  // 档位完成度现在只由卡片徽章逐个说，体检条这条聚合下线。
  const barText = (await page.locator('[data-testid="nf-quota"]').evaluate((el) => el.parentElement.innerText)).replace(/\s+/g, ' ')
  has('体检条还在（人物这一格）', barText, '人物')
  // 全书只有小配角时三件套分母为 0：不出现这一格，免得催一个按设计不用写弧线的人
  check('只有小配角时「三件套齐全」不出现', await page.getByRole('button', { name: /^三件套齐全/ }).count(), 0)
  check('体检条的档位聚合已下线（nf-tiers 归零）', await page.locator('[data-testid="nf-tiers"]').count(), 0)

  /* ⑦ 用同一个弹窗编辑：补上性格 → 变成齐了 */
  await page.locator('[data-testid="nf-char-tier"]').first().click()
  const dlg2 = page.locator('[role="dialog"][aria-label="编辑人物档案"]')
  await dlg2.waitFor({ timeout: 15000 })
  check('编辑也走同一个弹窗', await dlg2.count(), 1)
  check('姓名已预填', await dlg2.locator('[data-field="name"] input').inputValue(), '王五')
  await dlg2.locator('[data-field="personality"] input').fill('外冷内热，话少')
  await dlg2.getByRole('button', { name: '保存档案' }).click()
  await sleep(1500)
  const db2 = await readDb(page)
  check('性格进了库', db2.chars[0]?.personality, '外冷内热，话少')
  // 档位聚合已下线（见 ⑥）：补齐后由徽章自己说不缺 —— 这一条断言挪到徽章上
  check('补齐后卡片徽章不再报缺（档位聚合已下线，看卡不看条）', await page.locator('[data-testid="nf-tiers"]').count(), 0)
  check('徽章标题里写了这一档必填几项', await page.locator('[data-testid="nf-char-tier"]').first().getAttribute('title'), '戏份档位「小配角档」：这一档必填 3 项，已齐。点一下打开档案弹窗')
  const badgeAfter = await page.locator('[data-testid="nf-char-tier"]').first().innerText()
  check('补齐后徽章不再报缺', /缺/.test(badgeAfter), false)

  /* ⑧ 第二个角色走主角档 + 顺手挂一条关系 */
  await addBtn.click()
  const dlg3 = page.locator('[role="dialog"][aria-label="新建人物档案"]')
  await dlg3.waitFor({ timeout: 15000 })
  await dlg3.locator('[data-testid="nf-tier-pick"] button').nth(0).click()
  await sleep(300)
  await dlg3.locator('[data-field="name"] input').fill('沈砚')
  await dlg3.locator('[data-field="role"] select').selectOption('主角')
  await dlg3.locator('[data-field="want"] textarea').fill('替师门翻案')
  await dlg3.locator('[data-field="obstacle"] textarea').fill('当年证人都死了')
  await dlg3.locator('[data-field="relationCurve"] textarea').fill('从利用到并肩')
  await dlg3.locator('[data-field="arc"] textarea').fill('冷面复仇者 → 愿意为人挡刀')
  const linkTo = dlg3.locator('[aria-label="第 1 条关系的对象"]')
  await linkTo.selectOption('1')
  await dlg3.locator('[aria-label="第 1 条关系的类型"]').selectOption('对立')
  await dlg3.locator('[aria-label="第 1 条关系的一句话"]').fill('一开始是她的追杀目标')
  await dlg3.getByRole('button', { name: /创建「沈砚」/ }).click()
  await sleep(1800)
  const db3 = await readDb(page)
  check('库里 2 个人', db3.chars.length, 2)
  check('沈砚是主角档', db3.chars.find((c) => c.name === '沈砚')?.tier, '主角')
  check('顺手挂的关系进了 relations 表', db3.rels.length, 1)
  check('关系指向对的人', db3.rels[0]?.type, '对立')
  check('关系的另一端是王五', db3.rels[0]?.toId, 1)
  check('关系起点是沈砚', db3.rels[0]?.fromId, db3.chars.find((c) => c.name === '沈砚')?.id)

  /* ⑨ 刷新后都还在 */
  await page.reload()
  await sleep(1500)
  const db4 = await readDb(page)
  check('刷新后人物仍是 2 个', db4.chars.length, 2)
  check('刷新后档位没丢', db4.chars.map((c) => c.tier).sort(), ['主角', '小配角'])
  check('刷新后关系仍在', db4.rels.length, 1)
  check('全程无页面异常', errors, [])
  await ctx.close()
} catch (e) {
  console.error('FATAL', e)
  R.push(false)
} finally {
  await browser.close()
}
const p = R.filter(Boolean).length
console.log(`\n===== ${p}/${R.length} PASS =====`)
server.kill()
await sleep(300)
process.exit(p === R.length ? 0 : 1)
