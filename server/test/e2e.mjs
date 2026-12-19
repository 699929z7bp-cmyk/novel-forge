/* 端到端冒烟：账号 → 项目 → 推送 → 拉取 → 幂等 → 正文冲突 → 成员权限 → 审计 → 限流。
 *
 * 全部打 nf_* 网关（POST /v1/rdb/rest/rpc/<fn>），也就是前端真正在用的同一条路。
 * 旧 REST API 已于阶段 C 删除，本脚本不再测它——否则会给人「覆盖很全」的错觉。
 * 用法：先启动服务（npm start），再 node test/e2e.mjs。BASE 可指向自托管地址。
 */
const BASE = process.env.BASE || 'http://localhost:8787'
const RPC = `${BASE}/v1/rdb/rest/rpc`

let pass = 0
let fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✔ ${name}${extra ? ' — ' + extra : ''}`) }
  else { fail++; console.log(`  ✘ ${name}${extra ? ' — ' + extra : ''}`) }
}

/** 按名字传参（PostgREST 风格），token 走 x-client-info —— 与 src/lib/cloud.ts 的 rpc() 一致 */
async function rpc(fn, params, token, extraHeaders = {}) {
  const res = await fetch(`${RPC}/${fn}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { 'x-client-info': token } : {}),
      ...extraHeaders,
    },
    body: JSON.stringify(params ?? {}),
  })
  let data = null
  try { data = await res.json() } catch { data = null }
  return { status: res.status, data }
}

/** nf_register / nf_signin 收的是客户端自己算好的 hash（服务端只做密封+比对，不碰明文） */
const hash = (seed) => `pbkdf2$150000$${seed}${'a'.repeat(40)}`
const uname = `w${Date.now().toString(36)}`
/** 每个账号走独立来源 IP：重复跑 e2e 时不会被上一轮 10/分 的限流桶挡住 */
const authIp = () => ({ 'x-forwarded-for': `198.51.100.${Math.floor(Math.random() * 200) + 1}` })

console.log('1) 健康检查')
const h = await fetch(`${BASE}/health`)
const hb = await h.json()
ok('GET /health 200', h.status === 200 && hb.ok === true, JSON.stringify(hb))

console.log('2) 账号：用户名 + 密码哈希（nf_register / nf_signin）')
const reg = await rpc('nf_register', { p_username: uname, p_hash: hash('u1') }, undefined, authIp())
ok('注册成功并直接给 token', reg.status === 200 && !!reg.data?.token, reg.data?.user?.username)
const t1 = reg.data?.token
const dup = await rpc('nf_register', { p_username: uname.toUpperCase(), p_hash: hash('u1') }, undefined, authIp())
ok('同名（不分大小写）被拒 409', dup.status === 409, dup.data?.message)
const shortPw = await rpc('nf_register', { p_username: 'x', p_hash: 'short' }, undefined, authIp())
ok('用户名或 hash 太短被拒 400', shortPw.status === 400, shortPw.data?.message)
const back = await rpc('nf_signin', { p_username: uname, p_hash: hash('u1') }, undefined, authIp())
ok('用注册的账号再登一次拿到 token', back.status === 200 && !!back.data?.token)
const wrong = await rpc('nf_signin', { p_username: uname, p_hash: hash('nope') }, undefined, authIp())
ok('密码错被拒 401', wrong.status === 401, wrong.data?.message)
const ghost = await rpc('nf_signin', { p_username: 'no-such-user', p_hash: hash('u1') }, undefined, authIp())
ok('账号不存在与密码错同一句话（不泄露）', ghost.status === 401 && ghost.data?.message === wrong.data?.message)
const noAuth = await rpc('nf_projects')
ok('无 token 401', noAuth.status === 401)

console.log('3) 建项目（nf_project_create / nf_projects）')
const p1 = await rpc('nf_project_create', { p_title: '沈砚渡川录' }, t1)
ok('建项目成功并给 gid', p1.status === 200 && !!p1.data?.gid, p1.data?.gid)
const gid = p1.data?.gid
const list = await rpc('nf_projects', {}, t1)
ok('列表有 1 本且 role=owner', list.data?.projects?.length === 1 && list.data.projects[0].role === 'owner')

