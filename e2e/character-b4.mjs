/**
 * 人物页 · B4 回归（C-P0-4：关系删了要能回来）
 *
 * 覆盖：
 *   1  关系行的删除按钮读屏名带边名（不是一页十几个「删除」）
 *   2  第一下点：先摆出「7 天内可恢复」「Ctrl+Z」，第二下才真删（后果说明是贴边浮层，不挤格子）
 *   3  删完：关系表里没有它了，回收站躺着整行
 *   4  回收站那行的 label / 类型 / 章号 / 说明一字不差
 *   5  toast 说「已把「张三 → 李四 · 敌对」移入回收站」，并且带「撤销」
 *   6  点「撤销」：同一个 id 回原位，gid / type / sinceChapter / note 全沿用
 *   7  toast 说「已恢复这条关系」，回收站清空
 *   8  再删一次，按 Ctrl+Z 也能撤回（同一个 id）
 *   9  光标在「关系说明」输入框里时 Ctrl+Z 不抢（那是文字编辑的撤销）
 *  10  设定页回收站里看得见这条边，且「关系」只出现一次（不拼成「关系 · 关系」）
 *  11  设定页点「恢复」：关系自己回来
 *  12  失效边清理也走回收站：清掉后能撤销，不是直接抹掉
 *
 * 跑法：先 npm run build，再 node e2e/character-b4.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4241)
const BASE = `http://127.0.0.1:${PORT}`

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

const { chromium } = await import('playwright')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const server = spawn(
  process.execPath,
  [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  { cwd: root, stdio: 'ignore' },
)
for (let i = 0; i < 80; i++) {
  try {
    if ((await fetch(BASE)).ok) break
  } catch {
    await sleep(250)
  }
}
process.on('exit', () => !server.killed && server.kill())

const fail = []
const ok = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `: ${extra}` : ''}`)
  if (!cond) fail.push(name)
}

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } })
await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))

const bodyText = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ')

/** 直读 IndexedDB：关系表 / 回收站的真实状态，不靠界面猜 */
const readStore = (store) =>
  page.evaluate(
    (store) =>
      new Promise((res) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => {
          const db = r.result
          const req = db.transaction(store, 'readonly').objectStore(store).getAll()
          req.onsuccess = () => res(req.result)
        }
      }),
    store,
  )
const relations = () => readStore('relations')
const trash = () => readStore('settingTrash')

