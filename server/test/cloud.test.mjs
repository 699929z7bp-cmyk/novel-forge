import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const SQL = readFileSync(new URL('../sql/cloud.sql', import.meta.url), 'utf8')

async function boot() {
  const db = new PGlite()
  await db.exec('create role anon')
  await db.exec(SQL)
  return db
}

const setTok = (db, t) =>
  db.exec(`select set_config('request.headers', '${JSON.stringify({ 'x-nf-token': t })}', false)`)

test('注册 建书 推一条 拉回来', async () => {
  const db = await boot()
  const reg = await db.query(`select nf_register('张三', 'hash-aaaaaaaaaaaaaaaaaaaaaaaa') as r`)
  const r = reg.rows[0].r
  assert.ok(r.token)
  assert.equal(r.user.username, '张三')

  await setTok(db, r.token)
  const empty = await db.query('select nf_projects() as r')
  assert.deepEqual(empty.rows[0].r.projects, [])

  const gid = '11111111-1111-4111-8111-111111111111'
  const proj = await db.query(`select nf_project_create('测试书', '${gid}') as r`)
  assert.equal(proj.rows[0].r.title, '测试书')

  const op = { opId: 'op-1', tbl: 'chapters', gid: '22222222-2222-4222-8222-222222222222',
    op: 'upsert', payload: { title: '第一章', __updatedAt: 1000, __at: { title: 1000 } } }
  const push = await db.query(`select nf_push('${gid}', '${JSON.stringify([op])}'::jsonb) as r`)
  assert.equal(push.rows[0].r.applied.length, 1)
  assert.equal(Number(push.rows[0].r.rev), 1)

  const pull = await db.query(`select nf_pull('${gid}', 0, 500) as r`)
  assert.equal(pull.rows[0].r.rows.length, 1)
  assert.equal(pull.rows[0].r.rows[0].payload.title, '第一章')

  const again = await db.query(`select nf_push('${gid}', '${JSON.stringify([op])}'::jsonb) as r`)
  assert.equal(Number(again.rows[0].r.rev), 1, '幂等：同 opId 不涨 rev')

  const op2 = { opId: 'op-2', tbl: 'chapters', gid: op.gid, op: 'upsert',
    payload: { content: '正文', __updatedAt: 2000, __at: { content: 2000 } } }
  const p2 = await db.query(`select nf_push('${gid}', '${JSON.stringify([op2])}'::jsonb) as r`)
  assert.equal(p2.rows[0].r.merges.length, 0, '不重叠不算冲突')
  const pull2 = await db.query(`select nf_pull('${gid}', 0, 500) as r`)
  assert.equal(pull2.rows[0].r.rows[0].payload.title, '第一章')
  assert.equal(pull2.rows[0].r.rows[0].payload.content, '正文')
})

test('删除留墓碑 旧稿推不回来', async () => {
  const db = await boot()
  const reg = await db.query(`select nf_register('李四', 'hash-bbbbbbbbbbbbbbbbbbbbbbbb') as r`)
  await setTok(db, reg.rows[0].r.token)
  const gid = '33333333-3333-4333-8333-333333333333'
  await db.query(`select nf_project_create('墓碑书', '${gid}') as r`)
  const gidRow = '44444444-4444-4444-8444-444444444444'

  const up = { opId: 'u1', tbl: 'characters', gid: gidRow, op: 'upsert',
    payload: { name: '甲', __updatedAt: 1000, __at: { name: 1000 } } }
  await db.query(`select nf_push('${gid}', '${JSON.stringify([up])}'::jsonb) as r`)

  const del = { opId: 'd1', tbl: 'characters', gid: gidRow, op: 'delete', payload: { __updatedAt: 5000 } }
  const d = await db.query(`select nf_push('${gid}', '${JSON.stringify([del])}'::jsonb) as r`)
  assert.equal(d.rows[0].r.blocked.length, 0)

  const pull = await db.query(`select nf_pull('${gid}', 0, 500) as r`)
  assert.equal(pull.rows[0].r.rows[0].deleted, true)
  assert.equal(pull.rows[0].r.tombs.length, 1)

  const stale = Object.assign({}, up, { opId: 'u2' })
  const b = await db.query(`select nf_push('${gid}', '${JSON.stringify([stale])}'::jsonb) as r`)
  assert.equal(b.rows[0].r.blocked.length, 1, '旧稿被墓碑挡住')
  assert.equal(Number(b.rows[0].r.blocked[0].at), 5000)
})

