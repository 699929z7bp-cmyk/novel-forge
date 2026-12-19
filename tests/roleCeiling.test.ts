import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyServerRoles,
  loadRole,
  roleCeiling,
  saveRole,
  serverRoleToCeiling,
  serverRoleLabel,
  setActiveGid,
  roleViewNote,
} from '../src/lib/permission'

/**
 * 服务端角色上限：reader 在本机怎么切都只能是只读（真锁），
 * owner/editor 不额外限制（本机可切视角看稿），没有云端信息时维持本机自切。
 */
test('serverRoleToCeiling: 只有 reader 收紧为只读', () => {
  assert.equal(serverRoleToCeiling('reader'), '只读')
  assert.equal(serverRoleToCeiling('owner'), null)
  assert.equal(serverRoleToCeiling('editor'), null)
  assert.equal(serverRoleToCeiling(undefined), null)
})

test('reader 上限：本机切作者也被压回只读', () => {
  applyServerRoles([{ gid: 'g1', role: 'reader' }])
  setActiveGid('g1')
  for (const want of ['作者', '编辑', '运营', '只读'] as const) {
    saveRole(want)
    assert.equal(loadRole(), '只读', `reader 项目里切到 ${want} 应仍为只读`)
  }
  assert.equal(roleCeiling().ceiling, '只读')
  assert.equal(roleCeiling().remote, 'reader')
})

test('视角提示：editor 本机切作者要说明上传按真实角色判', () => {
  applyServerRoles([{ gid: 'edit-gid', role: 'editor' }])
  setActiveGid('edit-gid')
  saveRole('作者')
  assert.equal(serverRoleLabel('editor'), '编辑')
  assert.match(roleViewNote(), /本机视角是作者/)
  assert.match(roleViewNote(), /云端真实角色是编辑/)
  assert.match(roleViewNote(), /上传会按云端角色判/)

  applyServerRoles([{ gid: 'read-gid', role: 'reader' }])
  setActiveGid('read-gid')
  assert.match(roleViewNote(), /云端真实角色是只读/)
})

test('owner 上限：本机可自由切视角，不提权也不降权', () => {
  applyServerRoles([{ gid: 'g2', role: 'owner' }])
  setActiveGid('g2')
  for (const want of ['作者', '编辑', '运营', '只读'] as const) {
    saveRole(want)
    assert.equal(loadRole(), want)
  }
  assert.equal(roleCeiling().ceiling, null)
})

test('切换项目：不同 gid 的角色上限互不影响', () => {
  applyServerRoles([
    { gid: 'read-gid', role: 'reader' },
    { gid: 'own-gid', role: 'owner' },
  ])
  saveRole('作者')
  setActiveGid('read-gid')
  assert.equal(loadRole(), '只读')
  setActiveGid('own-gid')
  assert.equal(loadRole(), '作者')
  // 切到没上云的项目：无上限，回到本机自切
  setActiveGid('not-in-cloud')
  assert.equal(loadRole(), '作者')
})

test('退出项目：setActiveGid(null) 后回到本机自切', () => {
  applyServerRoles([{ gid: 'g3', role: 'reader' }])
  setActiveGid('g3')
  saveRole('编辑')
  assert.equal(loadRole(), '只读')
  setActiveGid(null)
  assert.equal(loadRole(), '编辑')
})
