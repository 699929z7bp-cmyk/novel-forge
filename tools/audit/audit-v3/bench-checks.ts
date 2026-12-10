/** 独立审查 v3：四类校验专项（约束 20 条 / 数值 20 条 / 人物 3 种称呼），含误报样本 */
import 'fake-indexeddb/auto'

if (typeof globalThis.localStorage === 'undefined') {
  const mem = new Map<string, string>()
  const shim = {
    get length() {
      return mem.size
    },
    clear: () => mem.clear(),
    getItem: (k: string) => mem.get(k) ?? null,
    key: (i: number) => Array.from(mem.keys())[i] ?? null,
    removeItem: (k: string) => void mem.delete(k),
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
  }
  Object.defineProperty(globalThis, 'localStorage', { value: shim, writable: true })
}

import { db } from '../../../src/db/db'
import { runChecks, DEFAULT_CHECKS, cnToNumber } from '../../../src/lib/checks'
import type { ChapterRow, CharacterRow, ConstraintRow, NumericFactRow } from '../../../src/db/types'

let seed = 7
const rnd = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff
  return seed / 0x7fffffff
}
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]

const S1 = ['他抬起手，那口破钟忽然响了一声。', '风从门缝里灌进来，没有人再说话。', '少年转身，看向远处的山门。', '掌门沉默片刻，把玉简放在案上。']
function content(words: number, inject?: string): string {
  const out: string[] = []
  let n = 0
  while (n < words) {
    const l = pick(S1)
    out.push(l)
    n += l.length
    if (out.length % 5 === 0) out.push('\n')
  }
  if (inject) out.splice(Math.floor(out.length / 2), 0, inject)
  return out.join('')
}

async function main() {
  await db.close(); await db.delete(); await db.open()
  const pid = (await db.projects.add({ title: '校验书', genreGroup: '玄幻', subGenres: [], tags: [], pitch: 'x', channel: '男频', targetWords: 4000000, chapterWords: 2000, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: Date.now(), updatedAt: Date.now() })) as number

  const chars: CharacterRow[] = []
  for (let i = 0; i < 30; i++) {
    // 每种人 3 个称呼，才能触发称谓混用检查
    const row = {
      projectId: pid, name: `陈默${i}`, aliases: [`小默${i}`, `陈师${i}`], role: pick(['主角', '对手']),
      want: '', obstacle: '', relationCurve: '', firstChapter: 1, createdAt: Date.now(), updatedAt: Date.now(),
    } as CharacterRow
    const id = (await db.characters.add(row)) as number
    chars.push({ ...row, id })
  }

  for (let i = 0; i < 20; i++) {
    await db.constraints.add({
      projectId: pid, label: `约束${i}`, abilityKeyword: '破钟', forbidKeyword: pick(['血祭', '献祭', '夺魂']),
      note: '', enabled: true, createdAt: Date.now(), updatedAt: Date.now(),
    } as ConstraintRow)
  }
  for (let i = 0; i < 20; i++) {
    await db.numericFacts.add({
      projectId: pid, name: pick(['大军', '灵石', '弟子', '城民']), value: 100000 + i, unit: pick(['人', '枚', '名']),
      note: '', createdAt: Date.now(), updatedAt: Date.now(),
    } as NumericFactRow)
  }

  // 正常文本 50 段（用于误报率）
  const normal: string[] = []
  for (let i = 0; i < 50; i++) normal.push(S1[i % S1.length] + S1[(i + 1) % S1.length])

  const constraints = (await db.constraints.where('projectId').equals(pid).toArray()) as ConstraintRow[]
  const facts = (await db.numericFacts.where('projectId').equals(pid).toArray()) as NumericFactRow[]

  const rows: string[] = []
  for (const n of [300, 1000, 2000]) {
    const batch: ChapterRow[] = []
    for (let i = 1; i <= n; i++) {
      // 每 50 章埋一处命中（约束越界 + 数值冲突），其余为正常文本
      const inject = i % 50 === 0 ? '他解开封印，以血祭唤醒破钟，大军来了十万。' : undefined
      batch.push({
        projectId: pid, index: i, title: `第${i}章`, goal: '', conflict: '', hookType: '悬念', pleasureType: '打脸',
        characterIds: [chars[i % 30].id!], wordTarget: 2000, content: content(2000, inject), status: 'draft',
        storyDay: i, createdAt: Date.now(), updatedAt: Date.now(),
      })
    }
    await db.chapters.clear()
    const t0 = performance.now()
    await db.chapters.bulkAdd(batch)
    const seedMs = performance.now() - t0

    const all = await db.chapters.where('projectId').equals(pid).toArray()
    const t1 = performance.now()
    const issues = runChecks({ chapters: all, characters: chars, constraints, numericFacts: facts, config: DEFAULT_CHECKS })
    const ms = performance.now() - t1

    // 误报：只用正常文本的章节
    const clean = batch.filter((c) => !(c.content ?? '').includes('血祭'))
    const t2 = performance.now()
    const cleanIssues = runChecks({ chapters: clean, characters: chars, constraints, numericFacts: facts, config: DEFAULT_CHECKS })
    const cleanMs = performance.now() - t2

    rows.push(`n=${n} seed=${Math.round(seedMs)}ms checks=${Math.round(ms)}ms issues=${issues.length} cleanChecks=${Math.round(cleanMs)}ms cleanIssues=${cleanIssues.length} normalParas=50`)
    console.log(rows[rows.length - 1])
    // 分类型计数
    const byType: Record<string, number> = {}
    for (const i of issues) byType[i.type] = (byType[i.type] ?? 0) + 1
    console.log(`  byType=${JSON.stringify(byType)}`)
  }

  // 中文数字解析抽查
  console.log(`cn: 十万=${cnToNumber('十万')} 二百=${cnToNumber('二百')} 十二=${cnToNumber('十二')} 一千=${cnToNumber('一千')}`)
  console.log('@@END@@')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
