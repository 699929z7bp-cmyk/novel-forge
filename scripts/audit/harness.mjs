/**
 * 审计脚本的公共底座：起 preview、开浏览器、造一个带 token 的上下文。
 * 不依赖 tools/audit 里的临时脚本，仓库里自带就能跑。
 */
import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'

export const ROOT = path.resolve(import.meta.dirname, '..', '..')
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** 起一个独立端口的 vite preview，返回 { base, ready, stop } */
export function startPreview(port) {
  const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js')
  const child = spawn(
    process.execPath,
    [viteBin, 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'],
    { cwd: ROOT, stdio: 'ignore' },
  )
  const base = `http://127.0.0.1:${port}`
  const ready = (async () => {
    for (let i = 0; i < 80; i++) {
      try {
        if ((await fetch(base)).ok) return
      } catch {
        /* 还没起来 */
      }
      await sleep(250)
    }
    throw new Error(`vite preview 没起来（${base}）`)
  })()
  return {
    base,
    ready,
    stop: () => {
      if (!child.killed) child.kill()
    },
  }
}

/**
 * 找一个能用的 chromium。以前写死 chromium-1234，playwright 升到 1.65.2 后
 * 它要 1255、机器上却装着 1260，于是 audit 开箱就报「Executable doesn't exist」。
 * 现在按这个顺序找：① PW_CHROME 显式指定 → ② playwright 自己配套的默认路径 →
 * ③ ms-playwright 目录下任意一个已装 chromium（版本号取最大的）。
 * 都不传 executablePath 时让 playwright 用默认，能用就不用我们插手。
 */
function findChromium() {
  if (process.env.PW_CHROME) return process.env.PW_CHROME
  const cacheRoot = path.join(process.env.LOCALAPPDATA || process.env.HOME || '', 'ms-playwright')
  try {
    if (existsSync(cacheRoot)) {
      const dirs = readdirSync(cacheRoot)
        .filter((d) => /^chromium-\d+$/.test(d))
        .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
      for (const d of dirs) {
        const exe = path.join(cacheRoot, d, 'chrome-win64', 'chrome.exe')
        if (existsSync(exe)) return exe
      }
    }
  } catch {
    /* 发现失败就交给 playwright 默认路径 */
  }
  return ''
}

export async function openBrowser() {
  if (!existsSync(path.join(ROOT, 'dist', 'index.html'))) throw new Error('dist/ 不存在，先跑 npm run build')
  const { chromium } = await import('playwright')
  const exe = findChromium()
  return chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) })
}

/** 带假 token 的上下文：跳过首启门禁，同时掐掉云端请求，只用本地库 */
export async function auditContext(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await ctx.addInitScript(() => {
    localStorage.setItem('nf:sync-token', 'audit')
    localStorage.setItem('nf:sync-user', 'audit')
  })
  await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
  return ctx
}

/** 灌一本中等体量的书（冒烟用，不是性能基准） */
export async function seedBook(page, { chapters = 300 } = {}) {
  await page.evaluate(async (chapters) => {
    const db = await new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => res(r.result)
    })
    const stores = [
      'projects', 'chapters', 'volumes', 'characters', 'relations', 'foreshadows', 'terms',
      'worldDims', 'goldenFingers', 'constraints', 'numericFacts', 'readers', 'retention',
      'opsDaily', 'timeline',
    ]
    const tx = db.transaction(stores, 'readwrite')
    const now = Date.now()
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '审计样例书', genreGroup: '玄幻', subGenres: ['东方玄幻'], tags: ['升级', '热血', '系统'], pitch: '少年逆袭', channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: now, updatedAt: now })
    for (let v = 1; v <= 3; v++) tx.objectStore('volumes').put({ id: v, gid: crypto.randomUUID(), projectId: 1, index: v, title: `第${v}卷`, goal: '目标', conflict: '冲突', climax: '高潮', hook: '钩子', createdAt: now, updatedAt: now })
    for (let i = 1; i <= chapters; i++) {
      tx.objectStore('chapters').put({
        id: i, gid: crypto.randomUUID(), projectId: 1, volumeId: Math.ceil(i / 100), index: i,
        title: `第${i}章 试炼`, goal: '推进', conflict: '冲突', hookType: '悬念', pleasureType: '打脸',
        characterIds: [1, 2], wordTarget: 2000,
        content: '雷云压下来，石阶上全是水。' + '少年转身，看向远处的山门。'.repeat(40),
        status: i <= 30 ? 'done' : 'draft', createdAt: now, updatedAt: now - (chapters - i) * 1000,
      })
    }
    for (let i = 1; i <= 10; i++) tx.objectStore('characters').put({ id: i, gid: crypto.randomUUID(), projectId: 1, name: `角色${i}`, role: i === 1 ? '主角' : '配角', gender: '男', identity: '弟子', firstChapter: i * 10, goal: '变强', createdAt: now, updatedAt: now })
    for (let i = 1; i <= 10; i++) tx.objectStore('foreshadows').put({ id: i, gid: crypto.randomUUID(), projectId: 1, title: `伏笔${i}`, plantChapter: i * 10, resolveChapter: i * 20, state: 'open', note: '', createdAt: now, updatedAt: now })
    for (let i = 1; i <= 30; i++) tx.objectStore('opsDaily').put({ id: 100 + i, gid: crypto.randomUUID(), projectId: 1, date: new Date(new Date('2026-01-01').getTime() + i * 86400000).toISOString().slice(0, 10), words: 6000, readRate: 3.2, bookmarks: 12 })
    await new Promise((res) => {
      tx.oncomplete = res
    })
    db.close()
  }, chapters)
}

/** 读侧栏「X 字」，用于确认账本与正文一致 */
export async function sidebarWords(page) {
  return page.evaluate(() => {
    const a = document.querySelector('a[href="#/overview"]')
    const m = (a?.innerText || '').match(/([\d,]+)\s*字/)
    return m ? Number(m[1].replace(/,/g, '')) : null
  })
}
