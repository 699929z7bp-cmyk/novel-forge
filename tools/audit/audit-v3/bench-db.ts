/**
 * 独立审查 v3：数据层压测（Node + fake-indexeddb）。
 * fake-indexeddb 是纯内存实现，没有磁盘 fsync；这里的耗时是下限。
 */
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
import { buildExport } from '../../../src/lib/export'
import { buildBackup, applyBackup, type BackupPayload } from '../../../src/lib/backup'
import { runChecks, DEFAULT_CHECKS } from '../../../src/lib/checks'
import { computeAlarms, DEFAULT_ALARMS } from '../../../src/lib/rules'
import { wordsOf } from '../../../src/lib/stats'
import type { ChapterRow, Project, VolumeRow, CharacterRow, ForeshadowRow, TermRow, OpsDailyRow, RetentionRow } from '../../../src/db/types'

let seed = 20261208
const rnd = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff
  return seed / 0x7fffffff
}
const pickOne = <T,>(arr: T[]) => arr[Math.floor(rnd() * arr.length)]

const SUBJ = ['他', '她', '少年', '老者', '那道身影', '黑衣人', '掌门', '守卫']
const VERB = ['抬起手', '转身', '低声说', '沉默片刻', '向前一步', '握紧了刀', '抬眼看向远方']
const OBJ = ['那口破钟', '远处的山门', '手中的玉简', '染血的石阶', '天边的雷云', '案上的茶']
const TAIL = ['空气忽然安静下来。', '没有人再说话。', '风从门缝里灌进来。', '光落在他脸上。', '']

function makeContent(words: number): string {
  const out: string[] = []
  let n = 0
  while (n < words) {
    const line = `${pickOne(SUBJ)}${pickOne(VERB)}，${pickOne(OBJ)}${pickOne(TAIL)}`
    out.push(line)
    n += line.length
    if (out.length % 6 === 0) out.push('\n')
  }
  return out.join('')
}

function makeProject(title: string): Project {
  const t = Date.now()
  return {
    title,
    genreGroup: '玄幻',
    subGenres: ['东方玄幻'],
    tags: ['升级', '系统', '群像'],
    topicLine: '废柴靠一口破钟翻身',
    pitch: '落魄少年靠一口破钟翻身',
    channel: '男频',
    targetWords: 4000000,
    chapterWords: 2000,
    dailyWords: 6000,
    stockWords: 0,
    startDate: '2026-01-01',
    verdict: 'doing',
    restDays: 1,
    createdAt: t,
    updatedAt: t,
  }
}

function makeChapter(projectId: number, index: number, words: number, charIds: number[]): ChapterRow {
  const t = Date.now()
  return {
    projectId,
    index,
    title: `第${index}章 试炼`,
    goal: `第${index}章目标`,
    conflict: index % 7 === 0 ? '' : '与对手冲突',
    hookType: index % 5 === 0 ? '' : pickOne(['悬念', '反转', '危机']),
    pleasureType: index % 3 === 0 ? '' : pickOne(['打脸', '升级', '获得']),
    characterIds: index % 4 === 0 ? [] : [charIds[index % charIds.length]],
    wordTarget: 2000,
    content: makeContent(words),
    status: index % 10 === 0 ? 'draft' : 'done',
    storyDay: index,
    writtenAt: t,
    createdAt: t,
    updatedAt: t,
  }
}

const ms = async <T,>(fn: () => Promise<T> | T): Promise<[T, number]> => {
  const t0 = performance.now()
  const v = await fn()
  return [v, performance.now() - t0]
}

async function resetDb() {
  await db.close()
  await db.delete()
  await db.open()
}

interface Row { name: string; value: number | string }

