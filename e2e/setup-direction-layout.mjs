/**
 * 选题 / 方向两页的版面与文案门禁（批次 A 起）。
 *
 * 批次 A 覆盖：
 * 1. 选题页空态不摆三个「—」和 0/7 圆环；
 * 2. 删掉的三段软件说明（三步引导、页头长说明、术语表）在任何宽度都不出现；
 * 3. 页头描述一句话（≤ 26 字）；
 * 4. 错字「直」不再出现（直是 / 直好 / 直先去）；
 * 5. 1440 下页面高度不再超过 2350px；960 / 1280 / 1440 无横向溢出。
 *
 * 跑法：先 npx vite build，再在 e2e 目录 node setup-direction-layout.mjs
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_SDL ?? 4348)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
})
process.on('exit', () => {
  if (!server.killed) server.kill()
})
let up = false
for (let i = 0; i < 60; i++) {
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
let chromium
try {
  ;({ chromium } = await import('playwright'))
} catch {
  console.error('缺 playwright')
  process.exit(1)
}
const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const R = []
const check = (n, a, e) => {
  const ok = JSON.stringify(a) === JSON.stringify(e)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}: ${JSON.stringify(a)}${ok ? '' : ` (应为 ${JSON.stringify(e)})`}`)
  R.push(ok)
}
const ok = (n, cond, got) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${n}: ${JSON.stringify(got)}`)
  R.push(!!cond)
}

/** 选题页「常用」那排候选：给了几个、有没有「换一批」 */
const tagSuggestionChips = (p) =>
  p.evaluate(() => {
    const root = document.getElementById('field-tags')
    if (!root) return null
    const row = [...root.querySelectorAll('div')].find(
      (d) => String(d.className).includes('border-t') && d.textContent.includes('常用'),
    )
    if (!row) return { chips: [], swap: false, row: false }
    const texts = [...row.querySelectorAll('button')].map((b) => b.textContent.trim())
    return { chips: texts.filter((t) => t !== '换一批'), swap: texts.includes('换一批'), row: true }
  })

/**
 * 直接读库里的项目字段。撤销白名单这类「不该被界面碰的东西」没处可看，
 * 只能读库：撤销前写进去的值，撤销后必须原样还在。
 */
const readProjectField = (p, key) =>
  p.evaluate(async (k) => {
    const db = await new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => res(r.result)
    })
    return await new Promise((res) => {
      const g = db.transaction('projects', 'readonly').objectStore('projects').get(1)
      g.onsuccess = () => res(g.result ? (g.result[k] ?? null) : null)
    })
  }, key)

/** 绕过界面直写一个字段：模拟「别的页面刚改过」，用来验撤销会不会把它写回旧值 */
const writeProjectField = (p, key, value) =>
  p.evaluate(
    async ({ k, v }) => {
      const db = await new Promise((res) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => res(r.result)
      })
      await new Promise((res) => {
        const tx = db.transaction('projects', 'readwrite')
        const s = tx.objectStore('projects')
        const g = s.get(1)
        g.onsuccess = () => {
          const row = g.result
          row[k] = v
          s.put(row)
        }
        tx.oncomplete = () => res()
      })
    },
    { k: key, v: value },
  )

/**
 * 建一个项目（mode = 'filled' 表单 + 证据都齐 / 'form' 只填表单 / 'empty' 全空），
 * 返回已进入选题页的 page。
 *
 * 种子必须用 options.ts 里真实存在的值：以前写的是「都市 / 男频免费 / 都市异能」，
 * 三个值在选项表里都已不存在，页面照旧渲染，等于没测到「选了真题材」这条路径。
 */
async function openSetup(mode, role) {
  const filled = mode === 'filled'
  const formOnly = mode === 'form'
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.__errors = errors
  await page.goto(BASE)
  await page.evaluate(async ({ isFilled, isFormOnly, role }) => {
    localStorage.setItem('nf:sync-token', 'e2e')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    /* 本机自切身份：只读 = 一行都不许写（permission.ts 的 nf:active-role） */
    if (role) localStorage.setItem('nf:active-role', role)
    else localStorage.removeItem('nf:active-role')
    await new Promise((resolve) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const now = Date.now()
        const tx = db.transaction(['projects', 'topicBoards', 'benchmarks'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1,
          gid: crypto.randomUUID(),
          title: isFilled ? '选题清场满态' : isFormOnly ? '选题只有表单' : '选题清场空态',
          genreGroup: isFilled || isFormOnly ? '幻想类' : '',
          subGenres: isFilled || isFormOnly ? ['玄幻'] : [],
          tags: isFilled || isFormOnly ? ['群像', '成长', '无敌流'] : [],
          pitch: isFilled || isFormOnly ? '一个被规则怪谈卷进夜班的便利店店员，只能靠卖货换线索' : '',
          channel: isFilled || isFormOnly ? '男频' : '',
          platform: isFilled || isFormOnly ? '番茄' : '',
          targetWords: isFilled || isFormOnly ? 2000000 : 0,
          chapterWords: isFilled || isFormOnly ? 3000 : 0,
          dailyWords: isFilled || isFormOnly ? 6000 : 0,
          /* 第三批 P1-10 的探针：verdict 归别的页面管，撤销换题材时不许被写回。
             选题页本身不显示这个字段，所以它只影响库，不干扰任何版面断言。 */
          verdict: 'go',
          createdAt: now,
          updatedAt: now,
        })
        if (isFilled) {
          /* 证据四条：扫榜 3 条、对标 2 本、卖点靠项目行、避雷 1 条 —— 合成 11/11 */
          tx.objectStore('topicBoards').put({
            projectId: 1,
            scans: ['榜一', '榜二', '榜三'].map((book, i) => ({
              platform: '番茄',
              genre: '玄幻',
              book,
              point: `爽点${i}`,
              hook: '开局三章',
              pace: '快',
            })),
            risks: ['题材已过时'],
            updatedAt: now,
          })
          ;['对标甲', '对标乙'].forEach((title, i) => {
            tx.objectStore('benchmarks').put({
              projectId: 1,
              title,
              author: `作者${i}`,
              words: 300,
              status: '连载',
              favorites: 100000,
              firstOrder: 8000,
              dailyWords: 6000,
              chapterWords: 2000,
              rating: 4.5,
              tags: ['群像'],
              blurb: '一句话简介',
              opening: '',
              firstOrderEstimate: false,
              createdAt: now,
              updatedAt: now,
            })
          })
        }
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      }
      r.onerror = () => resolve(false)
    })
  }, { isFilled: filled, isFormOnly: formOnly, role })
  await sleep(500)
  await page.reload()
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/setup`)
  await page.waitForSelector('#sec-genre', { timeout: 20000 })
  await sleep(300)
  return page
}

/** 建一个方向已经填满且零问题的项目，返回停在方向页的 page（批次 D） */
async function openDirection() {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.__errors = errors
  await page.goto(BASE)
  await page.evaluate(async () => {
    localStorage.setItem('nf:sync-token', 'e2e')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    await new Promise((resolve) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const now = Date.now()
        const tx = db.transaction(['projects', 'direction'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1,
          gid: crypto.randomUUID(),
          title: '方向布局',
          genreGroup: '现实与时代类',
          subGenres: ['现代都市'],
          tags: ['规则怪谈', '无女主'],
          pitch: '一个被规则怪谈卷进夜班的便利店店员，只能靠卖货换线索',
          channel: '男频',
          targetWords: 2000000,
          chapterWords: 2000,
          dailyWords: 6000,
          createdAt: now,
          updatedAt: now,
        })
        tx.objectStore('direction').put({
          projectId: 1,
          pov: '第三人称限知',
          structure: '单线推进',
          tone: '冷幽默',
          style: '口语短句',
          mainPleasure: '规则破解',
          mainHook: '悬念钩',
          likeWhat: '《我在便利店收规则怪谈的租》',
          different: '爽点落在账本和库存上，不靠战斗力',
          oneLine: '一个只能靠卖货换线索的夜班店员，在规则怪谈里做账。',
          discipline: ['不写超过 300 字的设定说明文', '不让主角连续两章被动挨打', '不为了让读者爽而让反派降智'],
          note: '',
          updatedAt: now,
          version: 3,
          history: [],
        })
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      }
      r.onerror = () => resolve(false)
    })
  })
  await sleep(500)
  await page.reload()
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/direction`)
  await page.waitForSelector('#sec-pov', { timeout: 20000 })
  await sleep(500)
  return page
}

