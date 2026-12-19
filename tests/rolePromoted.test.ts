import './support'
import test from 'node:test'
import assert from 'node:assert/strict'

/* permission.ts 在模块级不碰 window，只在 notify / applyServerRoles 调用时访问。
   这里先挂一个最小 EventTarget 当 window，再 import，才能捕获提升事件。 */
const win = new EventTarget()
Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true })

const { applyServerRoles, ROLE_PROMOTED_EVENT } = await import('../src/lib/permission')

/**
 * 权限恢复（阶段 C / P2-8）：云端把某本书从 reader 提到 editor/owner 时，
 * 必须派发一个「专用」事件，让自动同步清掉 denied 并本会话内重试 —— 不用重启。
 * 不能复用 nf:role：那个每次拉列表、每次本机切视角都发，监听它重试会自我循环。
 */
test('reader → editor 提权才派发提升事件，且 detail 带 gid', () => {
  applyServerRoles([{ gid: 'promote-1', role: 'reader' }])
  const got: string[][] = []
  const onPromote = (e: Event) => got.push((e as CustomEvent<string[]>).detail)
  win.addEventListener(ROLE_PROMOTED_EVENT, onPromote)

  // 仍是 reader：没提升
  applyServerRoles([{ gid: 'promote-1', role: 'reader' }])
  assert.equal(got.length, 0, 'reader → reader 不该报提升')
  // 新出现的 gid：首次拉取本来就会推，不算提升
  applyServerRoles([{ gid: 'promote-1', role: 'reader' }, { gid: 'new-2', role: 'editor' }])
  assert.equal(got.length, 0, '首次出现的可写 gid 不算提升')
  // 真提升：reader → editor
  applyServerRoles([{ gid: 'promote-1', role: 'editor' }, { gid: 'new-2', role: 'editor' }])
  assert.equal(got.length, 1, '提升一次派发一次')
  assert.deepEqual(got[0], ['promote-1'], 'detail 只带真正提升的 gid')
  // reader → owner 也算
  applyServerRoles([{ gid: 'promote-1', role: 'owner' }, { gid: 'new-2', role: 'editor' }])
  assert.equal(got.length, 1, 'editor → owner 不算（本就可写）')

  win.removeEventListener(ROLE_PROMOTED_EVENT, onPromote)
})
