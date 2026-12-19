import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { getBaseUrl, CLOUD_BASE } from '../src/lib/cloud'
import { listEnvs, upsertEnv, removeEnv, switchEnv, activeEnvName } from '../src/lib/cloudEnvs'

const KEY = 'nf:cloud-envs'

test('多环境：增删与同名覆盖，坏数据不炸界面', () => {
  localStorage.removeItem(KEY)
  assert.deepEqual(listEnvs(), [])

  upsertEnv('备用', 'https://bak.example.com/')
  upsertEnv('本机', 'http://127.0.0.1:8787')
  assert.equal(listEnvs().length, 2)
  assert.equal(listEnvs()[0].url, 'https://bak.example.com', '尾斜杠要去掉')

  // 同名覆盖：大小写不敏感，不产生重复
  upsertEnv('备用', 'https://bak2.example.com')
  assert.equal(listEnvs().length, 2)
  assert.equal(listEnvs().find((e) => e.name === '备用')?.url, 'https://bak2.example.com')

  removeEnv('备用')
  assert.deepEqual(listEnvs().map((e) => e.name), ['本机'])

  // 坏数据兜底
  localStorage.setItem(KEY, '{ 不是 JSON')
  assert.deepEqual(listEnvs(), [])
  localStorage.setItem(KEY, JSON.stringify([{ name: 'x', url: 'ftp://bad' }, null, { name: 'y' }]))
  assert.deepEqual(listEnvs(), [], '非 http(s) 或缺 url 的都过滤掉')
})

test('多环境：切换改当前地址、高亮正在用、找不到返回 false', () => {
  localStorage.removeItem(KEY)
  localStorage.removeItem('nf:cloud-base')
  upsertEnv('备用', 'https://bak.example.com')

  // 切换前高亮为空（默认云端地址不在列表里）
  assert.equal(activeEnvName(), null)
  assert.equal(switchEnv('不存在的环境'), false)

  assert.equal(switchEnv('备用'), true)
  assert.equal(getBaseUrl(), 'https://bak.example.com')
  assert.equal(activeEnvName(), '备用')

  // 清理：恢复默认，别把测试状态带出去
  localStorage.removeItem(KEY)
  localStorage.removeItem('nf:cloud-base')
  assert.equal(getBaseUrl(), CLOUD_BASE)
})