test('两个账号互不可见', async () => {
  const db = await boot()
  const a = await db.query(`select nf_register('甲某', 'hash-cccccccccccccccccccccccc') as r`)
  const b = await db.query(`select nf_register('乙某', 'hash-dddddddddddddddddddddddd') as r`)

  await setTok(db, a.rows[0].r.token)
  const gid = '55555555-5555-4555-8555-555555555555'
  await db.query(`select nf_project_create('甲的书', '${gid}') as r`)

  await setTok(db, b.rows[0].r.token)
  const bp = await db.query('select nf_projects() as r')
  assert.equal(bp.rows[0].r.projects.length, 0)
  await assert.rejects(() => db.query(`select nf_pull('${gid}', 0, 500)`), /not a member/)
})

test('邀请码进同一本书', async () => {
  const db = await boot()
  const a = await db.query(`select nf_register('主笔', 'hash-eeeeeeeeeeeeeeeeeeeeeeee') as r`)
  const b = await db.query(`select nf_register('协作者', 'hash-ffffffffffffffffffffffff') as r`)
  await setTok(db, a.rows[0].r.token)
  const gid = '66666666-6666-4666-8666-666666666666'
  await db.query(`select nf_project_create('协作书', '${gid}') as r`)
  const inv = await db.query(`select nf_invite('${gid}', 'editor') as r`)
  const code = inv.rows[0].r.code

  await setTok(db, b.rows[0].r.token)
  const joined = await db.query(`select nf_join('${code}') as r`)
  assert.equal(joined.rows[0].r.gid, gid)
  assert.equal(joined.rows[0].r.role, 'editor')
  const bp = await db.query('select nf_projects() as r')
  assert.equal(bp.rows[0].r.projects.length, 1)
})

test('reader 只读：不能推实体，也不能写正文', async () => {
  const db = await boot()
  const a = await db.query(`select nf_register('主笔2', 'hash-hhhhhhhhhhhhhhhhhhhhhhhh') as r`)
  await setTok(db, a.rows[0].r.token)
  const gid = '99999999-9999-4999-8999-999999999999'
  await db.query(`select nf_project_create('权限书', '${gid}') as r`)
  const inv = await db.query(`select nf_invite('${gid}', 'reader') as r`)
  const code = inv.rows[0].r.code

  const b = await db.query(`select nf_register('读者2', 'hash-iiiiiiiiiiiiiiiiiiiiiiiii') as r`)
  await setTok(db, b.rows[0].r.token)
  const joined = await db.query(`select nf_join('${code}') as r`)
  assert.equal(joined.rows[0].r.role, 'reader')
  await assert.rejects(
    () => db.query(`select nf_push('${gid}', '${JSON.stringify([{ opId: 'r1', tbl: 'chapters', gid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', op: 'upsert', payload: { title: '读者乱写' } }])}'::jsonb)`),
    /no write permission/,
  )
  await assert.rejects(
    () => db.query(`select nf_body_put('${gid}', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 0, '读者改正文')`),
    /no write permission/,
  )
  const pull = await db.query(`select nf_pull('${gid}', 0, 500) as r`)
  assert.equal(pull.rows[0].r.rows.length, 0, 'reader 那两次写都没落库')
})

test('邀请码一次性：第二个人用同一码被拒', async () => {
  const db = await boot()
  const a = await db.query(`select nf_register('主笔3', 'hash-jjjjjjjjjjjjjjjjjjjjjjjjj') as r`)
  await setTok(db, a.rows[0].r.token)
  const gid = '10101010-1010-4010-8010-101010101010'
  await db.query(`select nf_project_create('邀请书', '${gid}') as r`)
  const code = (await db.query(`select nf_invite('${gid}', 'editor') as r`)).rows[0].r.code
  assert.equal(code.length, 16)

  const b = await db.query(`select nf_register('协作者X', 'hash-kkkkkkkkkkkkkkkkkkkkkkkkk') as r`)
  await setTok(db, b.rows[0].r.token)
  await db.query(`select nf_join('${code}') as r`)

  const c = await db.query(`select nf_register('协作者Y', 'hash-llllllllllllllllllllllll') as r`)
  await setTok(db, c.rows[0].r.token)
  await assert.rejects(() => db.query(`select nf_join('${code}')`), /无效或已过期/)
})

test('密码以密封形态存储，裸 hash 不能登录', async () => {
  const db = await boot()
  const reg = await db.query(`select nf_register('密封用户', 'pbkdf2$150000$abcdefghijklmnopqrstuvwxyz123456') as r`)
  const stored = (await db.query(`select password_hash from nf_users where username = '密封用户'`)).rows[0].password_hash
  assert.ok(stored.startsWith(':seal:'), '库里存的是密封串，不是客户端 hash')
  await assert.rejects(
    () => db.query(`select nf_signin('密封用户', '${stored}')`),
    /wrong password/,
    '把库里的密封串直接当凭据登录，必须失败',
  )
  const ok = await db.query(`select nf_signin('密封用户', 'pbkdf2$150000$abcdefghijklmnopqrstuvwxyz123456') as r`)
  assert.ok(ok.rows[0].r.token)
})