console.log('4) 同步：推 3 条 → 拉回来（nf_push / nf_pull）')
const run = Date.now().toString(36)
const chGid = crypto.randomUUID()
const ch2Gid = crypto.randomUUID()
const charGid = crypto.randomUUID()
const id = (k) => run + '-' + k
const ops = [
  { opId: id('a'), tbl: 'chapters', gid: chGid, op: 'upsert', payload: { index: 1, title: '第一章 渡口', content: '正文占位', status: 'draft' } },
  { opId: id('b'), tbl: 'chapters', gid: ch2Gid, op: 'upsert', payload: { index: 2, title: '第二章 断缆', content: '', status: 'draft' } },
  { opId: id('c'), tbl: 'characters', gid: charGid, op: 'upsert', payload: { name: '沈砚', role: '主角' } },
]
const push = await rpc('nf_push', { p_gid: gid, p_ops: ops }, t1)
ok('push 应用 3 条', push.status === 200 && push.data?.applied?.length === 3, `rev=${push.data?.rev}`)
const revAfterPush = push.data?.rev
const pull = await rpc('nf_pull', { p_gid: gid, p_since: 0, p_lim: 500 }, t1)
ok('pull 拉到 3 行', pull.data?.rows?.length === 3, JSON.stringify(pull.data?.rows?.map(r => r.tbl)))
ok('payload 完整（jsonb 往返）', pull.data?.rows?.find(r => r.tbl === 'chapters')?.payload?.title === '第一章 渡口')
ok('pull 的 rev 等于 push 的 rev', Number(pull.data?.rev) === Number(revAfterPush), `${pull.data?.rev} vs ${revAfterPush}`)

console.log('5) 幂等：同一 opId 再推一次')
const push2 = await rpc('nf_push', { p_gid: gid, p_ops: ops }, t1)
ok('重复 opId 不涨 rev', Number(push2.data?.rev) === Number(revAfterPush), `rev=${push2.data?.rev}`)
const pull2 = await rpc('nf_pull', { p_gid: gid, p_since: revAfterPush, p_lim: 500 }, t1)
ok('since 之后无变更', pull2.data?.rows?.length === 0)

console.log('6) 正文：写一次，再拿旧 baseRev 写 → 409（nf_body_put / nf_body_get）')
const b1 = await rpc('nf_body_put', { p_gid: gid, p_chapter: chGid, p_base: 0, p_content: '第一版正文 100 字' }, t1)
ok('首次写正文 200', b1.status === 200 && Number(b1.data?.rev) > 0, `rev=${b1.data?.rev}`)
const b2 = await rpc('nf_body_put', { p_gid: gid, p_chapter: chGid, p_base: 0, p_content: '另一台设备的旧版本' }, t1)
ok('旧 baseRev 被 409 挡住', b2.status === 409, b2.data?.message)
const bg = await rpc('nf_body_get', { p_gid: gid, p_chapter: chGid }, t1)
ok('冲突后云端正文仍是第一版', bg.data?.content === '第一版正文 100 字', bg.data?.content)
const b3 = await rpc('nf_body_put', { p_gid: gid, p_chapter: chGid, p_base: b1.data.rev, p_content: '第二版正文 120 字' }, t1)
ok('带正确 baseRev 能写入', b3.status === 200 && Number(b3.data?.rev) > Number(b1.data?.rev))

console.log('7) 成员：邀请 reader → 能拉不能写（nf_invite / nf_join）')
const inv = await rpc('nf_invite', { p_gid: gid, p_role: 'reader' }, t1)
ok('生成邀请码', inv.status === 200 && inv.data?.code?.length === 16, inv.data?.code)
const uname2 = uname + 'b'
const v2 = await rpc('nf_register', { p_username: uname2, p_hash: hash('u2') }, undefined, authIp())
const t2 = v2.data?.token
const join = await rpc('nf_join', { p_code: inv.data.code }, t2)
ok('用码加入项目', join.status === 200 && join.data?.role === 'reader')
const pullR = await rpc('nf_pull', { p_gid: gid, p_since: 0, p_lim: 500 }, t2)
ok('reader 能拉', pullR.status === 200 && pullR.data?.rows?.length === 3)
const pushR = await rpc('nf_push', { p_gid: gid, p_ops: [ops[0]] }, t2)
ok('reader 被拒 403', pushR.status === 403, pushR.data?.message)
const outsider = await rpc('nf_pull', { p_gid: gid, p_since: 0, p_lim: 500 })
ok('未登录拉取 401', outsider.status === 401)

console.log('7b) 客户端自带上来的项目 gid：第一次能建，第二次 409')
const ownGid = crypto.randomUUID() // 每跑一遍换一个，不然持久库上第二次跑就撞 409
const mk1 = await rpc('nf_project_create', { p_title: '离线先写的书', p_gid: ownGid }, t1)
ok('带着 gid 建成功', mk1.status === 200 && mk1.data?.gid === ownGid, `gid=${mk1.data?.gid}`)
const mk2 = await rpc('nf_project_create', { p_title: '抢同名', p_gid: ownGid }, t1)
ok('同一 gid 再建被 409 挡住', mk2.status === 409, `status=${mk2.status}`)

