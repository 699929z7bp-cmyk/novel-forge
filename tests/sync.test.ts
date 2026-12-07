import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { installOutboxHooks } from '../src/lib/outbox'
import { clearSettings, linkProject, pullProject, pushProject, writeSettings } from '../src/lib/sync'
import { makeChapter, makeProject } from './support'

/** 内存版服务端：只实现被适配器用到的那几条语义（rev 递增、按 gid 存 payload、墓碑） */
const server = {
  rev: 0,
  rows: new Map<string, { tbl: string; gid: string; payload: unknown; rev: number; deleted_at: string | null }>(),
  projects: new Map<string, string>(),
  applied: new Set<string>(),
  calls: [] as string[],
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input))
  const path = url.pathname
  const body = init?.body ? JSON.parse(String(init.body)) : {}
  server.calls.push(`${init?.method ?? 'GET'} ${path}`)

  if (path === '/projects' && init?.method === 'POST') {
    if (server.projects.has(body.gid)) return json({ error: '这个项目已经在线上了', code: 'taken' }, 409)
    server.projects.set(body.gid, body.title)
    return json({ gid: body.gid, title: body.title, rev: 0 })
  }
  if (path === '/sync/push') {
    let last = server.rev
    for (const op of body.ops) {
      const key = `${op.tbl}\u0000${op.gid}`
      if (server.applied.has(op.opId)) continue
      server.applied.add(op.opId)
      server.rev += 1
      last = server.rev
      const prev = server.rows.get(key)
      server.rows.set(key, {
        tbl: op.tbl,
        gid: op.gid,
        payload: op.op === 'delete' ? {} : { ...(op.payload ?? {}) },
        rev: server.rev,
        deleted_at: op.op === 'delete' ? new Date().toISOString() : null,
      })
      void prev
    }
    return json({ rev: last, applied: body.ops.map((o: { opId: string }) => o.opId), merges: [] })
  }
  if (path === '/sync/pull') {
    const since = Number(url.searchParams.get('since') ?? 0)
    const rows = [...server.rows.values()].filter((r) => r.rev > since).sort((a, b) => a.rev - b.rev)
    return json({ rev: server.rev, rows })
  }
  return json({ error: 'not found' }, 404)
}) as typeof fetch

// node 里没有 sessionStorage，sync 的 token 走内存兜底，这里补一个最简实现
if (typeof globalThis.sessionStorage === 'undefined') {
  const mem = new Map<string, string>()
  Object.defineProperty(globalThis, 'sessionStorage', {
    value: {
      get length() { return mem.size },
      clear: () => mem.clear(),
      getItem: (k: string) => mem.get(k) ?? null,
      key: (i: number) => [...mem.keys()][i] ?? null,
      removeItem: (k: string) => void mem.delete(k),
      setItem: (k: string, v: string) => void mem.set(k, String(v)),
    },
    writable: true,
  })
}

installOutboxHooks()
writeSettings({ baseUrl: 'http://sync.test', token: 'tok-1' })

test('登记项目：带上本地 gid，服务端按这个 gid 建', async () => {
  const projectId = (await db.projects.add(makeProject({ title: '同步测试书' }))) as number
  const before = (await db.projects.get(projectId))!.gid
  assert.ok(before, 'v10 之后项目一落库就有 gid')
  const r = await linkProject(projectId)
  assert.equal(r.gid, before)
  assert.equal(r.created, true)
  assert.equal(server.projects.get(before!), '同步测试书')
  // 再登记一次 → 409 → 视作已在云上，不报错
  const again = await linkProject(projectId)
  assert.equal(again.created, false)
})

test('推送：本地 id 不出门，推完清空队列', async () => {
  const projectId = (await db.projects.toCollection().first())!.id!
  await db.chapters.add(makeChapter(projectId, { index: 1, title: '第一章', content: '正文' }))
  const r = await pushProject(projectId)
  assert.ok(r.pushed >= 2, `至少推项目+章节，实际 ${r.pushed}`)
  assert.equal(await db.outbox.count(), 0, '推完队列必须清空')

  const pushed = [...server.rows.values()].find((x) => x.tbl === 'chapters')
  assert.ok(pushed, '章节必须在服务端')
  const payload = pushed!.payload as Record<string, unknown>
  assert.equal(payload.id, undefined, '本地 id 不许推上去')
  assert.ok(String(payload.gid).length === 36)
  assert.ok(typeof payload.__updatedAt === 'number', '__updatedAt 要带上，服务端拿它兜底比新旧')

  // 没有新改动时再推，一个 op 都不该发
  const empty = await pushProject(projectId)
  assert.equal(empty.pushed, 0)
})

test('拉取：应用远端改动，且不许把自己再喂回队列', async () => {
  const projectId = (await db.projects.toCollection().first())!.id!
  const ch = (await db.chapters.toCollection().first())!
  // 模拟另一台设备改了同一个 gid
  server.rev += 1
  server.rows.set(`chapters\u0000${ch.gid}`, {
    tbl: 'chapters',
    gid: ch.gid!,
    payload: { ...ch, id: undefined, title: '另一台改的标题', goal: '另一台补的细纲' },
    rev: server.rev,
    deleted_at: null,
  })
  const r = await pullProject(projectId)
  assert.ok(r.applied >= 1)
  const after = (await db.chapters.get(ch.id!))!
  assert.equal(after.title, '另一台改的标题')
  assert.equal(after.id, ch.id, '本地 id 必须保住，不能被远端顶掉')
  assert.equal(await db.outbox.count(), 0, '拉下来的写入不能入队（否则会自激）')
})

test('拉取：远端墓碑 → 本地删掉，并计数', async () => {
  const projectId = (await db.projects.toCollection().first())!.id!
  const ch = (await db.chapters.toCollection().first())!
  server.rev += 1
  server.rows.set(`chapters\u0000${ch.gid}`, {
    tbl: 'chapters',
    gid: ch.gid!,
    payload: {},
    rev: server.rev,
    deleted_at: new Date().toISOString(),
  })
  const r = await pullProject(projectId)
  assert.equal(r.removed, 1)
  assert.equal(await db.chapters.count(), 0)
  assert.equal(await db.outbox.count(), 0)
})

test('同步水位：拉完 lastRev 前进，再拉不会重复应用', async () => {
  const projectId = (await db.projects.toCollection().first())!.id!
  const meta = await db.syncMeta.get(projectId)
  assert.ok(meta && meta.lastRev === server.rev, `lastRev=${meta?.lastRev} 应为 ${server.rev}`)
  const again = await pullProject(projectId)
  assert.equal(again.applied, 0)
})

test('没登录时给一句人话，不是崩溃', async () => {
  clearSettings()
  const projectId = (await db.projects.toCollection().first())!.id!
  await assert.rejects(() => pushProject(projectId), /还没登录同步账号/)
  writeSettings({ baseUrl: 'http://sync.test', token: 'tok-1' })
})