async function seedBook(chapters: number, chapterWords: number, title: string) {
  const proj = makeProject(title)
  const projectId = (await db.projects.add(proj)) as number

  const charIds: number[] = []
  for (let i = 0; i < 30; i++) {
    charIds.push(
      (await db.characters.add({
        projectId, name: `人物${i + 1}`, aliases: i % 5 === 0 ? [`老${i}`] : [], role: pickOne(['主角', '对手', '导师', '同伴']),
        want: '要活下去', obstacle: '天赋不够', relationCurve: '先敌后友', firstChapter: i + 1,
        createdAt: Date.now(), updatedAt: Date.now(),
      })) as number,
    )
  }
  for (let i = 0; i < 60; i++) {
    await db.relations.add({
      projectId, fromId: charIds[i % 30], toId: charIds[(i * 7 + 3) % 30], type: pickOne(['师徒', '宿敌', '血亲']),
      sinceChapter: i + 1, note: '', createdAt: Date.now(), updatedAt: Date.now(),
    } as RelationRow)
  }
  for (let i = 0; i < 50; i++) {
    await db.foreshadows.add({
      projectId, plantChapter: i + 1, content: `伏笔${i + 1}：破钟的秘密`, planChapter: 60 + i * 7,
      resolved: i % 6 === 0, note: '', createdAt: Date.now(), updatedAt: Date.now(),
    } as ForeshadowRow)
  }
  for (let i = 0; i < 80; i++) {
    await db.terms.add({
      projectId, name: `名词${i + 1}`, type: '功法', definition: '设定说明', firstChapter: i + 1,
      createdAt: Date.now(), updatedAt: Date.now(),
    } as TermRow)
  }

  const vCount = chapters >= 1000 ? 5 : 3
  for (let v = 0; v < vCount; v++) {
    const from = Math.floor((chapters / vCount) * v) + 1
    const to = Math.floor((chapters / vCount) * (v + 1))
    await db.volumes.add({
      projectId, index: v + 1, title: `第${v + 1}卷`, goal: '目标', conflict: '冲突', climax: '高潮', hook: '钩子',
      fromChapter: from, toChapter: to, createdAt: Date.now(), updatedAt: Date.now(),
    } as VolumeRow)
  }

  const [, seedMs] = await ms(async () => {
    const batch: ChapterRow[] = []
    for (let i = 1; i <= chapters; i++) batch.push(makeChapter(projectId, i, chapterWords, charIds))
    await db.chapters.bulkAdd(batch)
  })

  for (let d = 0; d < 180; d++) {
    await db.opsDaily.add({
      projectId, date: `2026-${String(1 + Math.floor(d / 30)).padStart(2, '0')}-${String((d % 30) + 1).padStart(2, '0')}`,
      words: 4000 + d, reads: 1000 + d, favorites: 20, income: 100, note: '',
      createdAt: Date.now(), updatedAt: Date.now(),
    } as OpsDailyRow)
  }
  for (let i = 0; i < 2000; i++) {
    await db.retention.add({
      projectId, chapterNo: i + 1, reads: 3000 - (i % 50) * 20, note: '',
      createdAt: Date.now(), updatedAt: Date.now(),
    } as RetentionRow)
  }

  return { projectId, project: proj, seedMs }
}

async function measureOne(label: string, chapters: number, chapterWords: number) {
  await resetDb()
  const { projectId, project, seedMs } = await seedBook(chapters, chapterWords, label)
  const rows: Row[] = [{ name: '造数 bulkAdd ms', value: Math.round(seedMs) }]

  const [all, openMs] = await ms(() => db.chapters.where('projectId').equals(projectId).toArray())
  rows.push({ name: '全量章节读取 ms', value: Math.round(openMs) })
  rows.push({ name: '章节数', value: all.length })
  rows.push({ name: '正文字符数(万)', value: +(wordsOf(all) / 10000).toFixed(1) })

  const [, wordsMs] = await ms(() => wordsOf(all))
  rows.push({ name: '全书字数统计 ms', value: Math.round(wordsMs) })

  const [allText, joinMs] = await ms(() => all.map((c) => c.content).filter(Boolean).join('\n'))
  rows.push({ name: '全书拼接 ms', value: Math.round(joinMs) })
  rows.push({ name: '拼接后字符数(万)', value: +(allText.length / 10000).toFixed(1) })

  for (const fmt of ['txt', 'docx', 'epub'] as const) {
    const [file, t] = await ms(() => buildExport(project, all, fmt))
    rows.push({ name: `导出 ${fmt} ms`, value: Math.round(t) })
    rows.push({ name: `导出 ${fmt} MB`, value: +(file.bytes.length / 1024 / 1024).toFixed(2) })
  }

  const [payload, backupMs] = await ms(() => buildBackup())
  const [, stringifyMs] = await ms(() => JSON.stringify(payload, null, 2))
  rows.push({ name: '备份序列化 ms', value: Math.round(backupMs + stringifyMs) })
  const json = JSON.stringify(payload, null, 2)
  rows.push({ name: '备份 JSON MB', value: +(json.length / 1024 / 1024).toFixed(2) })

  const [, restoreMs] = await ms(async () => {
    await db.chapters.clear()
    return applyBackup(payload as BackupPayload)
  })
  rows.push({ name: '恢复(整库覆盖) ms', value: Math.round(restoreMs) })
  rows.push({ name: '恢复后章数', value: await db.chapters.count() })

  const chars = (await db.characters.where('projectId').equals(projectId).toArray()) as CharacterRow[]
  const constraints = await db.constraints.where('projectId').equals(projectId).toArray()
  const facts = await db.numericFacts.where('projectId').equals(projectId).toArray()
  const fresh = await db.chapters.where('projectId').equals(projectId).toArray()
  const [issues, checksMs] = await ms(() => runChecks({ chapters: fresh, characters: chars, constraints, numericFacts: facts, config: DEFAULT_CHECKS }))
  rows.push({ name: '四类校验全量 ms', value: Math.round(checksMs) })
  rows.push({ name: '校验命中条数', value: issues.length })

  const [alarms, alarmMs] = await ms(() => computeAlarms(fresh, chars, DEFAULT_ALARMS))
  rows.push({ name: '细纲报警 ms', value: Math.round(alarmMs) })
  rows.push({ name: '报警条数', value: alarms.length })

  const target = fresh[Math.floor(fresh.length / 2)]
  const [, saveMs] = await ms(() => db.chapters.update(target.id!, { content: target.content + '新加一句。', updatedAt: Date.now() }))
  rows.push({ name: '单章落库 ms', value: +saveMs.toFixed(1) })

  const [palette, paletteMs] = await ms(() => {
    const sorted = [...fresh].sort((a, b) => a.index - b.index)
    const out: string[] = []
    for (const c of sorted) {
      const hay = `${c.title} 第${c.index}章`
      if (!hay.includes('章')) continue
      if (out.length >= 30) break
      out.push(c.title)
    }
    return out
  })
  rows.push({ name: 'CtrlK 全量读+首30 ms', value: Math.round(paletteMs) })
  rows.push({ name: 'CtrlK 首条数', value: palette.length })

  return rows
}

