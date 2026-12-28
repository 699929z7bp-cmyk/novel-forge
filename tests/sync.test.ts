import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../src/db/db'
import { flushOutbox, installOutboxHooks } from '../src/lib/outbox'
import { acceptInvite, clearSettings, createInvite, linkProject, listRemoteProjects, pullProject, pushProject, readSettings, register, restoreAll, signin, writeSettings } from '../src/lib/sync'
import { makeChapter, makeProject } from './support'

/** 内存版服务端：只实现被适配器用到的那几条语义（rev 递增、按 gid 存 payload、墓碑） */
const server = {
  rev: 0,
  rows: new Map<string, { tbl: string; gid: string; payload: unknown; rev: number; deleted_at: string | null }>(),
  projects: new Map<string, string>(),
  applied: new Set<string>(),
  calls: [] as string[],
  /** 墓碑：key = tbl\0gid，value = 删除时刻 + 项目，push 时拿来挡旧稿 */
  tombs: new Map<string, { at: number; projectGid: string }>(),
  /** 测试用：让某一本在 nf_pull 时失败，验证逐本兜底 */
  failPullGid: undefined as string | undefined,
}

/** 「别人的书」的 gid：加入协作那条用例里的目标 */
const JOIN_GID = '11111111-2222-3333-4444-555555555555'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** 云端网关的 RPC 前缀：适配器现在只打这一种地址 */
const RPC = '/v1/rdb/rest/rpc/'

/** 内存版「云端」：模拟 public schema 里的那批 nf_* 函数（rev 递增、按 gid 存 payload、墓碑、幂等） */
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input))
  const path = url.pathname
  const body = init?.body ? JSON.parse(String(init.body)) : {}
  server.calls.push(`${init?.method ?? 'GET'} ${path}`)
  const fn = path.startsWith(RPC) ? path.slice(RPC.length) : ''

  if (fn === 'nf_register' || fn === 'nf_signin') {
    if (!body.p_username || !body.p_hash) return json({ code: 'DATABASE_22023', message: 'bad username' }, 403)
    return json({ token: 'tok-1', user: { id: 'u-1', username: body.p_username } })
  }
  if (fn === 'nf_signout') return json({ ok: true })
  if (fn === 'nf_project_create') {
    if (server.projects.has(body.p_gid)) return json({ code: 'DATABASE_23505', message: 'taken' }, 409)
    server.projects.set(body.p_gid, body.p_title)
    return json({ gid: body.p_gid, title: body.p_title })
  }
  if (fn === 'nf_push') {
    let last = server.rev
    const blocked: Array<{ opId: string; at: number }> = []
    for (const op of body.p_ops ?? []) {
      const key = `${op.tbl}\u0000${op.gid}`
      if (server.applied.has(op.opId)) continue
      if (op.op === 'delete') {
        const at = Number((op.payload as { __updatedAt?: number } | undefined)?.__updatedAt ?? Date.now())
        const prevTomb = server.tombs.get(key)
        server.tombs.set(key, { at: Math.max(at, prevTomb?.at ?? 0), projectGid: body.p_gid })
      } else {
        const tomb = server.tombs.get(key)
        const at = Number((op.payload as { __updatedAt?: number } | undefined)?.__updatedAt ?? 0)
        // 墓碑更新或一样新 → 这行早就删了，旧稿不许复活
        if (tomb && tomb.at >= at) {
          blocked.push({ opId: op.opId, at: tomb.at })
          continue
        }
      }
      server.applied.add(op.opId)
      server.rev += 1
      last = server.rev
      server.rows.set(key, {
        tbl: op.tbl,
        gid: op.gid,
        projectGid: body.p_gid,
        payload: op.op === 'delete' ? {} : { ...(op.payload ?? {}) },
        rev: server.rev,
        deleted_at: op.op === 'delete' ? new Date().toISOString() : null,
      })
    }
    return json({
      rev: last,
      applied: (body.p_ops ?? []).map((o: { opId: string }) => o.opId),
      merges: [],
      blocked,
    })
  }
  if (fn === 'nf_projects') {
    const projects = [...server.projects.entries()].map(([gid, title]) => ({ gid, title, rev: server.rev, role: 'owner' }))
    return json({ projects })
  }
  if (fn === 'nf_invite') return json({ code: 'ABCD1234', role: body.p_role })
  if (fn === 'nf_join') {
    if (String(body.p_code ?? '').toUpperCase() !== 'JOINME') return json({ code: 'DATABASE_22023', message: '邀请码无效或已过期' }, 403)
    return json({ gid: JOIN_GID, title: '别人的书', role: 'editor' })
  }
  if (fn === 'nf_pull') {
    const since = Number(body.p_since ?? 0)
    const want = String(body.p_gid ?? '')
    if (server.failPullGid && want === server.failPullGid) {
      return json({ code: 'DATABASE_TEST', message: '模拟这本书拉取失败' }, 500)
    }
    const all = [...server.rows.values()]
      // 真实函数按项目过滤；这里对「带 projectGid 的行」照做，手工塞的行不带就照旧全给
      .filter((r) => !r.projectGid || r.projectGid === want)
      .filter((r) => r.rev > since)
      .sort((a, b) => a.rev - b.rev)
    // 也照真实函数那样截断 + 给 hasMore，分页逻辑才有得测
    const limit = Math.min(Number(body.p_lim ?? 500), 1000)
    const rows = all.slice(0, limit).map((r) => ({ ...r, deleted: !!r.deleted_at }))
    const tombs = [...server.tombs.entries()]
      .filter(([, v]) => !v.projectGid || v.projectGid === want)
      .map(([k, v]) => ({ tbl: k.split('\u0000')[0], gid: k.split('\u0000')[1], at: v.at }))
    return json({ rev: server.rev, rows, hasMore: all.length > rows.length, tombs })
  }
  return json({ code: 'NOT_FOUND', message: 'not found' }, 404)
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

