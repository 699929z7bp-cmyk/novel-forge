/**
 * npm run audit —— 一条命令跑完审查里的可自动化部分：
 *   1. 15 页冒烟（任何页面异常即判红）
 *   2. 冷启动体积与首屏耗时（超预算即判红）
 *
 * 不在这里跑的（各有专门入口）：
 *   - 数据往返（导出 → 导入）：npm test 里的 gid-roundtrip 用例；要真实备份就跑
 *     NF_REAL_BACKUP=<路径> npm test
 *   - 交互契约（IME / 长按修饰键 / 弹层）：npm run test:e2e:interactions
 *   - 双页同步：npm run test:e2e
 */
import { openBrowser, startPreview } from './harness.mjs'
import { runPages } from './pages.mjs'
import { runFirstLoad } from './firstload.mjs'

const PORT = Number(process.env.NF_AUDIT_PORT ?? 4177)
/**
 * 首屏预算（2026-12-19 阶段 F 校准）：
 * 首屏实测约 1.0~1.4s，预算 2200ms 不变；
 * JS 基线由 12-08 的约 130KB 涨到 202.8KB（阶段 A–D 陆续把 sync / 权限 / 账本 /
 * 授权恢复等模块接进首屏同步依赖），预算从 180 校准到 210（实测 + 约 3.5% 余量）。
 * 校准不是为了刷绿：护栏继续盯住「在 202.8 基线之上再涨」的回归。
 * 若日后把首屏依赖改异步、JS 降下来，应同步把这里调回贴近新基线。
 */
const BUDGET = { firstScreenMs: 2200, jsTransferKB: 210 }

const preview = startPreview(PORT)
process.on('exit', preview.stop)
await preview.ready

const browser = await openBrowser()
const fail = []
try {
  const pages = await runPages(browser, preview.base)
  console.log('\n== 15 页冒烟 ==')
  console.log('route'.padEnd(14) + 'openMs'.padStart(7) + '控件'.padStart(6) + '正文长度'.padStart(9) + '  异常')
  for (const r of pages.rows) {
    console.log(
      r.route.padEnd(14) +
        String(r.openMs).padStart(7) +
        String(r.controls).padStart(6) +
        String(r.textLen).padStart(9) +
        '  ' +
        (r.errors.length ? `✗ ${r.errors[0]}` : '✓'),
    )
  }
  console.log(`侧栏字数：${pages.words}（${pages.rows.length} 页全部走完）`)
  if (pages.bad.length) fail.push(`${pages.bad.length} 个页面报异常：${pages.bad.map((r) => r.route).join('、')}`)

  const first = await runFirstLoad(browser, preview.base)
  console.log('\n== 冷启动 ==')
  console.log(`首屏 ${first.firstScreenMs}ms（预算 ${BUDGET.firstScreenMs}ms）｜请求 ${first.requests} 个`)
  console.log(
    `JS 传输 ${first.jsTransferKB}KB（预算 ${BUDGET.jsTransferKB}KB）｜CSS ${first.cssTransferKB}KB｜合计 ${first.allTransferKB}KB`,
  )
  console.log(`最大三项：${first.biggest.join('  ')}`)
  if (first.firstScreenMs > BUDGET.firstScreenMs) fail.push(`首屏 ${first.firstScreenMs}ms 超预算`)
  if (first.jsTransferKB > BUDGET.jsTransferKB) fail.push(`JS 传输 ${first.jsTransferKB}KB 超预算`)
} finally {
  await browser.close()
  preview.stop()
}

if (fail.length) {
  console.error(`\n审计未通过：\n- ${fail.join('\n- ')}`)
  process.exit(1)
}
console.log('\n审计通过')
