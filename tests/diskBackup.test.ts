import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import {
  daysSinceDiskBackup,
  diskBackupDir,
  ensureDailyDiskBackup,
  isDesktop,
  lastDiskBackupAt,
  listDiskBackups,
  saveDiskBackup,
} from '../src/lib/diskBackup'
import { hostOf } from '../src/lib/cloudHealth'

// 测试打包后跑在临时目录里（esbuild），只能按 cwd 找项目根
const root = process.cwd()
const read = (p: string) => readFileSync(path.join(root, p), 'utf8')

const AT = 'nf:disk-backup-at'

test('非桌面环境安静降级，不抛异常', async () => {
  assert.equal(isDesktop(), false)
  assert.equal(await diskBackupDir(), null)
  assert.deepEqual(await listDiskBackups(), [])
  assert.equal(await saveDiskBackup(), null)
  await ensureDailyDiskBackup()
})

test('距上次落盘天数：没落过 / 今天 / 三天前 / 脏值', () => {
  localStorage.removeItem(AT)
  assert.equal(lastDiskBackupAt(), null)
  assert.equal(daysSinceDiskBackup(), null)

  const now = Date.now()
  localStorage.setItem(AT, String(now))
  assert.equal(daysSinceDiskBackup(now), 0)
  assert.equal(lastDiskBackupAt(), now)

  localStorage.setItem(AT, String(now - 3 * 86_400_000))
  assert.equal(daysSinceDiskBackup(now), 3)

  localStorage.setItem(AT, 'not-a-number')
  assert.equal(lastDiskBackupAt(), null)
  assert.equal(daysSinceDiskBackup(now), null)
  localStorage.removeItem(AT)
})

test('hostOf：正常网址取主机，畸形输入原样返回', () => {
  assert.equal(hostOf('https://abc.example.com/v1'), 'abc.example.com')
  assert.equal(hostOf('http://127.0.0.1:8799'), '127.0.0.1:8799')
  assert.equal(hostOf('not a url'), 'not a url')
})

test('Rust 命令与前端调用是同一组，且都注册进了 invoke_handler', () => {
  const rust = read('src-tauri/src/lib.rs')
  const ts = read('src/lib/diskBackup.ts')
  const cmds = ['backup_save_to_disk', 'backup_list_on_disk', 'backup_read_from_disk', 'backup_dir_path']
  for (const c of cmds) {
    assert.ok(rust.includes(`async fn ${c}`) || rust.includes(`fn ${c}`), `Rust 要有 ${c}`)
    assert.ok(rust.includes(c), `${c} 要注册`)
    assert.ok(ts.includes(`'${c}'`), `前端要调 ${c}`)
  }
  const handler = rust.slice(rust.indexOf('tauri::generate_handler!['))
  for (const c of cmds) assert.ok(handler.includes(c), `${c} 要在 invoke_handler 里`)

  // 安全护栏：文件名白名单与原子落盘不能被删
  assert.ok(rust.includes('check_backup_name'), '要有文件名白名单')
  assert.ok(rust.includes('prune_backups'), '要有旧备份清理')
  assert.ok(rust.includes('.tmp'), '要先写临时文件再改名')
})

test('契约：每日自动落盘已接入启动、设置键已登记、网关逃生卡已挂上', () => {
  assert.ok(read('src/main.tsx').includes('ensureDailyDiskBackup()'), '启动要触发每日落盘')
  const registry = read('src/lib/settingsRegistry.ts')
  for (const k of ['nf:disk-backup-day', 'nf:disk-backup-at', 'nf:disk-backup-error']) {
    assert.ok(registry.includes(`'${k}'`), `${k} 要在 NOT_SETTINGS 里`)
  }
  assert.ok(read('src/components/SyncPanel.tsx').includes('<CloudHealthCard />'), '同步页要有逃生卡')
  const health = read('src/components/CloudHealthCard.tsx')
  assert.ok(health.includes("tab=data"), '不可达时要能跳到数据与备份')
  assert.ok(health.includes("tab=advanced"), '不可达时要能跳到服务器地址')
  const auto = read('src/lib/autosync.ts')
  assert.ok(auto.includes('authFailures'), '401 不能一轮就判登录过期')
})