test('正文 baseRev 冲突', async () => {
  const db = await boot()
  const a = await db.query(`select nf_register('写手', 'hash-gggggggggggggggggggggggg') as r`)
  await setTok(db, a.rows[0].r.token)
  const gid = '77777777-7777-4777-8777-777777777777'
  await db.query(`select nf_project_create('正文书', '${gid}') as r`)
  const ch = '88888888-8888-4888-8888-888888888888'

  const w1 = await db.query(`select nf_body_put('${gid}', '${ch}', 0, '第一版') as r`)
  const rev = Number(w1.rows[0].r.rev)
  const g = await db.query(`select nf_body_get('${gid}', '${ch}') as r`)
  assert.equal(g.rows[0].r.content, '第一版')

  await db.query(`select nf_body_put('${gid}', '${ch}', ${rev}, '第二版') as r`)
  await assert.rejects(() => db.query(`select nf_body_put('${gid}', '${ch}', ${rev}, '旧基线')`), /conflict/)
})

/* ===== 授权码：服务端验签 ===== */

const CODE = 'MOGAO-ABCD-EFGH-JKLM'
const issue = (db, code = CODE) =>
  db.query(`insert into nf_licenses(code, plan, seats) values ('${code}', 'pro', 3)`)

test('授权码：验签绑定、查状态、换设备认、串号拒绝', async () => {
  const db = await boot()
  await issue(db)

  const a = await db.query(`select nf_register('码主', 'hash-lic-aaaaaaaaaaaaaaaaaaa') as r`)
  const b = await db.query(`select nf_register('冒用者', 'hash-lic-bbbbbbbbbbbbbbbbbbb') as r`)

  // 未登录查状态：valid:false，不报错
  const anon = await db.query(`select nf_license_status() as r`)
  assert.equal(anon.rows[0].r.valid, false)
  assert.equal(anon.rows[0].r.reason, 'signed_out')

  // 没码时查状态：valid:false
  await setTok(db, a.rows[0].r.token)
  const none = await db.query(`select nf_license_status() as r`)
  assert.equal(none.rows[0].r.valid, false)
  assert.equal(none.rows[0].r.reason, 'none')

  // 格式不对 / 码不存在 → 报错
  await assert.rejects(() => db.query(`select nf_license_redeem('乱写') as r`), /格式不对/)
  await assert.rejects(() => db.query(`select nf_license_redeem('MOGAO-AAAA-BBBB-CCCC') as r`), /不存在/)

  // 正确兑换：小写带空格也能过（规范化），返回套餐
  const ok = await db.query(`select nf_license_redeem('  mogao-abcd efgh jklm ') as r`)
  assert.equal(ok.rows[0].r.ok, true)
  assert.equal(ok.rows[0].r.plan, 'pro')
  assert.equal(ok.rows[0].r.seats, 3)

  // 同一账号重复兑换幂等
  const again = await db.query(`select nf_license_redeem('${CODE}') as r`)
  assert.equal(again.rows[0].r.ok, true)

  // 换设备（新 token，同账号）查状态仍有效
  const device2 = await db.query(`select nf_signin('码主', 'hash-lic-aaaaaaaaaaaaaaaaaaa') as r`)
  await setTok(db, device2.rows[0].r.token)
  const st = await db.query(`select nf_license_status() as r`)
  assert.equal(st.rows[0].r.valid, true)
  assert.equal(st.rows[0].r.plan, 'pro')

  // 别的账号拿同一个码：拒绝
  await setTok(db, b.rows[0].r.token)
  await assert.rejects(() => db.query(`select nf_license_redeem('${CODE}') as r`), /其他账号/)
})

test('授权码：撤销与过期即时失效', async () => {
  const db = await boot()
  await issue(db, 'MOGAO-AAAA-BBBB-CCCC')
  await db.query(`insert into nf_licenses(code, plan, seats, expires_at)
                  values ('MOGAO-DDDD-EEEE-FFFF', 'studio', 10, now() - interval '1 day')`)

  const a = await db.query(`select nf_register('撤销测试', 'hash-lic-ccccccccccccccccccc') as r`)
  await setTok(db, a.rows[0].r.token)

  await assert.rejects(() => db.query(`select nf_license_redeem('MOGAO-DDDD-EEEE-FFFF') as r`), /过期/)

  const ok = await db.query(`select nf_license_redeem('MOGAO-AAAA-BBBB-CCCC') as r`)
  assert.equal(ok.rows[0].r.ok, true)
  await db.query(`update nf_licenses set revoked_at = now() where code = 'MOGAO-AAAA-BBBB-CCCC'`)
  await assert.rejects(() => db.query(`select nf_license_redeem('MOGAO-AAAA-BBBB-CCCC') as r`), /撤销/)
  const st = await db.query(`select nf_license_status() as r`)
  assert.equal(st.rows[0].r.valid, false)
})