await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.evaluate(async () => {
  localStorage.setItem('nf:theme', 'light')
  localStorage.setItem('nf:sync-token', 's-fake-token')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  await new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const db = r.result
      const now = Date.now()
      const tx = db.transaction(['projects', 'characters', 'relations'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: 'B4 关系回收站', genreGroup: '仙侠', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      const person = (id, name, role) => ({
        id, gid: crypto.randomUUID(), projectId: 1, name, aliases: [], role,
        appearance: '', personality: '', want: '活下去', obstacle: '旧账', background: '', relationCurve: '对立',
        catchphrase: '', keepsake: '', faction: '', factionId: undefined, arc: '', firstChapter: null,
        createdAt: now, updatedAt: now,
      })
      tx.objectStore('characters').put(person(1, '张三', '主角'))
      tx.objectStore('characters').put(person(2, '李四', '主要对手'))
      // 这条边带着作者想过的东西：类型、第 7 章、一句说明
      tx.objectStore('relations').put({
        id: 30, gid: 'g-rel-30', projectId: 1, fromId: 1, toId: 2, type: '敌对',
        sinceChapter: 7, note: '雪夜那一刀之后，两人再没说过话。', createdAt: now, updatedAt: now,
      })
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.getByText('弧线速览').first().waitFor({ timeout: 20000 })

const EDGE = '张三 → 李四 · 敌对'
const delBtn = () => page.getByRole('button', { name: `删除「${EDGE}」` })
const confirmBtn = () => page.getByRole('button', { name: `确认删除「${EDGE}」` })
const undoBtn = () => page.getByRole('button', { name: '撤销' })
const NOTE = '雪夜那一刀之后，两人再没说过话。'

/* 1. 删除按钮要有名字：一页十几行都是「删除」，读屏念出来一样 */
await delBtn().first().waitFor({ timeout: 20000 })
ok('关系行的删除按钮读屏名带边名', (await delBtn().count()) === 1, `count=${await delBtn().count()}`)

/* 2. 第一下只 arm：摆出能撤回的说法，还没删 */
const selBefore = await page.locator('select').first().boundingBox()
const noteBefore = await page.getByPlaceholder('这条关系的一句话说明（可空）').first().boundingBox()
const rowBefore = noteBefore?.height ?? 0
// 截图/点击会让页面滚动，比的是「下拉与备注框的相对距离」，不是视口坐标
const gapBefore = (selBefore?.y ?? 0) - (noteBefore?.y ?? 0)
await delBtn().click()
await sleep(300)
const armedText = (await bodyText()).slice(0, 4000)
ok('第一次点就摆出「7 天内可恢复」', /7 天内可恢复/.test(armedText))
// 后果说明不能把这一行挤变形：起点下拉不许挪位，确认按钮不许被压成竖条
const selAfter = await page.locator('select').first().boundingBox()
const noteAfter = await page.getByPlaceholder('这条关系的一句话说明（可空）').first().boundingBox()
const rowAfter = noteAfter?.height ?? 0
const gapAfter = (selAfter?.y ?? 0) - (noteAfter?.y ?? 0)
const cbtn = await confirmBtn().boundingBox()
ok('摆后果时这一行不变形（下拉与备注框的相对位置没动）', Math.abs(gapAfter - gapBefore) <= 1, `gap ${gapBefore.toFixed(1)} → ${gapAfter.toFixed(1)}`)
ok('备注输入框高度不变（没被压成两行）', Math.abs(rowAfter - rowBefore) <= 1, `h ${rowBefore.toFixed(1)} → ${rowAfter.toFixed(1)}`)
ok('确认按钮是一行字（宽 ≥64、高 ≤40）', (cbtn?.width ?? 0) >= 64 && (cbtn?.height ?? 0) <= 40, `${cbtn?.width}×${cbtn?.height}`)
ok('并说明 Ctrl+Z 也能撤回', /Ctrl\+Z/.test(armedText))
ok('此时还没删（关系还在）', (await relations()).length === 1)

/* 3. 第二下真删 */
await confirmBtn().click()
await sleep(900)
const afterDel = await relations()
ok('删完关系表里没有它了', afterDel.length === 0, JSON.stringify(afterDel))
const t1 = await trash()
ok('回收站里躺着一条', t1.length === 1, JSON.stringify(t1.map((x) => x.label)))

/* 4. 回收站里那一行要认得出来，且三个字段原样 */
const entry = t1[0] ?? {}
ok('回收站记的是 relations 表', entry.table === 'relations', String(entry.table))
ok('label 是「张三 → 李四 · 敌对」', entry.label === EDGE, String(entry.label))
ok('保留原主键（恢复时回原位）', entry.rowId === 30, String(entry.rowId))
ok(
  '类型 / 章号 / 说明一字不差',
  entry.snapshot?.type === '敌对' && entry.snapshot?.sinceChapter === 7 && entry.snapshot?.note === NOTE,
  JSON.stringify({ t: entry.snapshot?.type, c: entry.snapshot?.sinceChapter, n: entry.snapshot?.note }),
)

/* 5. toast 说清楚删了什么，并且给撤销 */
const delToast = await bodyText()
ok('toast 说「已把「张三 → 李四 · 敌对」移入回收站」', delToast.includes(`已把「${EDGE}」移入回收站`), delToast.slice(0, 200))
ok('toast 上有「撤销」', (await undoBtn().count()) >= 1)

/* 6. 点撤销：同一个 id 回来，四样都不变 */
await undoBtn().first().click()
await sleep(900)
const back = await relations()
ok('撤销后关系回到表里', back.length === 1, JSON.stringify(back))
ok('还是原来那个 id（不是新插一条）', back[0]?.id === 30, String(back[0]?.id))
ok(
  'gid / type / sinceChapter / note 全沿用',
  back[0]?.gid === 'g-rel-30' && back[0]?.type === '敌对' && back[0]?.sinceChapter === 7 && back[0]?.note === NOTE,
  JSON.stringify({ g: back[0]?.gid, t: back[0]?.type, c: back[0]?.sinceChapter }),
)
ok('回收站清空（不留副本）', (await trash()).length === 0)

/* 7. toast 回执 */
const undoToast = await bodyText()
ok('toast 说「已恢复这条关系」', /已恢复这条关系/.test(undoToast))

/* 8. 再删一次，用键盘 Ctrl+Z 撤回 */
await delBtn().click()
await sleep(250)
await confirmBtn().click()
await sleep(900)
ok('第二次删：表里又空了', (await relations()).length === 0)
await page.locator('h2, h3').first().click() // 把焦点从按钮上挪开，键盘事件落到 window
await page.keyboard.press('Control+z')
await sleep(900)
const back2 = await relations()
ok('Ctrl+Z 撤回来了，还是 id 30', back2.length === 1 && back2[0]?.id === 30, JSON.stringify(back2.map((r) => r.id)))

/* 9. 输入框里的 Ctrl+Z 不抢：补一条关系，删掉 30，光标放在剩下那条的备注里 */
await page.evaluate(async () => {
  await new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const db = r.result
      const now = Date.now()
      const tx = db.transaction('relations', 'readwrite')
      tx.objectStore('relations').put({
        id: 32, gid: 'g-rel-32', projectId: 1, fromId: 2, toId: 1, type: '盟友',
        sinceChapter: 3, note: '小时候一起挨过饿。', createdAt: now, updatedAt: now,
      })
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await page.getByText('弧线速览').first().waitFor({ timeout: 20000 })
ok('补一条后两条关系都在', (await relations()).length === 2, JSON.stringify((await relations()).map((r) => r.id)))

await delBtn().click()
await sleep(250)
await confirmBtn().click()
await sleep(900)
ok('删掉 30 后只剩 32', (await relations()).length === 1 && (await relations())[0]?.id === 32)
const noteInput = page.getByPlaceholder('这条关系的一句话说明（可空）').first()
await noteInput.click()
ok('剩下那条的备注输入框可见（光标能落进去）', await noteInput.isVisible())
await page.keyboard.press('Control+z')
await sleep(700)
ok(
  '光标在输入框里时 Ctrl+Z 不抢（回收站还是 1 条、关系还是 1 条）',
  (await trash()).length === 1 && (await relations()).length === 1,
  JSON.stringify({ trash: (await trash()).length, rel: (await relations()).length }),
)

/* 10. 设定页回收站里看得见这条边，且「关系」不被拼两次 */
await page.goto(`${BASE}/#/setting`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
// 面板没展开时按钮上不带数字（count 只在展开后才有），所以先按名字点开
await page.getByRole('button', { name: '回收站', exact: true }).first().click()
await sleep(400)
const setText = await bodyText()
ok('设定页回收站里有这条边', setText.includes(EDGE), setText.slice(0, 300))
// label 和「关系 · 剩 7 天」是两个 span，innerText 之间是空白而不是 ·
const trashLine = new RegExp(`${EDGE}\\s+关系 · 剩 7 天`)
ok('整行读作「张三 → 李四 · 敌对　关系 · 剩 7 天」', trashLine.test(setText), setText.slice(setText.indexOf(EDGE), setText.indexOf(EDGE) + 80))
ok('「关系」只出现一次（不拼成 关系 · 关系）', !setText.includes('关系 · 关系'))

/* 11. 设定页点「恢复」：关系自己回来，两条都在 */
await page.getByRole('button', { name: '恢复' }).first().click()
await sleep(900)
const back3 = (await relations()).map((r) => r.id).sort()
ok('设定页恢复后两条关系都在（30 回到原位）', back3.length === 2 && back3[0] === 30 && back3[1] === 32, JSON.stringify(back3))
ok('设定页恢复后回收站清空', (await trash()).length === 0)

/* 12. 失效边清理也走回收站：清掉能撤销 */
await page.evaluate(async () => {
  await new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const db = r.result
      const now = Date.now()
      const tx = db.transaction('relations', 'readwrite')
      tx.objectStore('relations').put({
        id: 31, gid: 'g-rel-31', projectId: 1, fromId: 1, toId: 99, type: '对手',
        sinceChapter: 2, note: '', createdAt: now, updatedAt: now,
      })
      tx.oncomplete = res
    }
  })
})
await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.getByText('弧线速览').first().waitFor({ timeout: 20000 })
const purgeBtn = page.getByRole('button', { name: '清理失效关系' })
// 入口是在关系区载完之后才出现的：先等它挂上来再数，直接数会读到 0（新机器上偶发）
await purgeBtn.first().waitFor({ timeout: 15000 })
ok('失效边出现「清理失效关系」入口', (await purgeBtn.count()) === 1)
await purgeBtn.click()
await sleep(250)
await page.getByRole('button', { name: '确认删除' }).first().click()
await sleep(900)
const afterPurge = (await relations()).map((r) => r.id).sort()
ok('清理后只剩两条活边（30 / 32）', afterPurge.length === 2 && afterPurge[0] === 30 && afterPurge[1] === 32, JSON.stringify(afterPurge))
const t2 = await trash()
ok('被清掉的失效边进了回收站（不是直接抹掉）', t2.length === 1 && t2[0]?.rowId === 31, JSON.stringify(t2.map((x) => [x.rowId, x.label])))
ok('toast 给了撤销入口', (await undoBtn().count()) >= 1)
await undoBtn().first().click()
await sleep(900)
ok('撤销后失效边也回来了（三条）', (await relations()).length === 3, JSON.stringify((await relations()).map((r) => r.id)))

ok('没有页面报错', errors.length === 0, errors.slice(0, 2).join(' | '))

await browser.close()
server.kill()
console.log(fail.length ? `\nFAILED ${fail.length}: ${fail.join(' / ')}` : '\nALL PASS')
process.exit(fail.length ? 1 : 0)
