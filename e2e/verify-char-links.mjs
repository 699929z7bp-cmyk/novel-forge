/**
 * 人物档案 × 关系反查 冒烟（0.1.84）。
 *
 * 要证的是「档案和关系不是两张皮」：
 *   1. 编辑态档案弹窗直接列出这个人身上的线（方向 / 类型 / 章节 / 一句话），不用去页面下方翻；
 *   2. 一条线都没有的人，弹窗给空态，并给一个直达关系区的按钮；
 *   3. 点「去关系区改」：弹窗关掉、滚到关系区（而不是留在原地）；
 *   4. 卡片头部「关系 N」可点，没线的人写「无关系」；
 *   5. 档位联动提示：主角档写了弧光却没写首次出场章，弹窗里提醒一句，填上就消失。
 *
 * 断言尽量读库和读文，不看「像不像」。
 * 跑法：先 npm run build，再 node e2e/verify-char-links.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_CL_ST ?? 4532)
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
const hasNot = (n, s, needle) => check(n, String(s).includes(needle), false)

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
        const tx = db.transaction(['projects', 'characters', 'relations'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1,
          gid: crypto.randomUUID(),
          title: '关系反查冒烟',
          genreGroup: '玄幻',
          subGenres: ['东方玄幻'],
          tags: [],
          pitch: '',
          channel: '男频免费',
          targetWords: 500000,
          chapterWords: 2000,
          dailyWords: 4000,
          createdAt: now,
          updatedAt: now,
        })
        const ch = tx.objectStore('characters')
        const common = {
          projectId: 1,
          aliases: [],
          personality: '',
          appearance: '',
          background: '',
          faction: '',
          catchphrase: '',
          keepsake: '',
          firstChapter: null,
          createdAt: now,
          updatedAt: now,
        }
        // 沈砚：主角档，弧光写了、首次出场章空着 —— 正好触发档位提示
        ch.put({
          ...common,
          id: 1,
          name: '沈砚',
          role: '主角',
          tier: '主角',
          want: '替师门翻案',
          obstacle: '当年证人都死了',
          relationCurve: '从利用到并肩',
          arc: '冷面复仇者 → 愿意为人挡刀',
        })
        // 周岚：配角档，和沈砚有一条对立
        ch.put({
          ...common,
          id: 2,
          name: '周岚',
          role: '主要对手',
          tier: '配角',
          want: '守住掌门的位子',
          obstacle: '宗门长老不服她',
        })
        // 老周：小配角档，一条线都没有（孤岛）
        ch.put({
          ...common,
          id: 3,
          name: '老周',
          role: '助力者',
          tier: '小配角',
          personality: '话少，递东西从不解释',
        })
        const rel = tx.objectStore('relations')
        rel.put({
          id: 1,
          projectId: 1,
          fromId: 1,
          toId: 2,
          type: '对立',
          note: '一开始是她的追杀目标',
          sinceChapter: 3,
          createdAt: now,
          updatedAt: now,
        })
        // 周岚 → 沈砚：同一对人第二条线，方向相反（谱系图上会弯出去）
        rel.put({
          id: 2,
          projectId: 1,
          fromId: 2,
          toId: 1,
          type: '盟友',
          note: '',
          sinceChapter: null,
          createdAt: now,
          updatedAt: now,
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
  await sleep(1600)

  const db0 = await readDb(page)
  check('种下 3 个人、2 条关系', [db0.chars.length, db0.rels.length], [3, 2])

  /* ① 卡片头部：有线的写条数，没线的写「无关系」 */
  await page.locator('#nf-char-1').first().waitFor({ timeout: 25000 })
  check(
    '沈砚卡片上写「关系 2」',
    (await page.locator('#nf-char-1 [data-testid="nf-char-links"]').first().innerText()).trim(),
    '关系 2',
  )
  has('老周卡片上写「无关系」', await page.locator('#nf-char-3').first().innerText(), '无关系')
  check(
    '无关系的人没有可点的条数按钮',
    await page.locator('#nf-char-3 [data-testid="nf-char-links"]').count(),
    0,
  )

  /* ② 点卡片上的「关系 2」：滚到关系区，弹窗不开 */
  await page.locator('#nf-char-1 [data-testid="nf-char-links"]').first().click()
  await sleep(1000)
  check('点条数不会开档案弹窗', await page.locator('[role="dialog"]').count(), 0)
  const relBox = await page.locator('#nf-sec-relations').boundingBox()
  check('关系区滚进了视口', Boolean(relBox && relBox.y >= 0 && relBox.y < 700), true)

  /* ③ 编辑态档案弹窗：列出这个人身上的线 */
  await page.locator('#nf-char-1 [data-testid="nf-char-tier"]').first().click()
  const dlg = page.locator('[role="dialog"][aria-label="编辑人物档案"]')
  await dlg.waitFor({ timeout: 15000 })
  check('打开的是编辑档案弹窗', await dlg.count(), 1)
  const summary = (await dlg.locator('[data-testid="nf-link-summary"]').innerText()).trim()
  check('摘要行给出条数与类型分布', summary, '共 2 条 · 对立 1 · 盟友 1')
  check('两条关系各占一行', await dlg.locator('[data-testid="nf-link-row"]').count(), 2)
  const rows = await dlg.locator('[data-testid="nf-link-row"]').evaluateAll((els) => els.map((e) => e.innerText))
  has('他指向别人的一条写「他 → 周岚」', rows[0], '他 → 周岚')
  has('别人指向他的一条写「周岚 → 他」', rows[1], '周岚 → 他')
  has('第一条带关系类型', rows[0], '对立')
  has('第一条带起始章', rows[0], '第 3 章起')
  has('第一条带那句说明', rows[0], '一开始是她的追杀目标')
  check('编辑态不再说「去下面关系区改」', await dlg.locator('text=关系在下面「关系区」里改').count(), 0)
  check('有线的人，入口在标题行写「去关系区改」', await dlg.getByRole('button', { name: '去关系区改' }).count(), 1)

  /* ④ 档位联动提示：主角档弧光写了、首次出场章空着 */
  const nudge = dlg.locator('[data-testid="nf-tier-nudge"]')
  check('主角档弧光齐了，弹出联动提示', await nudge.count(), 1)
  has('提示指向「计划首次出场章」', await nudge.innerText(), '计划首次出场章')
  await dlg.locator('[data-field="firstChapter"] input').fill('3')
  await sleep(400)
  check('填上出场章后提示消失', await dlg.locator('[data-testid="nf-tier-nudge"]').count(), 0)
  await dlg.getByRole('button', { name: '关闭' }).first().click()
  await sleep(500)

  /* ⑤ 孤岛人物：空态 + 直达关系区 */
  await page.locator('#nf-char-3 [data-testid="nf-char-tier"]').first().click()
  const dlg2 = page.locator('[role="dialog"][aria-label="编辑人物档案"]')
  await dlg2.waitFor({ timeout: 15000 })
  has('没线的人给空态说明', await dlg2.innerText(), '一条线都没有')
  const goBtn = dlg2.getByRole('button', { name: '去挂一条' })
  check('标题行给直达关系区的按钮（不会被底部固定条压住）', await goBtn.count(), 1)
  await goBtn.click()
  await sleep(1100)
  check('点完弹窗关掉', await page.locator('[role="dialog"]').count(), 0)
  const relBox2 = await page.locator('#nf-sec-relations').boundingBox()
  check('点完真的滚到关系区', Boolean(relBox2 && relBox2.y >= 0 && relBox2.y < 700), true)

  /* ⑥ 焦点真的落到这个人身上：关系区标题旁写「只看 老周 的关系」 */
  has('关系区按这个人筛住了', await page.locator('#nf-sec-relations').innerText(), '只看 老周 的关系')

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
