import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { restorePlanFromCloud } from '../src/lib/licenseRestore'
import { loadPlan } from '../src/lib/license'

const root = process.cwd()
const read = (p: string) => readFileSync(path.join(root, p), 'utf8')

/**
 * 授权档位恢复（阶段 C / P2-7）：权益页已从导航隐藏，必须有两个入口补上恢复——
 * ① App 启动（本机记着令牌）② 登录 / 注册成功后。
 */
test('授权档位恢复接在启动与登录成功两处', () => {
  const app = read('src/App.tsx')
  assert.ok(app.includes('restorePlanFromCloud()'), 'App 启动时要恢复档位')

  const auth = read('src/pages/AuthPage.tsx')
  const pos = auth.indexOf('await bringBack()')
  assert.ok(pos > 0, '登录成功流程里有载入云端书')
  assert.ok(
    auth.includes('restorePlanFromCloud()', pos),
    '登录 / 注册成功后要恢复新账号的档位（在 bringBack 之后）',
  )
})

test('未登录时恢复静默失败，不改动本机档位', async () => {
  localStorage.removeItem('nf:sync-token')
  const before = loadPlan()
  const ok = await restorePlanFromCloud()
  assert.equal(ok, false, '未登录不该恢复')
  assert.equal(loadPlan(), before, '本机档位不被改动')
})

test('传入无效状态时不写库，有效状态才由单一真源写回', async () => {
  // 权益页传入的已知状态：无效 → 不写
  const okBad = await restorePlanFromCloud({ valid: false, reason: 'none' })
  assert.equal(okBad, false)
  // 有效状态：走单一真源写回并刷新为正 Nuts 档位（这里用 free 验证确实被写入）
  const okGood = await restorePlanFromCloud({ valid: true, plan: 'free' })
  assert.equal(okGood, true)
  assert.equal(loadPlan(), 'free', '有效状态写回本机展示层')
  // 恢复完成后还原，避免污染同文件其他测试
  localStorage.setItem('nf:plan', 'studio')
})
