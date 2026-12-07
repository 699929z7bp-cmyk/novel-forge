/* 端到端冒烟：账号 → 项目 → 推送 → 拉取 → 幂等 → 正文冲突 → 成员权限 */
const BASE = process.env.BASE || 'http://localhost:8787'

let pass = 0
let fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✔ ${name}${extra ? ' — ' + extra : ''}`) }
  else { fail++; console.log(`  ✘ ${name}${extra ? ' — ' + extra : ''}`) }
}

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  let data = null
  try { data = await res.json() } catch { data = null }
  return { status: res.status, data }
}

const uname = `w${Date.now().toString(36)}`

console.log('1) 健康检查')
const h = await api('/health')
ok('GET /health 200', h.status === 200 && h.data.ok === true, JSON.stringify(h.data))

console.log('2) 账号：用户名 + 密码')
const reg = await api('/auth/register', { method: 'POST', body: { username: uname, password: 'pw-123456' } })
ok('注册成功并直接给 token', reg.status === 201 && !!reg.data.token, reg.data.user?.username)
const t1 = reg.data.token
const dup = await api('/auth/register', { method: 'POST', body: { username: uname.toUpperCase(), password: 'pw-123456' } })
ok('同名（不分大小写）被拒 409', dup.status === 409, dup.data.error)
const shortPw = await api('/auth/register', { method: 'POST', body: { username: 'x', password: '12345' } })
ok('用户名或密码太短被拒', shortPw.status === 400, shortPw.data.error)
const back = await api('/auth/signin', { method: 'POST', body: { username: uname, password: 'pw-123456' } })
ok('用注册的账号再登一次拿到 token', back.status === 200 && !!back.data.token)
const wrong = await api('/auth/signin', { method: 'POST', body: { username: uname, password: 'wrong-pw' } })
ok('密码错被拒 401', wrong.status === 401, wrong.data.error)
const ghost = await api('/auth/signin', { method: 'POST', body: { username: 'no-such-user', password: 'pw-123456' } })
ok('账号不存在与密码错同一句话（不泄露）', ghost.status === 401 && ghost.data.error === wrong.data.error)
const noAuth = await api('/projects')
ok('无 token 401', noAuth.status === 401)

console.log('3) 建项目')
const p1 = await api('/projects', { method: 'POST', token: t1, body: { title: '沈砚渡川录' } })
ok('POST /projects 200', p1.status === 200 && !!p1.data.gid, p1.data.gid)
const gid = p1.data.gid
const list = await api('/projects', { token: t1 })
ok('列表有 1 本且 role=owner', list.data.projects.length === 1 && list.data.projects[0].role === 'owner')

console.log('4) 同步：推 3 条 → 拉回来')
const run = Date.now().toString(36)
const chGid = crypto.randomUUID()
const ch2Gid = crypto.randomUUID()
const charGid = crypto.randomUUID()
const id = (k) => run + "-" + k
const ops = [
  { opId: id('a'), tbl: 'chapters', gid: chGid, op: 'upsert', payload: { index: 1, title: '第一章 渡口', content: '正文占位', status: 'draft' } },
  { opId: id('b'), tbl: 'chapters', gid: ch2Gid, op: 'upsert', payload: { index: 2, title: '第二章 断缆', content: '', status: 'draft' } },
  { opId: id('c'), tbl: 'characters', gid: charGid, op: 'upsert', payload: { name: '沈砚', role: '主角' } },
]
const push = await api('/sync/push', { method: 'POST', token: t1, body: { projectGid: gid, ops } })
ok('push 应用 3 条', push.status === 200 && push.data.applied.length === 3, `rev=${push.data.rev}`)
const revAfterPush = push.data.rev
const pull = await api(`/sync/pull?projectGid=${gid}&since=0`, { token: t1 })
ok('pull 拉到 3 行', pull.data.rows.length === 3, JSON.stringify(pull.data.rows.map(r => r.tbl)))
ok('payload 完整（jsonb 往返）', pull.data.rows.find(r => r.tbl === 'chapters').payload.title === '第一章 渡口')
ok('pull 的 rev 等于 push 的 rev', pull.data.rev === revAfterPush, `${pull.data.rev} vs ${revAfterPush}`)

console.log('5) 幂等：同一 opId 再推一次')
const push2 = await api('/sync/push', { method: 'POST', token: t1, body: { projectGid: gid, ops } })
ok('重复 opId 不涨 rev', push2.data.rev === revAfterPush, `rev=${push2.data.rev}`)
const pull2 = await api(`/sync/pull?projectGid=${gid}&since=${revAfterPush}`, { token: t1 })
ok('since 之后无变更', pull2.data.rows.length === 0)

console.log('6) 正文：写一次，再拿旧 baseRev 写 → 409')
const b1 = await api('/sync/body', { method: 'POST', token: t1, body: { projectGid: gid, chapterGid: chGid, baseRev: 0, content: '第一版正文 100 字' } })
ok('首次写正文 200', b1.status === 200 && b1.data.rev > 0, `rev=${b1.data.rev}`)
const b2 = await api('/sync/body', { method: 'POST', token: t1, body: { projectGid: gid, chapterGid: chGid, baseRev: 0, content: '另一台设备的旧版本' } })
ok('旧 baseRev 被 409 挡住', b2.status === 409 && b2.data.conflict === true, `远端 rev=${b2.data.rev}`)
ok('409 带回远端正文', b2.data.content === '第一版正文 100 字')
const b3 = await api('/sync/body', { method: 'POST', token: t1, body: { projectGid: gid, chapterGid: chGid, baseRev: b1.data.rev, content: '第二版正文 120 字' } })
ok('带正确 baseRev 能写入', b3.status === 200 && b3.data.rev > b1.data.rev)

console.log('7) 成员：邀请 reader → 能拉不能写')
const inv = await api(`/projects/${gid}/invite`, { method: 'POST', token: t1, body: { role: 'reader' } })
ok('生成邀请码', inv.status === 200 && inv.data.code.length === 8, inv.data.code)
const uname2 = uname + 'b'
const v2 = await api('/auth/register', { method: 'POST', body: { username: uname2, password: 'pw-123456' } })
const t2 = v2.data.token
const join = await api('/projects/join', { method: 'POST', token: t2, body: { code: inv.data.code } })
ok('用码加入项目', join.status === 200 && join.data.role === 'reader')
const pullR = await api(`/sync/pull?projectGid=${gid}&since=0`, { token: t2 })
ok('reader 能拉', pullR.status === 200 && pullR.data.rows.length === 3)
const pushR = await api('/sync/push', { method: 'POST', token: t2, body: { projectGid: gid, ops: [ops[0]] } })
ok('reader 被拒 403', pushR.status === 403, pushR.data.error)
const outsider = await api(`/sync/pull?projectGid=${gid}&since=0`)
ok('未登录拉取 401', outsider.status === 401)

console.log('7b) 客户端自带上来的项目 gid：第一次能建，第二次 409')
const ownGid = crypto.randomUUID() // 每跑一遍换一个，不然持久库上第二次跑就撞 409
const mk1 = await api('/projects', { method: 'POST', token: t1, body: { title: '离线先写的书', gid: ownGid } })
ok('带着 gid 建成功', mk1.status === 200 && mk1.data.gid === ownGid, `gid=${mk1.data.gid}`)
const mk2 = await api('/projects', { method: 'POST', token: t1, body: { title: '抢同名', gid: ownGid } })
ok('同一 gid 再建被 409 挡住', mk2.status === 409, `status=${mk2.status}`)
const mk3 = await api('/projects', { method: 'POST', token: t1, body: { title: '乱写的 gid', gid: 'not-a-uuid' } })
ok('非法 gid 不采用，服务端自己生成', mk3.status === 200 && mk3.data.gid !== 'not-a-uuid', mk3.data.gid)
console.log('8) 分区级合并：两台设备各改一块，两块都留下')
const chGid2 = '00000000-0000-4000-8000-00000000ab01'
const pA = await api('/sync/push', { method: 'POST', token: t1, body: { projectGid: gid, ops: [{ opId: 'opm-a', tbl: 'chapters', gid: chGid2, op: 'upsert', payload: { title: '第2章 改名', goal: '原细纲', __at: { title: 1000, goal: 1000 } } }] } })
ok('设备A先写', pA.status === 200 && pA.data.merges.length === 0, `merges=${pA.data.merges.length}`)
const pB = await api('/sync/push', { method: 'POST', token: t1, body: { projectGid: gid, ops: [{ opId: 'opm-b', tbl: 'chapters', gid: chGid2, op: 'upsert', payload: { title: '第2章', goal: 'B 补的转折', __at: { title: 1000, goal: 2000 } } }] } })
ok('设备B后写只合走 goal', pB.status === 200 && pB.data.merges.length === 1 && pB.data.merges[0].sections.join(',') === 'goal', JSON.stringify(pB.data.merges))
const pullM = await api(`/sync/pull?projectGid=${gid}&since=0`, { token: t1 })
const rowM = pullM.data.rows.find((r) => r.gid === chGid2)
ok('A 的标题还在', rowM.payload.title === '第2章 改名', rowM.payload.title)
ok('B 的细纲也在', rowM.payload.goal === 'B 补的转折', rowM.payload.goal)
ok('__at 各块时间保留', rowM.payload.__at.goal === 2000 && rowM.payload.__at.title === 1000, JSON.stringify(rowM.payload.__at))
const pC = await api('/sync/push', { method: 'POST', token: t1, body: { projectGid: gid, ops: [{ opId: 'opm-c', tbl: 'chapters', gid: chGid2, op: 'upsert', payload: { title: '更旧的抄本', goal: '更旧的抄本', __at: {} } }] } })
const pullN = await api(`/sync/pull?projectGid=${gid}&since=0`, { token: t1 })
const rowN = pullN.data.rows.find((r) => r.gid === chGid2)
ok('无打点的旧抄本顶不掉有打点的值', rowN.payload.title === '第2章 改名' && rowN.payload.goal === 'B 补的转折', `${rowN.payload.title} / ${rowN.payload.goal}`)

console.log('9) 墓碑：删掉的行不许被离线旧稿复活')
const chGid3 = crypto.randomUUID()
const tsDel = Date.now()
await api('/sync/push', { method: 'POST', token: t1, body: { projectGid: gid, ops: [{ opId: crypto.randomUUID(), tbl: 'chapters', gid: chGid3, op: 'upsert', payload: { title: '会被删的一章', __updatedAt: tsDel - 5000 } }] } })
const del = await api('/sync/push', { method: 'POST', token: t1, body: { projectGid: gid, ops: [{ opId: crypto.randomUUID(), tbl: 'chapters', gid: chGid3, op: 'delete', payload: { __updatedAt: tsDel } }] } })
ok('删除写进墓碑', del.status === 200 && del.data.blocked.length === 0, `rev=${del.data.rev}`)
const pullT = await api(`/sync/pull?projectGid=${gid}&since=0`, { token: t1 })
const tombT = (pullT.data.tombs || []).find((t) => t.gid === chGid3)
ok('pull 每次都下发墓碑', !!tombT && tombT.tbl === 'chapters' && Number(tombT.at) >= tsDel, JSON.stringify(tombT))
const backPush = await api('/sync/push', { method: 'POST', token: t1, body: { projectGid: gid, ops: [{ opId: crypto.randomUUID(), tbl: 'chapters', gid: chGid3, op: 'upsert', payload: { title: '旧稿想复活', __updatedAt: tsDel - 1000 } }] } })
ok('比墓碑旧的稿子被挡回 blocked', backPush.status === 200 && backPush.data.blocked.length === 1, JSON.stringify(backPush.data.blocked))
const pullZ = await api(`/sync/pull?projectGid=${gid}&since=0`, { token: t1 })
const rowZ = pullZ.data.rows.find((r) => r.gid === chGid3)
ok('云端那行没被复活', !rowZ || rowZ.payload.title !== '旧稿想复活', rowZ ? String(rowZ.payload.title) : '（已删）')
console.log('10) 审计：push 留痕，项目成员能查')
const aud = await api(`/projects/${gid}/audit`, { token: t1 })
ok('审计里有 sync.push 记录', aud.status === 200 && (aud.data.entries || []).some((e) => e.action === 'sync.push'), `entries=${(aud.data.entries || []).length}`)
const audJson = JSON.stringify(aud.data.entries || [])
ok('审计只记条数，不记正文', !audJson.includes('正文') && !audJson.includes('content'), '不含正文关键字')
const outReg = await api('/auth/register', { method: 'POST', body: { username: 'out' + Date.now().toString(36), password: 'pw-123456' } })
const audOut = await api(`/projects/${gid}/audit`, { token: outReg.data.token })
ok('不相干的人查审计被拒', audOut.status === 403 || audOut.status === 404, `status=${audOut.status}`)

console.log('11) 限流：同一账号一分钟推太多 → 429')
const rlName = 'rl' + Date.now().toString(36)
const rlReg = await api('/auth/register', { method: 'POST', body: { username: rlName, password: 'pw-123456' } })
const t5 = rlReg.data.token
const rlProj = await api('/projects', { method: 'POST', token: t5, body: { title: '限流测试书' } })
let got429 = false
let rlRes = null
for (let i = 0; i < 130; i++) {
  rlRes = await api('/sync/push', { method: 'POST', token: t5, body: { projectGid: rlProj.data.gid, ops: [] } })
  if (rlRes.status === 429) { got429 = true; break }
}
ok('超额度被 429 挡住', got429, rlRes ? `status=${rlRes.status} / ${rlRes.data?.code}` : '没触发')
ok('429 带可读原因与 slow_down', rlRes?.data?.code === 'slow_down' && /太快/.test(rlRes?.data?.error || ''), rlRes?.data?.error)

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail === 0 ? 0 : 1)









