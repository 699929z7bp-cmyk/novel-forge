import { launch, BASE, shot } from './lib.mjs'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.resolve(import.meta.dirname, 'results')
fs.mkdirSync(OUT, { recursive: true })
const R = { errors: [] }
const { browser, page } = await launch()
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))

await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))

// one row in every table that carries projectId, plus the three keyed by projectId
await page.evaluate(async () => {
  const now = Date.now()
  const PID = 900
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const base = (id) => ({ id, projectId: PID, createdAt: now, updatedAt: now })
  const rows = {
    projects: [{ id: PID, title: '待删样本', genreGroup: '玄幻', subGenres: ['东方玄幻'], tags: ['a', 'b', 'c'], pitch: 'p', channel: '男频', targetWords: 100000, chapterWords: 2000, dailyWords: 4000, stockWords: 0, startDate: '2026-01-01', createdAt: now, updatedAt: now }],
    worldDims: [{ ...base(901), dimension: 'd', content: 'c', revealVolume: null, order: 0 }],
    goldenFingers: [{ ...base(902), name: 'g', ability: 'a', boundary: 'b', cost: 'c', growthPath: 'd', failCondition: 'e', counter: 'f', revealVolume: null }],
    characters: [{ ...base(903), name: '陈默', aliases: [], role: '主角', want: '', obstacle: '', relationCurve: '', firstChapter: 1 }],
    terms: [{ ...base(904), name: 't', type: 'x', definition: 'y', firstChapter: 1 }],
    volumes: [{ ...base(905), index: 1, title: 'v1', goal: '', conflict: '', climax: '', hook: '', fromChapter: 1, toChapter: 2 }],
    chapters: [{ ...base(906), index: 1, title: 'c1', goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [903], wordTarget: 2000, content: '正文', status: 'draft', storyDay: 1 }],
    foreshadows: [{ ...base(907), plantChapter: 1, content: 'f', planChapter: 5, resolved: false }],
    constraints: [{ ...base(908), label: 'l', abilityKeyword: 'a', forbidKeyword: 'b', note: '', enabled: true }],
    numericFacts: [{ ...base(909), name: 'n', value: 1, unit: '枚', note: '' }],
    dismissed: [{ ...base(910), key: 'k' }],
    benchmarks: [{ ...base(911), title: 'b', author: 'a', words: 100, status: '连载', favorites: 1, firstOrder: 1, dailyWords: 1, chapterWords: 1, rating: 1, tags: [], blurb: '', opening: '', pitchClash: false }],
    signals: [{ ...base(912), sampleDate: '2026-01-01', sameGenreInTop50: 1, topAvgWords: 1, newInRank90d: 1, note: '' }],
    retention: [{ ...base(913), chapterNo: 1, reads: 1, note: '' }],
    opsDaily: [{ ...base(914), date: '2026-01-01', words: 1, reads: 1, favorites: 1, income: 1, note: '' }],
    trash: [{ id: 915, projectId: PID, index: 1, chapter: { projectId: PID, index: 1, title: 't', goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: 'x', status: 'draft', createdAt: now, updatedAt: now }, deletedAt: now }],
    relations: [{ ...base(916), fromId: 903, toId: 903, type: '同门', sinceChapter: 1, note: '' }],
    timeline: [{ id: 917, projectId: PID, order: 0, name: 'e', when: 'w', detail: 'd', effect: 'e', chapter: 1, createdAt: now, updatedAt: now }],
    snapshots: [{ id: 918, projectId: PID, chapterId: 906, index: 1, words: 1, content: 's', at: now, reason: 'r' }],
    powerSystems: [{ projectId: PID, tiers: [], advance: '', jumpRule: '', ceiling: '', relation: '', updatedAt: now }],
    readers: [{ projectId: PID, malePct: 50, ageRange: '', scene: '', payHabit: '', pitfalls: [], note: '', updatedAt: now }],
    direction: [{ projectId: PID, pov: '', structure: '', tone: '', style: '', mainPleasure: '', mainHook: '', likeWhat: '', different: '', oneLine: '', discipline: [], note: '', updatedAt: now }],
  }
  const names = Object.keys(rows)
  await new Promise((res) => { const tx = db.transaction(names, 'readwrite'); for (const n of names) for (const r of rows[n]) tx.objectStore(n).put(r); tx.oncomplete = res })
  db.close()
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: PID }, version: 0 }))
})

const countFor = () => page.evaluate(async () => {
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const names = [...db.objectStoreNames]
  const out = {}
  for (const n of names) {
    const st = db.transaction(n, 'readonly').objectStore(n)
    const all = await new Promise((res) => { const q = st.getAll(); q.onsuccess = () => res(q.result) })
    out[n] = all.filter((r) => (r && (r.projectId === 900 || r.id === 900))).length
  }
  db.close()
  return out
})

R.before = await countFor()
await page.reload({ waitUntil: 'domcontentloaded' })
await page.evaluate(() => { location.hash = '#/projects' })
await page.waitForTimeout(1200)
await shot(page, 'delete-before')

await page.locator('main button', { hasText: '删除' }).first().click()
await page.waitForTimeout(500)
await page.locator('main button', { hasText: '确认删除' }).first().click()
await page.waitForTimeout(1500)
R.after = await countFor()
R.toast = (await page.evaluate(() => document.body.innerText)).match(/已删除[^\n]*/)?.[0] ?? ''
await shot(page, 'delete-after')

fs.writeFileSync(path.join(OUT, 'delete.json'), JSON.stringify(R, null, 2))
console.log(JSON.stringify(R, null, 2))
await browser.close()

