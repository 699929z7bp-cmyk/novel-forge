import 'fake-indexeddb/auto'
import { db } from '../../src/db/db'
import { installOutboxHooks } from '../../src/lib/outbox'
import { linkProject, pullProject, pushProject, writeSettings } from '../../src/lib/sync'

const BASE = process.env.SYNC_BASE ?? 'http://localhost:8787'
const mem = new Map<string, string>()
const shim = {
  get length() { return mem.size }, clear: () => mem.clear(),
  getItem: (k: string) => mem.get(k) ?? null, key: (i: number) => [...mem.keys()][i] ?? null,
  removeItem: (k: string) => void mem.delete(k), setItem: (k: string, v: string) => void mem.set(k, String(v)),
}
Object.defineProperty(globalThis, 'localStorage', { value: shim, writable: true })
Object.defineProperty(globalThis, 'sessionStorage', { value: shim, writable: true })

const email = `dev${Date.now()}@test.local`
const codeRes = await (await fetch(BASE + '/auth/code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) })).json()
const verRes = await (await fetch(BASE + '/auth/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, code: codeRes.code }) })).json()
console.log('登录:', verRes.token ? 'ok' : JSON.stringify(verRes))
writeSettings({ baseUrl: BASE, token: verRes.token })

installOutboxHooks()
const projectId = await db.projects.add({ title: '真机同步测试书', genreGroup: '玄幻', subGenres: ['东方玄幻'], tags: ['升级'], pitch: 'p', channel: '男频', targetWords: 1000000, chapterWords: 3000, dailyWords: 6000, stockWords: 0, startDate: '2026-12-01', createdAt: Date.now(), updatedAt: Date.now() })
const chIds = []
for (let i = 1; i <= 3; i++) {
  chIds.push(await db.chapters.add({ projectId, index: i, title: `第${i}章`, goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 3000, content: '正文'.repeat(50), status: 'draft', createdAt: Date.now(), updatedAt: Date.now() }))
}

const link = await linkProject(projectId)
console.log('登记项目:', JSON.stringify(link))
const pushed = await pushProject(projectId)
console.log('推送:', JSON.stringify(pushed), '剩余队列:', await db.outbox.count())
const pulled = await pullProject(projectId)
console.log('拉取:', JSON.stringify(pulled), '剩余队列:', await db.outbox.count(), '本地章节:', await db.chapters.count())

// 另一台设备改同一章：直接打服务端，模拟 B 端
const ch = await db.chapters.get(chIds[0])
const otherRes = await fetch(BASE + '/sync/push', {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: 'Bearer ' + verRes.token },
  body: JSON.stringify({ projectGid: link.gid, ops: [{ opId: 'other-device-' + Date.now(), tbl: 'chapters', gid: ch.gid, op: 'upsert', payload: { ...ch, id: undefined, title: 'B 端改的标题', __updatedAt: Date.now() } }] }),
})
console.log('B 端推送:', otherRes.status, JSON.stringify(await otherRes.json()))

const after = await pullProject(projectId)
const local = await db.chapters.get(chIds[0])
console.log('再拉取:', JSON.stringify(after), '| 本地标题变成:', local.title, '| 队列:', await db.outbox.count())
console.log('本地 id 保住:', local.id === chIds[0], '| 全部章节:', JSON.stringify((await db.chapters.toArray()).map((c) => `${c.index}:${c.title}`)))