test('拉取：云端比本地旧 → 不覆盖本地新稿', async () => {
  const projectId = (await db.projects.toCollection().first())!.id!
  const local = makeChapter(projectId, { index: 2, title: '本地新标题', content: '本地新正文' })
  const id = (await db.chapters.add(local)) as number
  const row = (await db.chapters.get(id))!
  await db.chapters.update(id, { updatedAt: Date.now() })
  server.rev += 1
  server.rows.set(`chapters\u0000${row.gid}`, {
    tbl: 'chapters',
    gid: row.gid!,
    payload: { ...row, title: '云端旧标题', content: '云端旧正文', __updatedAt: 1000 },
    rev: server.rev,
    deleted_at: null,
  })
  const r = await pullProject(projectId)
  assert.ok(r.skipped >= 1, `应跳过至少 1 行，实际 ${r.skipped}`)
  const after = (await db.chapters.get(id))!
  assert.equal(after.title, '本地新标题')
  assert.equal(after.content, '本地新正文')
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

test('生成邀请码：走 /projects/:gid/invite，回显 7 天有效', async () => {
  const p = (await db.projects.toCollection().first())!
  const r = await createInvite(p.gid!, 'editor')
  assert.equal(r.code, 'ABCD1234')
  assert.equal(r.expiresInDays, 7)
  assert.ok(server.calls.some((c) => c === `POST ${RPC}nf_invite`))
})

test('用邀请码加入：把别人的书拉成本地一本，不覆盖现有项目，也不入队', async () => {
  server.projects.set(JOIN_GID, '别人的书')
  server.rev += 1
  server.rows.set(`projects\u0000${JOIN_GID}`, {
    tbl: 'projects',
    gid: JOIN_GID,
    payload: {
      title: '别人的书',
      genreGroup: '男频',
      subGenres: ['都市'],
      tags: ['协作'],
      pitch: '别人写的卖点',
      channel: '男频免费',
      targetWords: 1000000,
      chapterWords: 3000,
      dailyWords: 6000,
      stockWords: 12,
      startDate: '2026-01-01',
      gid: JOIN_GID,
      updatedAt: 999,
    },
    rev: server.rev,
    deleted_at: null,
  })
  const before = await db.projects.count()
  const r = await acceptInvite(' joinme ')
  assert.equal(r.created, true, '本地没有这本书 → 要新建')
  assert.equal(r.title, '别人的书')
  assert.equal(r.role, 'editor')
  const p = await db.projects.get(r.projectId)
  assert.equal(p!.gid, JOIN_GID)
  assert.equal(p!.pitch, '别人写的卖点', '云端那份 payload 必须落到本地，不能留空壳')
  assert.equal(await db.projects.count(), before + 1, '只多一本，不许动原有项目')
  assert.equal(await db.outbox.count(), 0, '加入时建的占位行不能入队（否则会把空壳推上去）')
})

test('注册/登录：路径对、token 落地、用户名记住', async () => {
  clearSettings()
  const r = await register('penname', 'pw-123456')
  assert.equal(r.username, 'penname')
  assert.equal(readSettings()?.token, 'tok-1')
  assert.ok(server.calls.includes(`POST ${RPC}nf_register`), '注册要走 nf_register')
  const r2 = await signin('penname', 'pw-123456')
  assert.equal(r2.username, 'penname')
  assert.ok(server.calls.includes(`POST ${RPC}nf_signin`), '登录要走 nf_signin')
})

test('登录后把账号里的书全搬回本机：云端多的那本要落地', async () => {
  // 测试隔离：outbox 的写入先在内存里攒着（FLUSH_MS 后才落表），只清表等于漏掉缓冲。
  // 之前这条用例偶发失败（搬回来的书「入队」1 条），就是上一条用例的缓冲到这一步才 flush。
  await flushOutbox()
  await db.outbox.clear()
  const orphanGid = '99999999-8888-7777-6666-555555555555'
  server.projects.set(orphanGid, '只在云端的书')
  server.rev += 1
  server.rows.set(`projects\u0000${orphanGid}`, {
    tbl: 'projects',
    gid: orphanGid,
    projectGid: orphanGid,
    payload: { title: '只在云端的书', pitch: '云端写的卖点', gid: orphanGid, updatedAt: 500 },
    rev: server.rev,
    deleted_at: null,
  })
  const before = await db.projects.count()
  const r = await restoreAll()
  assert.ok(r.total >= 3, `云端至少 3 本，实际 ${r.total}`)
  assert.equal(r.created, 1, '只该新建那一本没落地过的')
  assert.equal(await db.projects.count(), before + 1, '本机只多一本')
  const p = await db.projects.where('gid').equals(orphanGid).first()
  assert.equal(p?.title, '只在云端的书')
  assert.equal(p?.pitch, '云端写的卖点', '内容要以云端为准，不能是空壳')
  assert.equal(await db.outbox.count(), 0, '搬回来不许入队')
})

test('restoreAll：一本拉失败不阻断后面的书，失败原因汇总给界面', async () => {
  const badGid = '77777777-8888-7777-6666-555555555555'
  const goodGid = '66666666-8888-7777-6666-555555555555'
  for (const [gid, title] of [[badGid, '坏书'], [goodGid, '好书']] as const) {
    server.projects.set(gid, title)
    server.rev += 1
    server.rows.set(`projects\u0000${gid}`, {
      tbl: 'projects',
      gid,
      projectGid: gid,
      payload: { title, pitch: `${title}的卖点`, gid, updatedAt: 600 },
      rev: server.rev,
      deleted_at: null,
    })
  }
  server.failPullGid = badGid // 坏书排在前，好书排在后
  try {
    const r = await restoreAll()
    const bad = r.failed.find((f) => f.gid === badGid)
    assert.ok(bad, '坏书要记进 failed，不能静默')
    assert.equal(bad.title, '坏书')
    assert.match(bad.reason, /模拟这本书拉取失败/)
    assert.ok(await db.projects.where('gid').equals(goodGid).first(), '后面的书必须落地')
    assert.ok(r.created >= 1, '好书要计入新建数')
  } finally {
    server.failPullGid = undefined
  }
})

test('记住登录：token 存在 localStorage，关掉浏览器也还在', () => {
  clearSettings()
  writeSettings({ baseUrl: 'http://sync.test', token: 'tok-remember' })
  assert.equal(localStorage.getItem('nf:sync-token'), 'tok-remember', 'token 要落本地，不是只存本次会话')
  assert.equal(sessionStorage.getItem('nf:sync-token'), null, '本地有了就别再往会话里塞一份')
  assert.equal(readSettings()?.token, 'tok-remember')
  clearSettings()
  assert.equal(readSettings(), null)
})

test('老版本只存在会话里的 token 还能认（升级不踢人）', () => {
  clearSettings()
  localStorage.setItem('nf:sync-url', 'http://sync.test')
  sessionStorage.setItem('nf:sync-token', 'tok-legacy')
  assert.equal(readSettings()?.token, 'tok-legacy')
  clearSettings()
})

test('token 过期（401）：清掉记住的登录，提示重新登', async () => {
  clearSettings()
  writeSettings({ baseUrl: 'http://sync.test', token: 'tok-expired' })
  const saved = globalThis.fetch
  globalThis.fetch = (async () => new Response(JSON.stringify({ error: 'token expired' }), { status: 401 })) as typeof fetch
  try {
    let msg = ''
    try {
      await listRemoteProjects()
    } catch (e) {
      msg = e instanceof Error ? e.message : ''
    }
    assert.ok(/登录已过期/.test(msg), `实际提示：${msg}`)
    assert.equal(readSettings(), null, '过期后不能还留着 token')
  } finally {
    globalThis.fetch = saved
  }
})

test('大书分页：1200 行一次拉完，不留半本', async () => {
  writeSettings({ baseUrl: 'http://sync.test', token: 'tok-1' })
  const gid = '77777777-6666-5555-4444-333333333333'
  const projectId = (await db.projects.add(makeProject({ title: '有一千两百章的书' }))) as number
  await db.projects.update(projectId, { gid })

  server.projects.set(gid, '有一千两百章的书')
  server.rev += 1
  server.rows.set(`projects\u0000${gid}`, {
    tbl: 'projects',
    gid,
    projectGid: gid,
    payload: { title: '有一千两百章的书', gid, updatedAt: 1 },
    rev: server.rev,
    deleted_at: null,
  })
  for (let i = 1; i <= 1200; i += 1) {
    const chGid = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
    server.rev += 1
    server.rows.set(`chapters\u0000${chGid}`, {
      tbl: 'chapters',
      gid: chGid,
      projectGid: gid,
      payload: { title: `第${i}章`, projectId, index: i, updatedAt: i },
      rev: server.rev,
      deleted_at: null,
    })
  }

  const r = await pullProject(projectId)
  assert.equal(r.pages, 3, `1201 行按 500 一页应是 3 页，实际 ${r.pages}`)
  assert.equal(r.truncated, false)
  assert.equal(await db.chapters.where('projectId').equals(projectId).count(), 1200, '一章都不能漏')
  const meta = await db.syncMeta.get(projectId)
  assert.equal(meta?.lastRev, server.rev, '游标要停在最后一行')

  const again = await pullProject(projectId)
  assert.equal(again.applied, 0, '没有新行时不该重复应用')
  assert.equal(again.pages, 1)
})

test('超过 40 页的大书：truncated=true，界面据此提示还有书没拉完', async () => {
  writeSettings({ baseUrl: 'http://sync.test', token: 'tok-1' })
  const gid = '88888888-7777-6666-5555-444444444444'
  const projectId = (await db.projects.add(makeProject({ title: '两万章的书' }))) as number
  await db.projects.update(projectId, { gid })
  server.projects.set(gid, '两万章的书')
  server.rev += 1
  server.rows.set(`projects\u0000${gid}`, {
    tbl: 'projects',
    gid,
    projectGid: gid,
    payload: { title: '两万章的书', gid, updatedAt: 1 },
    rev: server.rev,
    deleted_at: null,
  })
  // 20001 行：40 页 × 500 刚好装不下，最后一页仍报 hasMore
  for (let i = 1; i <= 20001; i += 1) {
    const chGid = `00000000-0000-4000-9000-${String(i).padStart(12, '0')}`
    server.rev += 1
    server.rows.set(`chapters\u0000${chGid}`, {
      tbl: 'chapters',
      gid: chGid,
      projectGid: gid,
      payload: { title: `第${i}章`, projectId, index: i, updatedAt: i },
      rev: server.rev,
      deleted_at: null,
    })
  }

  const r = await pullProject(projectId)
  assert.equal(r.pages, 40, '页数封顶 40，不能为了拉完无限翻页')
  assert.equal(r.truncated, true, '还有一行没拉完就必须报 truncated，不能静默当成同步完成')
  const local = await db.chapters.where('projectId').equals(projectId).count()
  // 40 页里混着 1 条项目行和少量测试共用的无 projectGid 行，所以本地章数略少于 20000
  assert.ok(local >= 19990, `已拉到本地的章不该少于约 20000，实际 ${local}`)
  assert.ok(local < 20001, '剩下的行要留到下一轮，不该在本轮硬塞')

  const again = await pullProject(projectId)
  assert.equal(again.truncated, false, '再点一次应把剩下的拉完')
  assert.equal(await db.chapters.where('projectId').equals(projectId).count(), 20001)
})


test('墓碑：云端删掉的行，拉下来本地也清掉（比墓碑新的本地行留着）', async () => {
  const projectId = (await db.projects.add(makeProject({ title: '墓碑书' }))) as number
  const gid = (await db.projects.get(projectId))!.gid!
  const oldId = (await db.chapters.add(makeChapter(projectId, { index: 1, title: '第一章', content: '旧稿', updatedAt: 100 }))) as number
  const oldRow = (await db.chapters.get(oldId))!
  server.tombs.set(`chapters\u0000${oldRow.gid}`, { at: 200, projectGid: gid })

  const r = await pullProject(projectId)
  assert.ok(r.removed >= 1, `应该清掉 1 条，实际 ${r.removed}`)
  assert.equal(await db.chapters.where('gid').equals(oldRow.gid!).count(), 0, '被删的行本地不许留')

  const freshId = (await db.chapters.add(makeChapter(projectId, { index: 2, title: '第二章', content: '新稿', updatedAt: 500 }))) as number
  const freshRow = (await db.chapters.get(freshId))!
  server.tombs.set(`chapters\u0000${freshRow.gid}`, { at: 300, projectGid: gid })
  await pullProject(projectId)
  assert.equal(await db.chapters.where('gid').equals(freshRow.gid!).count(), 1, '比墓碑新的行不许被清')
})

test('墓碑：离线旧稿推上去被挡住，不写进云端', async () => {
  const projectId = (await db.projects.add(makeProject({ title: '墓碑书二' }))) as number
  const chId = (await db.chapters.add(makeChapter(projectId, { index: 1, title: '旧章', content: '离线改的', updatedAt: 100 }))) as number
  const ch = (await db.chapters.get(chId))!
  const gid = (await db.projects.get(projectId))!.gid!
  server.tombs.set(`chapters\u0000${ch.gid}`, { at: 9999, projectGid: gid })

  const r = await pushProject(projectId)
  assert.equal(r.blocked, 1, `应该被挡 1 条，实际 ${r.blocked}`)
  assert.equal(server.rows.has(`chapters\u0000${ch.gid}`), false, '被挡的旧稿不许落云端')
  assert.equal(await db.outbox.where('projectId').equals(projectId).count(), 0, '挡回来也算处理过，别一直堵队列')
})





test('拉取：远端覆盖本地正文章节前，自动留一份快照后悔药', async () => {
  const projectId = (await db.projects.toCollection().first())!.id!
  const ch = (await db.chapters.add(makeChapter(projectId, { index: 9, title: '留档章', content: '我的原稿正文', updatedAt: 100 }))) as number
  const row = (await db.chapters.get(ch))!
  server.rev += 1
  server.rows.set(`chapters\u0000${row.gid}`, {
    tbl: 'chapters',
    gid: row.gid!,
    payload: { ...row, title: '远端新标题', content: '远端新正文', __updatedAt: 999 },
    rev: server.rev,
    deleted_at: null,
  })
  const r = await pullProject(projectId)
  assert.ok(r.archived >= 1, `应留档至少 1 章，实际 ${r.archived}`)
  const snaps = await db.snapshots.where('chapterId').equals(ch).toArray()
  assert.ok(snaps.some((s) => s.content === '我的原稿正文' && s.reason === '云端覆盖前自动留档'), '被盖前的原稿要进快照')
  const after = (await db.chapters.get(ch))!
  assert.equal(after.content, '远端新正文')
})

test('方向字段级：推送把 fieldAt 翻成 __at，字段名不进 payload', async () => {
  writeSettings({ baseUrl: 'http://sync.test', token: 'tok-1' })
  const projectId = (await db.projects.add(makeProject({ title: '字段级推送书' }))) as number
  const directionId = (await db.direction.add({
    projectId,
    pov: '第三人称限知',
    structure: '单线推进',
    tone: '悬疑压迫',
    style: '白描快节奏',
    mainPleasure: '身份反转',
    mainHook: '悬念',
    likeWhat: '《诡秘之主》',
    different: '主角是物业',
    oneLine: '',
    discipline: [],
    note: '',
    updatedAt: 300,
    fieldAt: { pov: 250, tone: 180 },
  } as never)) as number
  const gid = (await db.direction.get(directionId))!.gid!
  const r = await pushProject(projectId)
  assert.ok(r.pushed >= 1, `至少要推方向，实际 ${r.pushed}`)
  const row = server.rows.get(`direction\u0000${gid}`)
  assert.ok(row, '方向行必须上云')
  const payload = row!.payload as Record<string, unknown>
  assert.deepEqual(payload.__at, { pov: 250, tone: 180 })
  assert.equal(payload.fieldAt, undefined, 'fieldAt 是本地结构，不许原样推上去')
  assert.equal(payload.id, undefined, '本地 id 不许出门')
})

test('方向字段级：本地整行更新，也接收云端更晚的另一个字段', async () => {
  writeSettings({ baseUrl: 'http://sync.test', token: 'tok-1' })
  const projectId = (await db.projects.add(makeProject({ title: '字段级拉取书' }))) as number
  const directionId = (await db.direction.add({
    projectId,
    pov: '第三人称限知',
    structure: '单线推进',
    tone: '悬疑压迫',
    style: '白描快节奏',
    mainPleasure: '身份反转',
    mainHook: '悬念',
    likeWhat: '',
    different: '',
    oneLine: '',
    discipline: [],
    note: '',
    updatedAt: 300,
    fieldAt: { pov: 250, tone: 100 },
  } as never)) as number
  const local = (await db.direction.get(directionId))!
  await db.outbox.clear()

  server.rev += 1
  server.rows.set(`direction\u0000${local.gid}`, {
    tbl: 'direction',
    gid: local.gid!,
    projectGid: (await db.projects.get(projectId))!.gid,
    payload: {
      pov: '第一人称',
      tone: '轻松日常',
      __updatedAt: 200,
      __at: { pov: 100, tone: 180 },
    },
    rev: server.rev,
    deleted_at: null,
  })

  const r = await pullProject(projectId)
  assert.ok(r.applied >= 1, '应至少应用 1 行')
  const after = (await db.direction.get(directionId))!
  assert.equal(after.pov, '第三人称限知', '本机 250 改的视角不能被云端 100 顶掉')
  assert.equal(after.tone, '轻松日常', '云端 180 改的基调要落下来')
  assert.equal(after.fieldAt?.pov, 250)
  assert.equal(after.fieldAt?.tone, 180)
  assert.equal(await db.outbox.count(), 0, '拉下来的字段合并不能自己喂回队列')
})