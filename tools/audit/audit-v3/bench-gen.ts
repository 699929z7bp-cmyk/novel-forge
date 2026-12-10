/** 生成审查用备份夹具：直接调应用自己的 buildBackup，保证格式与线上一致 */
import 'fake-indexeddb/auto'
import { writeFileSync, mkdirSync } from 'node:fs'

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
import { buildBackup } from '../../../src/lib/backup'
import { newGid } from '../../../src/db/gid'
import type { ChapterRow } from '../../../src/db/types'

const OUT = process.argv[2] || 'tools/audit/audit-v3/fixtures'
mkdirSync(OUT, { recursive: true })

let seed = 4242
const rnd = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff
  return seed / 0x7fffffff
}
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]
const S = ['他抬起手，那口破钟忽然响了一声。', '风从门缝里灌进来，没有人再说话。', '少年转身，看向远处的山门。', '掌门沉默片刻，把玉简放在案上。', '雷云压下来，石阶上全是水。']
function content(words: number): string {
  const out: string[] = []
  let n = 0
  while (n < words) {
    const l = pick(S)
    out.push(l)
    n += l.length
    if (out.length % 6 === 0) out.push('\n')
  }
  return out.join('')
}

async function reset() {
  await db.close()
  await db.delete()
  await db.open()
}

async function addBook(title: string, chapters: number, chapterWords: number, longChapterAt?: number) {
  const t = Date.now()
  const pid = (await db.projects.add({
    gid: newGid(), title, genreGroup: '玄幻', subGenres: ['东方玄幻'], tags: ['升级', '系统', '群像'],
    topicLine: '废柴靠一口破钟翻身', pitch: '落魄少年靠一口破钟翻身', channel: '男频',
    targetWords: chapters * chapterWords, chapterWords, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01',
    verdict: 'doing', restDays: 1, createdAt: t, updatedAt: t,
  })) as number

  const charIds: number[] = []
  for (let i = 0; i < 30; i++) {
    charIds.push((await db.characters.add({
      gid: newGid(), projectId: pid, name: `人物${i + 1}`, aliases: i % 5 === 0 ? [`老${i}`] : [],
      role: pick(['主角', '对手', '导师', '同伴']), want: '活下去', obstacle: '天赋不够', relationCurve: '先敌后友',
      firstChapter: i + 1, createdAt: t, updatedAt: t,
    })) as number)
  }
  for (let i = 0; i < 60; i++) {
    await db.relations.add({
      gid: newGid(), projectId: pid, fromId: charIds[i % 30], toId: charIds[(i * 7 + 3) % 30],
      type: pick(['师徒', '宿敌', '血亲']), sinceChapter: i + 1, note: '', createdAt: t, updatedAt: t,
    })
  }
  for (let i = 0; i < 50; i++) {
    await db.foreshadows.add({
      gid: newGid(), projectId: pid, plantChapter: i + 1, content: `伏笔${i + 1}：破钟的秘密`,
      planChapter: 60 + i * 7, resolved: i % 6 === 0, note: '', createdAt: t, updatedAt: t,
    })
  }
  for (let i = 0; i < 80; i++) {
    await db.terms.add({
      gid: newGid(), projectId: pid, name: `名词${i + 1}`, type: '功法', definition: '设定说明',
      firstChapter: i + 1, createdAt: t, updatedAt: t,
    })
  }
  const vCount = chapters >= 1000 ? 5 : 3
  for (let v = 0; v < vCount; v++) {
    await db.volumes.add({
      gid: newGid(), projectId: pid, index: v + 1, title: `第${v + 1}卷`, goal: '目标', conflict: '冲突',
      climax: '高潮', hook: '钩子', fromChapter: Math.floor((chapters / vCount) * v) + 1,
      toChapter: Math.floor((chapters / vCount) * (v + 1)), createdAt: t, updatedAt: t,
    })
  }
  const batch: ChapterRow[] = []
  for (let i = 1; i <= chapters; i++) {
    batch.push({
      gid: newGid(), projectId: pid, index: i, title: `第${i}章 试炼`, goal: `第${i}章目标`,
      conflict: i % 7 === 0 ? '' : '与对手冲突',
      hookType: i % 5 === 0 ? '' : pick(['悬念', '反转', '危机']),
      pleasureType: i % 3 === 0 ? '' : pick(['打脸', '升级', '获得']),
      characterIds: i % 4 === 0 ? [] : [charIds[i % 30]],
      wordTarget: chapterWords, content: content(i === longChapterAt ? 10000 : chapterWords),
      status: i % 10 === 0 ? 'draft' : 'done', storyDay: i, writtenAt: t, createdAt: t, updatedAt: t,
    })
  }
  await db.chapters.bulkAdd(batch)
  for (let d = 0; d < 180; d++) {
    await db.opsDaily.add({
      gid: newGid(), projectId: pid, date: `2026-${String(1 + Math.floor(d / 30)).padStart(2, '0')}-${String((d % 30) + 1).padStart(2, '0')}`,
      words: 4000 + d, reads: 1000 + d, favorites: 20, income: 100, note: '', createdAt: t, updatedAt: t,
    })
  }
  for (let i = 0; i < 2000; i++) {
    await db.retention.add({
      gid: newGid(), projectId: pid, chapterNo: i + 1, reads: 3000 - (i % 50) * 20, note: '',
      createdAt: t, updatedAt: t,
    })
  }
  return pid
}

async function save(name: string) {
  const payload = await buildBackup()
  const json = JSON.stringify(payload)
  writeFileSync(`${OUT}/${name}`, json, 'utf8')
  console.log(`${name}: ${(Buffer.byteLength(json) / 1024 / 1024).toFixed(1)}MB rows=${payload.data.chapters.length}`)
}

await reset()
await addBook('审查-2000章', 2000, 2000, 1000)
await save('book-2000.json')

await reset()
for (let i = 0; i < 5; i++) await addBook(`审查-书${i + 1}-500章`, 500, 2000, i === 0 ? 7 : undefined)
await save('books-5x500.json')

await reset()
await addBook('审查-基线-10章', 10, 2000)
await save('book-10.json')
console.log('@@END@@')
