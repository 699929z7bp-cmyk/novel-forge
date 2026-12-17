/**
 * 安装态与「刚才那一页」的约定：
 * - 自己双击安装包装的（fresh）：令牌与本机位置记忆都清掉，落地在登录页；
 * - 应用内自更新（update）：登录态与位置都不动，起来回原处。
 */
import './support'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyInstallMode, getBootMode } from '../src/lib/installMode'
import { clearPlace, readPlace, rememberPlace } from '../src/lib/lastPlace'

test('fresh：清掉令牌和位置记忆，用户名留着给登录页填', () => {
  localStorage.clear()
  localStorage.setItem('nf:sync-token', 'tk-1')
  localStorage.setItem('nf:sync-user', '沈编辑')
  rememberPlace('/setting?tab=rules')

  applyInstallMode('fresh')

  assert.equal(localStorage.getItem('nf:sync-token'), null, '令牌必须清掉，否则装完直接进工作台')
  assert.equal(readPlace(), null, '位置记忆也要清：不能把人直接送回原来的页面')
  assert.equal(localStorage.getItem('nf:sync-user'), '沈编辑', '用户名留着，少打一次字')
  assert.equal(getBootMode(), 'fresh')
})

test('update：登录态与刚才那一页都不动', () => {
  localStorage.clear()
  localStorage.setItem('nf:sync-token', 'tk-2')
  rememberPlace('/outline')

  applyInstallMode('update')

  assert.equal(localStorage.getItem('nf:sync-token'), 'tk-2')
  assert.equal(readPlace(), '/outline', '更新后要能回到更新前那一页')
  assert.equal(getBootMode(), 'update')
})

test('没有标记（网页版 / 老安装器）：什么都不动', () => {
  localStorage.clear()
  localStorage.setItem('nf:sync-token', 'tk-3')
  rememberPlace('/chapters')

  applyInstallMode(null)

  assert.equal(localStorage.getItem('nf:sync-token'), 'tk-3')
  assert.equal(readPlace(), '/chapters')
  assert.equal(getBootMode(), null)
})

test('位置记忆：登录页、法务页、只读分享、多级路由、外部链接都不记', () => {
  localStorage.clear()
  const bad = ['/login', '/privacy', '/terms', '/s/q53pk4', '/setting/world', 'https://x.cn/a', '', '/', '/Setting']
  for (const p of bad) {
    rememberPlace(p)
    assert.equal(localStorage.getItem('nf:where'), null, `不该记：${JSON.stringify(p)}`)
  }
})

test('位置记忆：正常页面存得下、读得回', () => {
  localStorage.clear()
  rememberPlace('/setting?tab=rules')
  assert.equal(readPlace(), '/setting?tab=rules')
  rememberPlace('/overview')
  assert.equal(readPlace(), '/overview')
})

test('位置记忆：本地被人写脏了也不认', () => {
  localStorage.clear()
  localStorage.setItem('nf:where', '/login')
  assert.equal(readPlace(), null, '登录页不能当「回来的地方」')
  localStorage.setItem('nf:where', 'javascript:alert(1)')
  assert.equal(readPlace(), null)
  clearPlace()
  assert.equal(localStorage.getItem('nf:where'), null)
})