console.log('8) 分区级合并：两台设备各改一块，两块都留下')
const chGid2 = '00000000-0000-4000-8000-00000000ab01'
const mkA = await rpc('nf_push', { p_gid: gid, p_ops: [{ opId: id('ma'), tbl: 'chapters', gid: chGid2, op: 'upsert', payload: { title: '第2章 改名', goal: '原细纲', __at: { title: 1000, goal: 1000 } } }] }, t1)
ok('设备A先写', mkA.status === 200 && mkA.data?.merges?.length === 0, `merges=${mkA.data?.merges?.length}`)
const mkB = await rpc('nf_push', { p_gid: gid, p_ops: [{ opId: id('mb'), tbl: 'chapters', gid: chGid2, op: 'upsert', payload: { title: '第2章', goal: 'B 补的转折', __at: { title: 1000, goal: 2000 } } }] }, t1)
ok('设备B后写只合走 goal', mkB.status === 200 && mkB.data?.merges?.length === 1 && mkB.data.merges[0].sections?.join(',') === 'goal', JSON.stringify(mkB.data?.merges))
const pullM = await rpc('nf_pull', { p_gid: gid, p_since: 0, p_lim: 500 }, t1)
const rowM = pullM.data?.rows?.find((r) => r.gid === chGid2)
ok('A 的标题还在', rowM?.payload?.title === '第2章 改名', rowM?.payload?.title)
ok('B 的细纲也在', rowM?.payload?.goal === 'B 补的转折', rowM?.payload?.goal)
ok('__at 各块时间保留', rowM?.payload?.__at?.goal === 2000 && rowM?.payload?.__at?.title === 1000, JSON.stringify(rowM?.payload?.__at))
const mkC = await rpc('nf_push', { p_gid: gid, p_ops: [{ opId: id('mc'), tbl: 'chapters', gid: chGid2, op: 'upsert', payload: { title: '更旧的抄本', goal: '更旧的抄本', __at: {} } }] }, t1)
const pullN = await rpc('nf_pull', { p_gid: gid, p_since: 0, p_lim: 500 }, t1)
const rowN = pullN.data?.rows?.find((r) => r.gid === chGid2)
ok('无打点的旧抄本顶不掉有打点的值', rowN?.payload?.title === '第2章 改名' && rowN?.payload?.goal === 'B 补的转折', `${rowN?.payload?.title} / ${rowN?.payload?.goal}`)

console.log('9) 墓碑：删掉的行不许被离线旧稿复活')
const chGid3 = crypto.randomUUID()
const tsDel = Date.now()
await rpc('nf_push', { p_gid: gid, p_ops: [{ opId: id('d0'), tbl: 'chapters', gid: chGid3, op: 'upsert', payload: { title: '会被删的一章', __updatedAt: tsDel - 5000 } }] }, t1)
const del = await rpc('nf_push', { p_gid: gid, p_ops: [{ opId: id('d1'), tbl: 'chapters', gid: chGid3, op: 'delete', payload: { __updatedAt: tsDel } }] }, t1)
ok('删除写进墓碑', del.status === 200 && del.data?.blocked?.length === 0, `rev=${del.data?.rev}`)
const pullT = await rpc('nf_pull', { p_gid: gid, p_since: 0, p_lim: 500 }, t1)
const tombT = (pullT.data?.tombs || []).find((t) => t.gid === chGid3)
ok('pull 每次都下发墓碑', !!tombT && tombT.tbl === 'chapters' && Number(tombT.at) >= tsDel, JSON.stringify(tombT))
const backPush = await rpc('nf_push', { p_gid: gid, p_ops: [{ opId: id('d2'), tbl: 'chapters', gid: chGid3, op: 'upsert', payload: { title: '旧稿想复活', __updatedAt: tsDel - 1000 } }] }, t1)
ok('比墓碑旧的稿子被挡回 blocked', backPush.status === 200 && backPush.data?.blocked?.length === 1, JSON.stringify(backPush.data?.blocked))
const pullZ = await rpc('nf_pull', { p_gid: gid, p_since: 0, p_lim: 500 }, t1)
const rowZ = pullZ.data?.rows?.find((r) => r.gid === chGid3)
ok('云端那行没被复活', !rowZ || rowZ.payload?.title !== '旧稿想复活', rowZ ? String(rowZ.payload?.title) : '（已删）')

console.log('10) 审计：push 留痕，项目成员能查（nf_audit_list）')
const aud = await rpc('nf_audit_list', { p_gid: gid }, t1)
ok('审计里有 push 记录', aud.status === 200 && (aud.data?.entries || []).some((e) => e.action === 'push'), `entries=${(aud.data?.entries || []).length}`)
const audJson = JSON.stringify(aud.data?.entries || [])
ok('审计只记条数，不记正文', !audJson.includes('正文') && !audJson.includes('content'), '不含正文关键字')
const outReg = await rpc('nf_register', { p_username: 'out' + Date.now().toString(36), p_hash: hash('out') }, undefined, authIp())
const audOut = await rpc('nf_audit_list', { p_gid: gid }, outReg.data?.token)
ok('不相干的人查审计被拒', audOut.status === 403 || audOut.status === 404, `status=${audOut.status}`)