/* 「只作参考」从屏蔽表里撤下：满态种子现在真的有 2 本对标，TopicEvidence 会照实写
   「样本 < 10，只作参考」——这是设计要的那句老实话，不是废话复读。 */
const REMOVED = ['这些词什么意思', '从这三步开始', '顺序点一遍', '直是', '直好', '直先去', '换设备也在']

try {
  /* ---------- 空态 ---------- */
  const page = await openSetup('empty')
  const main = page.locator('#main')
  const emptyText = await main.innerText()
  for (const w of REMOVED) ok(`空态不含「${w}」`, !emptyText.includes(w), emptyText.includes(w))

  const hero = page.locator('[data-testid="setup-hero"]')
  ok('空态 Hero 在', (await hero.count()) === 1, await hero.count())
  const heroText = await hero.innerText()
  ok('空态 Hero 只留一句提示', heroText.replace(/\s+/g, '').length <= 30, heroText.replace(/\s+/g, ''))
  ok('空态 Hero 没有「—」占位', !heroText.includes('—'), heroText.includes('—'))
  ok('空态 Hero 没有圆环', (await hero.locator('svg').count()) === 0, await hero.locator('svg').count())

  // 量的必须是 PageHeader 的 desc（带 data-testid 的那一个 <p>），
  // 而不是「页头里随便第一个 <p>」—— 旧写法量到的其实是 Hero 下面的说明句，恒真。
  const descP = page.locator('[data-testid="page-desc"]')
  ok('页头描述节点唯一', (await descP.count()) === 1, await descP.count())
  const descBox = await descP.boundingBox()
  const heroBox = await hero.boundingBox()
  ok(
    '页头描述在 Hero 之上',
    !!descBox && !!heroBox && descBox.y + descBox.height <= heroBox.y + 1,
    descBox && heroBox ? `${Math.round(descBox.y + descBox.height)} / ${Math.round(heroBox.y)}` : 'null'
  )
  const descLen = (await descP.innerText()).replace(/\s+/g, '').length
  ok('页头描述 ≤ 26 字', descLen <= 26, descLen)

  /* ---------- 第五批 L6：拍板入口（空态就要看得见，不能等填完才冒出来） ---------- */
  const vBar = page.locator('[data-testid="verdict-bar"]')
  ok('空态就有拍板条', (await vBar.count()) === 1, await vBar.count())
  ok('拍板条在证据区里（属于看完证据再拍板）', (await page.locator('#sec-market [data-testid="verdict-bar"]').count()) === 1, '')
  ok('空态拍板条默认没选中任何一项', (await vBar.locator('[aria-pressed="true"]').count()) === 0, await vBar.locator('[aria-pressed="true"]').count())
  const vLabels = (await vBar.locator('button[data-testid^="verdict-"]').allInnerTexts()).map((t) => t.trim())
  ok('拍板三个选项就是 做 / 换角度 / 不做', vLabels.join('|') === '做|换角度|不做', vLabels.join('|'))

  // 第四批 L1/L2 之后重设：篇幅搬进右栏、960 右栏收成横条，空态实测 1440=1490 / 960=1595
  // （批次 J 时是 1852 / 2367）。上限按实测 + 150 留字体差异余量。
  for (const [w, limit] of [[1440, 1650], [1280, 1750], [960, 1900]]) {
    await page.setViewportSize({ width: w, height: 1000 })
    await sleep(350)
    const m = await page.evaluate(() => {
      const el = document.getElementById('main')
      return {
        sh: el ? el.scrollHeight : 0,
        ox: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    console.log(`  空态 ${w}: scrollHeight=${m.sh} 横向溢出=${m.ox}`)
    ok(`空态 ${w} 横向不溢出`, m.ox <= 0, m.ox)
    if (w === 1440) ok('空态 1440 高度 ≤ 1650（L2 篇幅搬进右栏后）', m.sh <= limit, m.sh)
    if (w === 960) ok('空态 960 高度 ≤ 1900（L1 右栏收成横条后）', m.sh <= limit, m.sh)
  }

  /* ---------- 批次 J：选题页瘦身 ---------- */
  const pills = await page.locator('[data-testid="preset-pill"]').count()
  // 第二批 P1-7 把胶囊从 6 个加到 8 个：目标字数回到频道三档（空态给 30/60/100 万）、
  // 日更加 6000、单章跟着 chapterHint（空态还没频道，落回 2000/3000）。
  ok('选题页预设胶囊 8 个（目标 3 + 日更 3 + 单章 2）', pills === 8, pills)
  const moreLen = page.locator('[data-testid="length-more"]')
  ok('「更多产能参数」存在', (await moreLen.count()) === 1, await moreLen.count())
  ok('「更多产能参数」默认收起', (await moreLen.getAttribute('open')) === null, await moreLen.getAttribute('open'))

  /* 第四批 L1：960 这档主栏只剩 ~690，右栏（体检 + 频道 + 篇幅）整块提到最上面收成一条横条，
     默认只报一行数。点开才是那三张卡 —— 所以「单章字数默认可见」这条旧断言反过来了：
     收起时看不见，展开后可见。 */
  const strip = page.locator('.setup-strip')
  ok('960 下右栏收成横条', await strip.isVisible().catch(() => false), 'hidden')
  ok('横条默认收起', (await strip.getAttribute('aria-expanded')) === 'false', await strip.getAttribute('aria-expanded'))
  const stripFlat = (await strip.innerText()).replace(/\s+/g, '')
  ok('横条上就写着体检几项（收着也知道差多少）', stripFlat.includes('选题体检') && /\/11/.test(stripFlat), stripFlat)
  // 第五批（收尾第 1 件）：字数进度也上横条；但空态目标未定，不能摆一个「已写 0 / 0 万」
  ok(
    '空态横条不摆字数进度（目标没定就不摆 0/0）',
    (await page.locator('[data-testid="strip-progress"]').count()) === 0,
    await page.locator('[data-testid="strip-progress"]').count()
  )
  ok(
    '收起时篇幅卡不可见（要看得点开）',
    !(await page.locator('#field-chapter').isVisible().catch(() => false)),
    'visible',
  )
  await strip.click()
  await sleep(450)
  ok('展开后单章字数可见', await page.locator('#field-chapter').isVisible().catch(() => false), 'hidden')
  ok('展开后体检卡可见', await page.locator('#setup-aside-body').isVisible().catch(() => false), 'hidden')
  ok('展开后篇幅区可见（还留着 #sec-length 锚点）', await page.locator('#sec-length').isVisible().catch(() => false), 'hidden')
  ok('展开后横条报「收起」', (await strip.innerText()).includes('收起'), await strip.innerText())
  await moreLen.locator('summary').click()
  await sleep(400)
  ok('展开后存稿字数可见', await page.locator('#field-stock').isVisible().catch(() => false), 'hidden')
  // 休息日以前「只能看不能改」（运营页说在选题页定，选题页却没入口），现在收在这里
  ok('展开后每周休息可改', await page.locator('#field-rest').isVisible().catch(() => false), 'hidden')
  const stockFlat = (await page.locator('[data-testid="length-more"]').innerText()).replace(/\s+/g, '')
  ok('存稿区写明「存稿不算进度」', stockFlat.includes('存稿不算进度'), stockFlat.slice(0, 40))
  await moreLen.locator('summary').click()
  await sleep(300)
  await strip.click()
  await sleep(300)
  ok('横条能收回去', (await strip.getAttribute('aria-expanded')) === 'false', await strip.getAttribute('aria-expanded'))

  /* ---------- 第二批 P1-6 / P1-12 / P1-15 / L4：界面与文案 ---------- */
  const emptyFlat = (await main.innerText()).replace(/\s+/g, '')
  ok('具体题材标题写明上限（最多 2 个）', emptyFlat.includes('具体题材（最多2个）'), emptyFlat.slice(0, 0))
  ok('页面不再出现「三个以上」', !emptyFlat.includes('三个'), emptyFlat.includes('三个'))
  // L4：目标平台的说明改成 placeholder，三列不再因为多一行 hint 而不等高
  ok('目标平台没有 hint 那一行', !emptyFlat.includes('投哪里。可后补'), emptyFlat.includes('投哪里'))
  const platFirst = await page.locator('#field-platform option').first().innerText()
  ok('目标平台的说明落在空选项上', platFirst.includes('投哪里'), platFirst)
  // L4：标签计数挪到 label 行右侧（与「具体题材」同一位置）
  const tagHead = await page.locator('#field-tags > span').first().innerText()
  ok('标签计数在 label 行', tagHead.includes('/ 5'), tagHead)
  const tagCountAtBottom = await page.locator('#field-tags .text-right').count()
  ok('标签控件底部不再多一行计数', tagCountAtBottom === 0, tagCountAtBottom)

  /* ---------- 第三批 P1-8 / P2-17：标签候选空态不铺、页头顺序照页面 ---------- */
  ok('空态不铺标签候选（还没定题材池，就不给一排标签挑）', !(await tagSuggestionChips(page)).row, await tagSuggestionChips(page))
  // 定下题材池之后才会推候选：一次最多 8 个，多出来的靠「换一批」
  await page.selectOption('#field-genre select', { value: '幻想类' })
  await sleep(500)
  const sugEmpty = await tagSuggestionChips(page)
  ok('定了题材池才推标签候选，且一次最多 8 个', sugEmpty.row && sugEmpty.chips.length === 8, sugEmpty)
  ok('候选多于一屏时给「换一批」', sugEmpty.swap === true, sugEmpty)
  if (sugEmpty.swap) {
    await page.locator('#field-tags button', { hasText: '换一批' }).click()
    await sleep(500)
    const sugAfter = await tagSuggestionChips(page)
    ok('换一批之后候选确实变了', JSON.stringify(sugAfter.chips) !== JSON.stringify(sugEmpty.chips), sugAfter.chips)
  }
  // 找页头那句：它不在 <header> 里，按整页文本找更稳，顺便验「市场证据」在「篇幅」前面
  const emptyFlat2 = (await main.innerText()).replace(/\s+/g, '')
  ok(
    '页头描述按页面顺序念（题材→卖点→市场证据→篇幅）',
    emptyFlat2.includes('题材、卖点、市场证据、篇幅') &&
      emptyFlat2.indexOf('市场证据、篇幅') < emptyFlat2.indexOf('四件事一次定完'),
    emptyFlat2.slice(0, 60),
  )

  /* P1-12：只填字数，Hero 也要出数（以前挂着「还没写一句话题材」） */
  const page5 = await openSetup('empty')
  await page5.setViewportSize({ width: 960, height: 1000 })
  await sleep(300)
  // 第四批 L1：960 下字数在顶部横条里，先点开再用（跟真人路径一致：看不见就点一下）
  await page5.locator('.setup-strip').click()
  await sleep(400)
  await page5.locator('input[aria-label="目标总字数（万）"]').fill('150')
  await sleep(200)
  const dailyBox = page5.locator('#field-daily input[type="number"]')
  await dailyBox.fill('6000')
  await sleep(600)
  const hero5 = (await page5.locator('[data-testid="setup-hero"]').innerText()).replace(/\s+/g, '')
  ok('只填字数时 Hero 出 150 万字', hero5.includes('150') && hero5.includes('万字'), hero5)
  ok('只填字数时 Hero 出 500 章（单章空着按 3000 估）', hero5.includes('500'), hero5)
  ok('只填字数时 Hero 出完本月份', /2027-\d{2}/.test(hero5), hero5)
  ok('只填字数时不再写「还没写一句话题材」', !hero5.includes('还没写一句话题材'), hero5)
  ok('只填字数时三步引导已收起', (await page5.locator('[data-testid="setup-guide"]').count()) === 0, await page5.locator('[data-testid="setup-guide"]').count())

  /* P1-15：卖点 textarea 跟着内容长高，960 宽 200 字不用拖右下角 */
  const pitchBox = page5.locator('textarea[aria-label="一句话卖点"]')
  const longPitch = '一个被业主投诉到想辞职的夜班物业，整栋楼变成怪谈，只能靠一张能看见未来二十四小时报修单的值班表活到天亮，从想跑路到把业主满意度做到四点九，中间每一层楼都要拿一条线索去换一条命。'.repeat(3).slice(0, 200)
  await pitchBox.fill(longPitch)
  await sleep(700)
  const pitchGeom = await pitchBox.evaluate((el) => ({ h: el.clientHeight, sh: el.scrollHeight, cap: 384 }))
  ok('200 字卖点在 960 宽下完整可见（无内部滚动）', pitchGeom.sh <= pitchGeom.h + 2, pitchGeom)
  ok('卖点框仍受 384px 上限约束', pitchGeom.h <= pitchGeom.cap + 2, pitchGeom)
  await page5.close()

  /* P1-7 / P1-6 在 page2（满态）上验，留到后面与满态断言同一处做 */

  /* ---------- 第四批 L1：档位按「主栏宽度」切，不按窗口宽度 ---------- */
  // 960 / 1024 的主栏只有 ~690 / ~756，两栏会把两边都挤坏 → 一列 + 顶部横条；
  // 1440 的主栏 1,052，才够 左栏弹性 + 右栏 300。
  const geom = []
  for (const w of [960, 1024, 1440]) {
    await page.setViewportSize({ width: w, height: 1000 })
    await sleep(400)
    const g = await page.evaluate(() => {
      const grid = document.querySelector('.setup-grid')
      const aside = document.querySelector('.setup-aside')
      const strip = document.querySelector('.setup-strip')
      const left = document.getElementById('sec-genre')?.closest('div.space-y-5')
      const cs = grid ? getComputedStyle(grid) : null
      return {
        w: innerWidth,
        cols: cs ? cs.gridTemplateColumns.split(' ').filter(Boolean).length : 0,
        left: left ? Math.round(left.getBoundingClientRect().width) : 0,
        aside: aside ? Math.round(aside.getBoundingClientRect().width) : 0,
        asideTop: aside ? Math.round(aside.getBoundingClientRect().top) : -1,
        leftTop: left ? Math.round(left.getBoundingClientRect().top) : -1,
        stripShown: strip ? getComputedStyle(strip).display !== 'none' : false,
        ox: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    geom.push(g)
    console.log(
      `  ${w}: 列数 ${g.cols} / 左栏 ${g.left} / 右栏 ${g.aside}（top ${g.asideTop}）/ 横条 ${g.stripShown} / 溢出 ${g.ox}`,
    )
  }
  ok('960 主栏 ≤ 860 → 一列', geom[0].cols === 1, geom[0].cols)
  ok('1024 主栏 ≤ 860 → 仍是一列', geom[1].cols === 1, geom[1].cols)
  ok('1440 主栏 ≥ 861 → 两列', geom[2].cols === 2, geom[2].cols)
  ok('一列时右栏提到最上面（top 比左栏小）', geom[0].asideTop < geom[0].leftTop, [geom[0].asideTop, geom[0].leftTop])
  ok('一列时横条出现，两列时收起', geom[0].stripShown && geom[1].stripShown && !geom[2].stripShown, geom.map((g) => g.stripShown))
  ok('一列时右栏吃满整栏宽（≥ 600）', geom[0].aside >= 600, geom[0].aside)
  ok('两列时右栏固定 300（L2 从 260 提到 300）', geom[2].aside === 300, geom[2].aside)
  ok('960 左栏 ≥ 600（整栏宽）', geom[0].left >= 600, geom[0].left)
  ok('1440 左栏 ≥ 700（1,052 − 300 − 16）', geom[2].left >= 700, geom[2].left)
  ok('三档无横向溢出', geom.every((g) => g.ox <= 0), geom.map((g) => g.ox))

  /* ---------- 满态 ---------- */
  const page2 = await openSetup('filled')
  const main2 = page2.locator('#main')
  const fullText = await main2.innerText()
  for (const w of REMOVED) ok(`满态不含「${w}」`, !fullText.includes(w), fullText.includes(w))
  ok('满态 Hero 有圆环', (await page2.locator('[data-testid="setup-hero"] svg').count()) > 0, await page2.locator('[data-testid="setup-hero"] svg').count())

  for (const w of [1440, 1280, 960]) {
    await page2.setViewportSize({ width: w, height: 1000 })
    await sleep(350)
    const m = await page2.evaluate(() => {
      const el = document.getElementById('main')
      return {
        sh: el ? el.scrollHeight : 0,
        ox: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    console.log(`  满态 ${w}: scrollHeight=${m.sh} 横向溢出=${m.ox}`)
    ok(`满态 ${w} 横向不溢出`, m.ox <= 0, m.ox)
    // 满态 1440 的线：L2 定的是 1750，实测真整页已经 1742 —— 只剩 8px，选题页多一行就红，
    // 于是抬到 1800（1742 + 58 余量）。这条线的本意是「不许回到 2000+ 的长页」，不是卡死当下像素。
    if (w === 1440) ok('满态 1440 高度 ≤ 1800（L2 验收线，原 1750 已无余量）', m.sh <= 1800, m.sh)
    // 960 的整页高：右栏收成横条后实测 1,737（批次 C 时 2,600 量级）
    if (w === 960) ok('满态 960 高度 ≤ 2000（L1 验收线）', m.sh <= 2000, m.sh)
  }

  /* ---------- 第五批（收尾第 1 件）：960 收起的横条也报字数进度 ---------- */
  await page2.setViewportSize({ width: 960, height: 1000 })
  await sleep(400)
  const stripProg = page2.locator('[data-testid="strip-progress"]')
  ok('960 横条上有字数进度', (await stripProg.count()) === 1, await stripProg.count())
  const progText = ((await stripProg.innerText()) || '').replace(/\s+/g, '')
  ok('横条进度写「已写 0 / 200 万」（种子目标 200 万、一个字没写）', progText.includes('已写0/200万'), progText)
  ok('横条收着也能同时看到体检与字数两件事', (await page2.locator('.setup-strip').innerText()).includes('11/11'), '')
  await page2.setViewportSize({ width: 1440, height: 1000 })
  await sleep(400)
  ok('两列时横条隐掉（进度回到右栏篇幅卡里）', !(await stripProg.isVisible().catch(() => false)), 'visible')

  /* ---------- P0-1：① 的完成口径只有一份（表单 7 + 证据 4 = 11） ---------- */
  await page2.setViewportSize({ width: 1440, height: 1000 })
  await sleep(300)
  const heroFull = (await page2.locator('[data-testid="setup-hero"]').innerText()).replace(/\s+/g, '')
  ok('满态 Hero 环是 11/11（表单 7 + 证据 4）', heroFull.includes('11/11'), heroFull)
  const cardText = await page2.locator('#main').innerText()
  const cardFlat = cardText.replace(/\s+/g, '')
  ok('右栏体检卡写着 11 项都过了', cardFlat.includes('11项都过了'), cardFlat.includes('11项都过了'))
  ok('右栏证据行是 4/4', cardFlat.includes('市场证据4/4'), cardFlat.includes('市场证据4/4'))

  /* ---------- P0-2：篇幅用真实已写，不再拿存稿冒充进度 ---------- */
  ok('篇幅区没有「存稿覆盖」这种假进度', !cardFlat.includes('存稿覆盖'), cardFlat.includes('存稿覆盖'))
  ok('篇幅区有「已写 / 还差」两个真实数', cardFlat.includes('已写') && cardFlat.includes('还差'), cardFlat.includes('已写'))
  ok('每周休息可改（有输入框）', (await page2.locator('input[aria-label="每周休息天数"]').count()) === 1, await page2.locator('input[aria-label="每周休息天数"]').count())

  /* ---------- 表单满、证据空：结论必须说「还留在①」 ---------- */
  const page4 = await openSetup('form')
  const formText = await page4.locator('#main').innerText()
  const formFlat = formText.replace(/\s+/g, '')
  const hero4 = (await page4.locator('[data-testid="setup-hero"]').innerText()).replace(/\s+/g, '')
  ok('只有表单时环是 8/11（卖点算过，其余三条证据空）', hero4.includes('8/11'), hero4)
  ok('右栏说出「表单填完了，证据还差」', formFlat.includes('表单7项填完了，证据还差'), formFlat.includes('表单7项填完了'))
  ok('右栏不再写「7 项都过了」', !formFlat.includes('7项都过了'), formFlat.includes('7项都过了'))
  ok('证据缺口写出「差 3 项」并点名', formFlat.includes('证据还差3项（扫榜、对标、避雷）'), formFlat.includes('证据还差'))

  /* ---------- P0-3：Hero 字数不四舍五入 ---------- */
  const t2 = page4.locator('input[aria-label="目标总字数（万）"]')
  await t2.fill('12.5')
  await sleep(500)
  const hero125 = (await page4.locator('[data-testid="setup-hero"]').innerText()).replace(/\s+/g, '')
  ok('12.5 万字原样显示（不是 13）', hero125.includes('12.5'), hero125)
  await t2.fill('0.5')
  await sleep(500)
  const hero05 = (await page4.locator('[data-testid="setup-hero"]').innerText()).replace(/\s+/g, '')
  ok('0.5 万字原样显示（不是 1）', hero05.includes('0.5'), hero05)
  /* ---------- 切频道：分母不许变（P1-4） ---------- */
  await page4.selectOption('#field-channel select', { value: '轻小说' })
  await sleep(700)
  const heroCh = (await page4.locator('[data-testid="setup-hero"]').innerText()).replace(/\s+/g, '')
  ok('切到轻小说：分母仍是 11（单章上限并进「篇幅」，不单占一项）', heroCh.includes('/11') && !heroCh.includes('/12'), heroCh)
  const hasCap = (await page4.locator('#main').innerText()).includes('本频道 ≤ 3000')
  ok('上限写在「篇幅」那一项里，说得明白', hasCap, hasCap)
  await page4.selectOption('#field-channel select', { value: '男频' })
  await sleep(700)
  const heroCh2 = (await page4.locator('[data-testid="setup-hero"]').innerText()).replace(/\s+/g, '')
  ok('切回男频：分母还是 11，来回都不跳', heroCh2.includes('/11') && !heroCh2.includes('/12'), heroCh2)

  /* ---------- 第五批（收尾第 4、5 件）：单章「常见区间」只由胶囊说，超区间才由 hint 说话 ---------- */
  const chapterInput4 = page4.locator('#field-chapter input').first()
  await page4.selectOption('#field-channel select', { value: '男频' })
  await sleep(600)
  await chapterInput4.fill('3000')
  await sleep(700)
  const chInRange = await page4.locator('#field-chapter').innerText()
  ok('填 3000（男频常见 2500–3500）不啰嗦，hint 不重复胶囊里的话', !chInRange.includes('本频道常见'), chInRange.replace(/\s+/g, ' ').slice(0, 80))
  await page4.selectOption('#field-channel select', { value: '轻小说' })
  await sleep(700)
  const chLight = await page4.locator('#field-chapter').innerText()
  ok('轻小说填 3000 会点出来：超过常见 1500–2500，算加长章', chLight.includes('加长章'), chLight.replace(/\s+/g, ' ').slice(0, 90))
  ok('这条提示带着区间两端，别只给结论', chLight.includes('1500') && chLight.includes('2500'), chLight.replace(/\s+/g, ' ').slice(0, 90))
  await chapterInput4.fill('1200')
  await sleep(700)
  const chShort = await page4.locator('#field-chapter').innerText()
  ok('填 1200 会说短章（另一头同样不闷着）', chShort.includes('短章'), chShort.replace(/\s+/g, ' ').slice(0, 90))
  await chapterInput4.fill('2000')
  await sleep(700)
  ok('填回 2000 区间内，提示消失', !(await page4.locator('#field-chapter').innerText()).includes('短章'), '')
  await page4.selectOption('#field-channel select', { value: '男频' })
  await sleep(600)

  /* ---------- 第三批 P1-10：撤销只回填表单白名单，verdict 不被写回 ---------- */
  ok('探针就位：库里 verdict=go', (await readProjectField(page4, 'verdict')) === 'go', await readProjectField(page4, 'verdict'))
  await page4.selectOption('#field-genre select', { value: '现实与时代类' }) // 走 changeWithUndo，先把账记上
  await sleep(800)
  await writeProjectField(page4, 'verdict', 'drop') // 模拟「别的页面刚拍板不做」
  await sleep(600)
  await page4.locator('[role="status"] button', { hasText: '撤销' }).first().click({ force: true })
  await sleep(1000)
  const verdictAfterUndo = await readProjectField(page4, 'verdict')
  ok('撤销一次换题材，不会把 verdict 写回旧值', verdictAfterUndo === 'drop', verdictAfterUndo)
  await page4.close()

  /* ---------- 批次 F：大数字按「万」填 ---------- */
  const targetBox = page2.locator('input[aria-label="目标总字数（万）"]')
  ok('目标总字数按万显示（2000000 → 200）', (await targetBox.inputValue()) === '200', await targetBox.inputValue())
  await targetBox.fill('12.5')
  await sleep(500)
  ok('填 12.5 万后仍以万显示', (await targetBox.inputValue()) === '12.5', await targetBox.inputValue())
  await targetBox.fill('200')
  await sleep(400)

  /* ---------- 批次 C：四环分数改成四条证据 ---------- */
  const market = page2.locator('#sec-market')
  const mText = await market.innerText()
  for (const gone of ['四环总分', '准入线 80 分', '25 分 =', '/100', '还差 ']) {
    ok(`满态不含「${gone}」`, !mText.includes(gone), mText.includes(gone))
  }
  const ev = (await page2.locator('[data-testid="topic-total"]').innerText()).replace(/\s+/g, '')
  ok('证据计数是 N/4', /^\d\/4$/.test(ev), ev)
  for (const k of ['scans', 'benchmarks', 'selling', 'risks']) {
    ok(`四条证据里有 ${k}`, (await page2.locator(`[data-testid="ev-${k}"]`).count()) === 1, k)
  }
  ok('证据行文案不含「分」', !(await page2.locator('ul[aria-label="四条证据"]').innerText()).includes('分'), '')
  await page2.locator('[data-testid="ev-risks"]').click()
  await sleep(600)
  const inView = await page2.locator('#risk').evaluate((el) => {
    const r = el.getBoundingClientRect()
    return r.top < innerHeight && r.bottom > 0
  })
  ok('点证据行会滚到对应输入区', inView, inView)
  await page2.setViewportSize({ width: 1440, height: 1000 })
  await sleep(300)

  /* ---------- 第五批 L6：拍板写进 verdict / verdictNote，再点一次能取消 ---------- */
  const vBar2 = page2.locator('[data-testid="verdict-bar"]')
  ok('满态拍板条在', (await vBar2.count()) === 1, await vBar2.count())
  // 种子里的 verdict 是旧口径的 'go'，不属于「做/换角度/不做」三档：
  // 不认识的值不许硬高亮成某一档，否则「历史决定」会被界面悄悄改写。
  ok('库里的旧口径 verdict 不会被硬点亮', (await vBar2.locator('[aria-pressed="true"]').count()) === 0, await vBar2.locator('[aria-pressed="true"]').count())
  ok('没拍板时先给一句口径说明', (await vBar2.innerText()).includes('再点一次同一个按钮就是取消'), '')

  // ① 选「不做」：按钮高亮 + 落库 + 理由必填提示
  await page2.locator('[data-testid="verdict-not"]').click()
  await sleep(800)
  ok('点「不做」后按钮 aria-pressed=true', (await page2.locator('[data-testid="verdict-not"]').getAttribute('aria-pressed')) === 'true', await page2.locator('[data-testid="verdict-not"]').getAttribute('aria-pressed'))
  ok('点「不做」后另外两个仍是 false', (await page2.locator('[data-testid="verdict-doing"]').getAttribute('aria-pressed')) === 'false', '')
  ok('「不做」写进库里的 verdict', (await readProjectField(page2, 'verdict')) === 'not', await readProjectField(page2, 'verdict'))
  const notHint = await vBar2.innerText()
  ok('理由为空时提示「不做的理由必填」', notHint.includes('不做的理由必填'), notHint.replace(/\s+/g, ' ').slice(0, 80))
  ok('拍板后面跟着理由输入框', (await vBar2.locator('input[aria-label="拍板的理由"]').count()) === 1, await vBar2.locator('input[aria-label="拍板的理由"]').count())

  // ② 填理由：进 verdictNote，提示变成「理由已记下」，警告消失
  await vBar2.locator('input[aria-label="拍板的理由"]').fill('同题材已有三本头部书，我的信息差不够')
  await sleep(800)
  ok('理由写进 verdictNote', (await readProjectField(page2, 'verdictNote')) === '同题材已有三本头部书，我的信息差不够', await readProjectField(page2, 'verdictNote'))
  const notHint2 = await vBar2.innerText()
  ok('填了理由就不再催「必填」', !notHint2.includes('不做的理由必填'), notHint2.includes('不做的理由必填'))
  ok('填了理由会说验证页/项目库会核它', notHint2.includes('已记下') && notHint2.includes('决定：不做'), notHint2.replace(/\s+/g, ' ').slice(0, 90))

  // ③ 换到「做」：结论改主，理由不跟着丢（同一句话往往还能用）
  await page2.locator('[data-testid="verdict-doing"]').click()
  await sleep(800)
  ok('改点「做」后库里的 verdict 变 doing', (await readProjectField(page2, 'verdict')) === 'doing', await readProjectField(page2, 'verdict'))
  ok('改结论不会顺手清掉理由', (await readProjectField(page2, 'verdictNote')) === '同题材已有三本头部书，我的信息差不够', '')
  const doingHint = await vBar2.innerText()
  ok('说「做」时提示要补 3 条差异化备选', doingHint.includes('3 条差异化备选'), doingHint.replace(/\s+/g, ' ').slice(0, 90))

  // ④ 选中后高度仍在验收线内（拍板条展开后 +理由框，是满态最高的一种形态）
  // ④ 选中后高度仍在验收线内。先把手动展开过的避雷折叠收回：
  //    上面「点证据行会滚到对应输入区」会把 <details> 打开，那是用户点出来的临时态，
  //    不是默认版面；拿它量验收线等于把一次点击也算进「满态」。
  const riskMore = page2.locator('[data-testid="risk-more"]')
  if (await riskMore.evaluate((el) => el.open)) {
    await riskMore.locator('summary').click()
    await sleep(300)
  }
  const vh = await page2.evaluate(() => document.getElementById('main')?.scrollHeight ?? 0)
  const vbarH = Math.round((await vBar2.boundingBox())?.height ?? 0)
  console.log(`  拍板条高=${vbarH} 满态总高=${vh}`)
  ok('拍板条自己不超 125px（一条收口，不许长成第二个 Section）', vbarH <= 125, vbarH)
  ok('拍板展开后满态 1440 仍 ≤ 1800', vh <= 1800, vh)
  // 展开避雷 12 个 chip 是用户主动展开的最坏形态：允许变高，但不许横向溢出
  await riskMore.locator('summary').click()
  await sleep(300)
  const ox2 = await page2.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  )
  ok('避雷展开后横向仍不溢出', ox2 <= 0, ox2)
  // 故意保持展开：后面还有断言要点避雷 chip，收起来它们就不可见（留给后文，不在这儿还原）

  // ⑤ 再点同一个按钮＝取消：verdict 与理由一起清空，不留旧理由误导
  await page2.locator('[data-testid="verdict-doing"]').click()
  await sleep(800)
  ok('再点同一个会取消（verdict 清空）', (await readProjectField(page2, 'verdict')) === '', JSON.stringify(await readProjectField(page2, 'verdict')))
  ok('取消时理由一起清（不留孤儿理由）', (await readProjectField(page2, 'verdictNote')) === '', JSON.stringify(await readProjectField(page2, 'verdictNote')))
  ok('取消后按钮回到未选中', (await page2.locator('[data-testid="verdict-doing"]').getAttribute('aria-pressed')) === 'false', '')
  ok('取消后理由框收起', (await vBar2.locator('input[aria-label="拍板的理由"]').count()) === 0, await vBar2.locator('input[aria-label="拍板的理由"]').count())

  /* ---------- 第二批 P1-7：三档预设 + 命中高亮 ---------- */
  await page2.selectOption('#field-channel select', { value: '男频' })
  await sleep(500)
  await page2.locator('input[aria-label="目标总字数（万）"]').fill('60')
  await sleep(500)
  const targetPills = await page2.locator('#field-target [data-testid="preset-pill"]').allInnerTexts()
  ok('男频目标字数是 60 / 100 / 150 万三档', targetPills.length === 3 && targetPills.join('|').includes('150'), targetPills)
  const pressed = await page2.locator('#field-target [data-testid="preset-pill"][aria-pressed="true"]').innerText()
  ok('点过的档高亮且排第一', pressed.trim() === '60 万', pressed)
  await page2.locator('#field-target [data-testid="preset-pill"]', { hasText: '150 万' }).click()
  await sleep(500)
  ok('男频能点到 150 万', (await page2.locator('input[aria-label="目标总字数（万）"]').inputValue()) === '150', await page2.locator('input[aria-label="目标总字数（万）"]').inputValue())
  const dailyPills = await page2.locator('#field-daily [data-testid="preset-pill"]').allInnerTexts()
  ok('日更有 6000 这一档', dailyPills.some((t) => t.includes('6000')), dailyPills)
  const chapterPills = await page2.locator('#field-chapter [data-testid="preset-pill"]').allInnerTexts()
  ok('单章预设跟频道口径走（男频 2500 / 3500）', chapterPills.join('|').includes('2500') && chapterPills.join('|').includes('3500'), chapterPills)
  await page2.locator('input[aria-label="目标总字数（万）"]').fill('200')
  await sleep(400)

  /* ---------- 第二批 P1-6：选满 2 个后点第三个要有反馈 ---------- */
  const subChips = page2.locator('#field-sub button')
  await subChips.nth(1).click()
  await sleep(500)
  const subCount = (await page2.locator('#field-sub > div > span').nth(1).innerText()).replace(/\s+/g, '')
  ok('满态补到 2 个具体题材', subCount === '2/2', subCount)
  // aria-disabled 会让 Playwright 默认拒点（它把 aria 当 disabled 看），
  // 但真实用户点得下去——要验的正是「点下去有反馈」，所以 force。
  await subChips.nth(2).click({ force: true })
  await sleep(500)
  const toastText = await page2.locator('[role="status"]').first().innerText().catch(() => '')
  ok('点第 3 个具体题材会弹提示', /最多 2 个/.test(toastText), toastText)
  const blockedTitle = await subChips.nth(2).getAttribute('title')
  ok('被挡住的 chip 带 title 说明原因', !!blockedTitle && blockedTitle.includes('2 个'), blockedTitle)

  /* ---------- 第三批 P1-8：候选最多 8 个 +「换一批」真换 ---------- */
  const sug1 = await tagSuggestionChips(page2)
  ok('标签候选一次最多 8 个', sug1.chips.length > 0 && sug1.chips.length <= 8, sug1)
  // 满态已经挑掉 3 个标签，池子可能只剩不到一屏：此时不该给一个按了也不变的「换一批」
  ok('不足一屏就不给「换一批」（按了也是同一批）', sug1.swap === (sug1.chips.length === 8), sug1)
  if (sug1.swap) {
    await page2.locator('#field-tags button', { hasText: '换一批' }).click()
    await sleep(500)
    const sug2 = await tagSuggestionChips(page2)
    ok('换一批之后候选确实变了', JSON.stringify(sug2.chips) !== JSON.stringify(sug1.chips), sug2.chips)
  }

  /* ---------- 第三批 P1-9：避雷存 key，旧文案迁移后仍勾着 ---------- */
  const riskChecked = await page2.locator('#risk button[aria-pressed="true"]').allInnerTexts()
  ok('旧文案种子（题材已过时）迁移成 key 后仍显示已勾', riskChecked.some((t) => t.includes('题材已过时')), riskChecked)
  await page2.locator('#risk button', { hasText: '爽点太晚' }).click()
  await sleep(900)
  const storedRisks = await page2.evaluate(async () => {
    const db = await new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => res(r.result)
    })
    return await new Promise((res) => {
      const g = db.transaction('topicBoards', 'readonly').objectStore('topicBoards').get(1)
      g.onsuccess = () => res(g.result?.risks ?? null)
    })
  })
  ok(
    '勾了避雷：库里存 key（stale / late-payoff），不是中文文案',
    Array.isArray(storedRisks) && storedRisks.includes('stale') && storedRisks.includes('late-payoff'),
    storedRisks,
  )

  /* ---------- 批次 D：方向页单栏 + 常驻一致性 + 缺口并入 sticky ---------- */
  const page3 = await openDirection()
  const main3 = page3.locator('#main')
  const dText = await main3.innerText()
  ok('方向页没有「方向体检」卡', !dText.includes('方向体检'), dText.includes('方向体检'))
  ok('方向页 desc 只出现 1 次', (dText.split('定六维、写定位、立纪律').length - 1) === 1, dText.split('定六维、写定位、立纪律').length - 1)
  ok('旧版长 desc 已删', !dText.includes('这页做三件事'), dText.includes('这页做三件事'))
  ok('页头有锁定按钮', (await page3.locator('#main button', { hasText: '锁定方向' }).count()) >= 1, await page3.locator('#main button', { hasText: '锁定方向' }).count())
  ok('sticky 有缺口行', (await page3.locator('[data-testid="sticky-gaps"]').count()) === 1, await page3.locator('[data-testid="sticky-gaps"]').count())
  ok('sticky 缺口行显示十格齐', (await page3.locator('[data-testid="sticky-gaps"]').innerText()).includes('十格齐'), await page3.locator('[data-testid="sticky-gaps"]').innerText())
  ok('一致性检查零问题也可见', dText.includes('一致性检查'), dText.includes('一致性检查'))
  ok('一致性检查零问题写「已对账」', dText.includes('已对账'), dText.includes('已对账'))
  ok('方向页已无 order-* 布局类', (await main3.evaluate((el) => [...el.querySelectorAll('*')].filter((n) => /(^|\s)order-\d/.test(n.className || '')).length)) === 0, await main3.evaluate((el) => [...el.querySelectorAll('*')].filter((n) => /(^|\s)order-\d/.test(n.className || '')).length))
  ok('方向页已无 min-h-11', (await main3.evaluate((el) => el.querySelectorAll('.min-h-11').length)) === 0, await main3.evaluate((el) => el.querySelectorAll('.min-h-11').length))
  const domOrder = await page3.evaluate(() => {
    const pov = document.getElementById('sec-pov')
    const formula = document.getElementById('sec-formula')
    if (!pov || !formula) return { ok: false }
    const pos = pov.compareDocumentPosition(formula)
    return {
      ok: !!(pos & Node.DOCUMENT_POSITION_FOLLOWING),
      povTop: Math.round(pov.getBoundingClientRect().top),
      formulaTop: Math.round(formula.getBoundingClientRect().top),
    }
  })
  ok('六维 DOM 顺序 = 视觉顺序（视角在公式前）', domOrder.ok && domOrder.povTop < domOrder.formulaTop, domOrder)
  for (const w of [1440, 960]) {
    await page3.setViewportSize({ width: w, height: 1000 })
    await sleep(350)
    const g = await page3.evaluate(() => {
      const el = document.getElementById('main')
      return { sh: el ? el.scrollHeight : 0, ox: document.documentElement.scrollWidth - document.documentElement.clientWidth }
    })
    console.log(`  方向页 ${w}: scrollHeight=${g.sh} 横向溢出=${g.ox}`)
    ok(`方向页 ${w} 横向不溢出`, g.ox <= 0, g.ox)
    if (w === 1440) ok('方向页 1440 高度 ≤ 1700（批次 J 后收紧）', g.sh <= 1700, g.sh)
    if (w === 960) ok('方向页 960 高度 ≤ 1900（批次 J 后收紧）', g.sh <= 1900, g.sh)
  }
  /* ---------- 批次 J：方向页六维拆成折叠段 ---------- */
  const foldOpen = await page3.evaluate(() => ['fold-pov', 'fold-tone', 'fold-pleasure', 'fold-formula'].map((id) => {
    const d = document.querySelector(`[data-testid="${id}"]`)
    return d ? d.hasAttribute("open") : null
  }))
  ok('四段折叠全部默认收起', foldOpen.every((v) => v === false), JSON.stringify(foldOpen))
  ok('折叠摘要常显当前值', (await page3.locator('#sec-pov summary').innerText()).includes('第三人称限知'), await page3.locator('#sec-pov summary').innerText())
  ok('折叠摘要显示公式那句话', (await page3.locator('#sec-formula summary').innerText()).includes('规则怪谈里做账'), await page3.locator('#sec-formula summary').innerText())
  await page3.locator('#sec-pov summary').click()
  await sleep(400)
  ok('展开后能看到六维选项', (await page3.locator('#sec-pov [role="radio"]').count()) >= 4, await page3.locator('#sec-pov [role="radio"]').count())
  await page3.locator('#sec-pov [role="radio"]').first().click()
  await sleep(600)
  await page3.locator('#sec-pov summary').click()
  await sleep(300)
  ok('换视角后摘要跟着变', (await page3.locator('#sec-pov summary').innerText()).includes('第一人称'), await page3.locator('#sec-pov summary').innerText())

  /* ---------- 批次 E：五支柱整节删除，补充区默认收起 ---------- */
  for (const gone of ['五支柱', '17 个空位', '门槛 60%', '五支柱达标']) {
    ok(`方向页不含「${gone}」`, !dText.includes(gone), dText.includes(gone))
  }
  ok('方向页没有 pillar-* 测试点', (await page3.locator('[data-testid^="pillar-"]').count()) === 0, await page3.locator('[data-testid^="pillar-"]').count())
  await page3.setViewportSize({ width: 1440, height: 1000 })
  await sleep(300)
  const extra = page3.locator('[data-testid="sec-extra"]')
  ok('补充区存在', (await extra.count()) === 1, await extra.count())
  ok('补充区默认收起', (await extra.getAttribute('open')) === null, await extra.getAttribute('open'))
  ok('补充区字段默认不可见', !(await page3.locator('input[aria-label="补充 主题母题"]').isVisible().catch(() => false)), 'visible')
  await extra.locator('summary').click()
  await sleep(400)
  const extraFields = await page3.locator('[data-testid="sec-extra"] input, [data-testid="sec-extra"] textarea').count()
  ok('展开后有 7 个补充字段', extraFields === 7, extraFields)
  ok('补充区不影响十格进度', (await page3.locator('[data-testid="sticky-gaps"]').innerText()).includes('十格齐'), await page3.locator('[data-testid="sticky-gaps"]').innerText())
  ok('方向页无未捕获异常', page3.__errors.length === 0, page3.__errors.slice(0, 2))

  /* ---------- 只读身份：拍板必须按不动（0.9.9 补证） ---------- */
  const page6 = await openSetup('filled', '只读')
  const vBar6 = page6.locator('[data-testid="verdict-bar"]')
  ok('只读身份下拍板条仍在（看得见，不等于能改）', (await vBar6.count()) === 1, await vBar6.count())
  const dis6 = await vBar6.locator('button[data-testid^="verdict-"]').evaluateAll((els) => els.map((e) => e.disabled))
  ok('只读身份下三个拍板按钮全部 disabled', dis6.length === 3 && dis6.every(Boolean), dis6)
  await page6.locator('[data-testid="verdict-doing"]').click({ force: true })
  await sleep(800)
  ok('只读身份点下去不改库（种子里是 go，点完还是 go）', (await readProjectField(page6, 'verdict')) === 'go', await readProjectField(page6, 'verdict'))
  ok('只读身份下理由框不出现（没拍板就不展开）', (await vBar6.locator('input[aria-label="拍板的理由"]').count()) === 0, '')
  ok('只读身份无未捕获异常', page6.__errors.length === 0, page6.__errors.slice(0, 2))
  await page6.close()

  ok('空态无未捕获异常', page.__errors.length === 0, page.__errors.slice(0, 2))
  ok('满态无未捕获异常', page2.__errors.length === 0, page2.__errors.slice(0, 2))
} catch (e) {
  console.error('EXCEPTION', e)
  R.push(false)
} finally {
  await browser.close()
  server.kill()
}
const bad = R.filter((x) => !x).length
console.log(`\n${R.length - bad}/${R.length} 通过${bad ? `，${bad} 条失败` : ''}`)
process.exit(bad ? 1 : 0)
