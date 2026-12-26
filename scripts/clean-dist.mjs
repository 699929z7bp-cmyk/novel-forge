/**
 * build 前清 dist。
 *
 * 为什么需要它：vite 的 emptyOutDir 用 rimraf 删目录，在这台机器的 H 盘上删
 * `dist/library`（目录里还有 37 个文件）会随机报 ENOTEMPTY，而 vite 不重试，
 * 于是 `npm run build` 变成看运气——门禁里连着断过两次。
 *
 * 三级策略，逐级降级：
 *   1) fs.rmSync(recursive) 带重试；
 *   2) 自底向上逐文件 unlink、逐目录 rmdir，每一步都重试；
 *   3) 还删不掉就整目录 rename 到 .trash/ 挪开（同卷 rename 几乎不会失败），
 *      构建照常继续；.trash 在下次构建开头顺手清一遍，清不掉也不拦构建。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TRASH = path.join(ROOT, '.trash')
const TARGETS = ['dist']

/* 这台机器上还留着历史构建的空壳（内容早清空了，目录名还在）：一并挪走。
   安装包目录（dist-installer）是产物，不动。 */
const KEEP = new Set(['dist-installer'])
for (const n of fs.readdirSync(ROOT)) {
  if (KEEP.has(n)) continue
  if (!/^dist-(stuck-|broken)/.test(n)) continue
  TARGETS.push(n)
}

const wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/** 反复试一个可能瞬时失败的操作（ENOTEMPTY / EBUSY / EPERM 都是「再等一下就好」） */
function retry(fn, tries = 8, gap = 200) {
  for (let i = 0; i < tries; i++) {
    try {
      fn()
      return true
    } catch {
      if (i === tries - 1) return false
      wait(gap)
    }
  }
  return false
}

/** 自底向上清：先删文件，再删空目录（对「目录已空但仍报 ENOTEMPTY」最有效） */
function walkDelete(dir) {
  let entries = []
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return true
  }
  for (const e of entries) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walkDelete(p)
    else retry(() => fs.unlinkSync(p))
  }
  return retry(() => fs.rmdirSync(dir))
}

/* 上次没删掉的垃圾，顺手再试一次；删不掉只报数，不影响本次构建 */
if (fs.existsSync(TRASH)) {
  let left = 0
  for (const e of fs.readdirSync(TRASH)) {
    const p = path.join(TRASH, e)
    if (!retry(() => fs.rmSync(p, { recursive: true, force: true, maxRetries: 3, retryDelay: 120 }), 2, 120)) left++
  }
  if (left) console.log(`.trash 里还剩 ${left} 份旧产物，删不掉（不影响构建）`)
}

for (const name of TARGETS) {
  const dir = path.join(ROOT, name)
  if (!fs.existsSync(dir)) continue

  let ok = retry(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }), 4, 250) && !fs.existsSync(dir)
  if (!ok) {
    walkDelete(dir)
    ok = !fs.existsSync(dir)
  }
  if (!ok) {
    fs.mkdirSync(TRASH, { recursive: true })
    const away = path.join(TRASH, `${name}-${Date.now()}`)
    ok = retry(() => fs.renameSync(dir, away), 4, 250)
    if (ok) console.log(`挪走 ${name} → .trash/（删不掉，构建继续）`)
  }
  console.log(ok ? `清空 ${name}` : `✗ 仍清不掉 ${name}`)
  if (!ok) process.exit(1)
}