console.log('12) 只读分享上云：匿名可读、登录才能写 / 作废、token 即能力凭证（阶段 D 23）')
// 每次跑换一个 token：PGlite 数据会留在本机，写死 token 第二次跑就撞 23505。
// UUID 去掉横杠后只有 0-9a-f，把 0/1 换成 a 就落在合法字符表内。
const shareToken = crypto.randomUUID().replace(/-/g, '').slice(0, 16).replace(/[01]/g, 'a')
const shareDoc = { project: '青蚨记', meta: [], counts: [], sections: [{ id: 'terms', title: '名词', blocks: [] }], generatedAt: Date.now() }
/* 没登录不能写 */
const putAnon = await rpc('nf_share_put', { p_token: shareToken, p_project_title: '青蚨记', p_by: '作者', p_doc: shareDoc, p_doc_version: 1 })
ok('没登录上云被拒', putAnon.status === 401, `status=${putAnon.status}`)
/* 登录后上传 */
const put = await rpc('nf_share_put', { p_token: shareToken, p_project_title: '青蚨记', p_by: '阿九', p_doc: shareDoc, p_doc_version: 1 }, t1)
ok('登录后上传成功', put.status === 200 && put.data?.ok === true, JSON.stringify(put.data))
/* 匿名读：编辑没有账号也能打开 */
const getAnon = await rpc('nf_share_get', { p_token: shareToken })
ok('匿名能读到分享', getAnon.status === 200 && getAnon.data?.ok === true && getAnon.data?.doc?.project === '青蚨记', JSON.stringify(getAnon.data?.doc?.project))
ok('读回的是冻结快照', getAnon.data?.doc?.sections?.length === 1)
/* 记一次浏览 */
const view = await rpc('nf_share_view', { p_token: shareToken })
ok('浏览计数成功', view.status === 200 && view.data?.ok === true)
/* 非本人不能作废 */
const out2 = await rpc('nf_register', { p_username: 'rv' + Date.now().toString(36), p_hash: hash('rv') }, undefined, authIp())
const rvOther = await rpc('nf_share_revoke', { p_token: shareToken }, out2.data?.token)
ok('别人作废被拒', rvOther.status === 403, `status=${rvOther.status}`)
/* 本人作废后匿名读不到 */
const rv = await rpc('nf_share_revoke', { p_token: shareToken }, t1)
ok('本人作废成功', rv.status === 200 && rv.data?.ok === true)
const getRevoked = await rpc('nf_share_get', { p_token: shareToken })
ok('作废后读回 revoked', getRevoked.data?.ok === false && getRevoked.data?.reason === 'revoked', JSON.stringify(getRevoked.data))
/* 不存在的 token 报 missing */
const getMissing = await rpc('nf_share_get', { p_token: 'zzzzzzzzzzzzzzzz' })
ok('不存在的 token 报 missing', getMissing.data?.reason === 'missing', JSON.stringify(getMissing.data))

console.log('11) 限流：同一来源一分钟登录太多次 → 429（网关按 IP+接口分桶，登录额度 10/分）')
/* 用一个全新的假来源 IP 分桶，避免撞上前面测试用过的额度；
   请求从本机发出，XFF 被可信反代规则采信（见 ratelimit.pickClientIp）。 */
const rlIp = `198.51.100.${Math.floor(Math.random() * 200) + 1}`
let got429 = false
let rlRes = null
for (let i = 0; i < 14; i++) {
  rlRes = await rpc('nf_signin', { p_username: uname, p_hash: hash('u1') }, undefined, { 'x-forwarded-for': rlIp })
  if (rlRes.status === 429) { got429 = true; break }
}
ok('超额度被 429 挡住', got429, rlRes ? `status=${rlRes.status} / ${rlRes.data?.code}` : '没触发')
ok('429 带可读原因', rlRes?.data?.code === 'RATE_LIMITED' && /请求太频繁/.test(rlRes?.data?.message || ''), rlRes?.data?.message)
/* 「伪造 XFF 刷不掉限流桶」由 ratelimit.test.mjs 的纯函数单测钉死（公网来源场景）。
   这里从本机发请求，socket 属可信网段、XFF 会被采信，是预期行为，不再重复一个假断言。 */
const freshIp = `198.51.100.${Math.floor(Math.random() * 200) + 1}`
const fresh = await rpc('nf_signin', { p_username: uname, p_hash: hash('u1') }, undefined, { 'x-forwarded-for': freshIp })
ok('换来源额度独立', fresh.status === 200, `status=${fresh.status}`)

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail === 0 ? 0 : 1)