async function measureFive() {
  await resetDb()
  const ids: number[] = []
  for (let i = 0; i < 5; i++) {
    const { projectId } = await seedBook(500, 2000, `书${i + 1}`)
    ids.push(projectId)
  }
  const rows: Row[] = [{ name: '书数', value: 5 }, { name: '每本章数', value: 500 }]
  const [, listMs] = await ms(() => db.projects.toArray())
  rows.push({ name: '项目库列表(仅项目行) ms', value: Math.round(listMs) })
  const [, switchMs] = await ms(() => db.chapters.where('projectId').equals(ids[4]).toArray())
  rows.push({ name: '切第5本(读全量) ms', value: Math.round(switchMs) })
  const all = await db.chapters.toArray()
  rows.push({ name: '总字符数(万)', value: +(wordsOf(all) / 10000).toFixed(1) })
  const [payload] = await ms(() => buildBackup())
  const json = JSON.stringify(payload)
  rows.push({ name: '5本备份 MB', value: +(json.length / 1024 / 1024).toFixed(2) })
  const p = (await db.projects.toArray())[2]
  const chs = all.filter((c) => c.projectId === p.id)
  for (const fmt of ['txt', 'docx', 'epub'] as const) {
    const [file, t] = await ms(() => buildExport(p, chs, fmt))
    rows.push({ name: `单本500章导出 ${fmt} ms`, value: Math.round(t) })
    rows.push({ name: `单本500章导出 ${fmt} MB`, value: +(file.bytes.length / 1024 / 1024).toFixed(2) })
  }
  return rows
}

async function measureLongChapter() {
  await resetDb()
  const { projectId } = await seedBook(10, 10000, '长章')
  const rows: Row[] = []
  const ch = (await db.chapters.where('projectId').equals(projectId).toArray())[1]
  rows.push({ name: '单章字符数', value: ch.content.length })
  const big = ch.content + makeContent(1000)
  const [, saveMs] = await ms(() => db.chapters.update(ch.id!, { content: big, updatedAt: Date.now() }))
  rows.push({ name: '1万字章节落库 ms', value: +saveMs.toFixed(1) })
  const [, countMs] = await ms(() => wordsOf([{ content: big }]))
  rows.push({ name: '1万字 countWords ms', value: +countMs.toFixed(1) })
  return rows
}

const out: Record<string, Row[]> = {}
const matrix: Array<[string, number, number]> = [
  ['1本x10章(基线)', 10, 2000],
  ['1本x300章', 300, 2000],
  ['1本x1000章', 1000, 2000],
  ['1本x2000章', 2000, 2000],
]
for (const [label, n, w] of matrix) {
  out[label] = await measureOne(label, n, w)
  console.log(`done ${label}`)
}
out['5本x500章'] = await measureFive()
console.log('done 5本x500章')
out['1本x10章-1万字长章'] = await measureLongChapter()
console.log('done 长章')

console.log('@@JSON@@')
console.log(JSON.stringify({ at: new Date().toISOString(), out }))
