/**
 * 四页移动端残留门禁（0.4.5 起）
 *
 * 只看源码，不起浏览器：断点类、横向滚动兜底、触控热区、视口单位、表格最小宽。
 * 跑法：node e2e/audit-four.mjs   （不需要 build，也不需要 dev server）
 */
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')

const FOUR = [
  ['总览', 'src/pages/OverviewPage.tsx'],
  ['项目库', 'src/pages/ProjectsPage.tsx'],
  ['运营', 'src/pages/OpsPage.tsx'],
  ['修订', 'src/pages/RevisionPage.tsx'],
]

let pass = 0
const fails = []
const check = (name, ok, detail) => {
  if (ok) {
    pass++
    console.log(`PASS  ${name}`)
  } else {
    fails.push(name)
    console.log(`FAIL  ${name}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`)
  }
}

/* changelog 是给人读的更新日志，正文里会照抄 tap / lg: 这些字样，不算用法 */
const TEXT_ONLY = ['src/lib/changelog.ts']

const count = (src, re) => (src.match(re) ?? []).length

/* 类名里的断点（` sm:px-6`），不误伤对象键（`md: '...'`）与汇编文案 */
const BREAK = /(?<=[\s"'`])(?:sm|md|lg|xl|2xl):[a-z[]|\bmin-\[/g

/* 1. 断点类：四页 0，全站 pages/components 也 0（960 是地板，不是断点） */
for (const [name, file] of FOUR) {
  check(`${name}：0 个断点类`, count(read(file), BREAK) === 0, count(read(file), BREAK))
}
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
const allSrc = walk(path.join(root, 'src')).filter((f) => /\.(tsx|ts)$/.test(f))
const breakFiles = allSrc
  .filter((f) => !TEXT_ONLY.includes(path.relative(root, f).split(path.sep).join('/')))
  .filter((f) => count(fs.readFileSync(f, 'utf8'), BREAK) > 0)
check('全站 src 无断点类', breakFiles.length === 0, breakFiles.map((f) => path.relative(root, f)))

/* 2. 四页不再用横向滚动兜底 */
for (const [name, file] of FOUR) {
  const n = count(read(file), /overflow-x-auto/g)
  check(`${name}：0 个 overflow-x-auto`, n === 0, n)
}

/* 3. 触控热区 / 触控反馈：全站 0 个 tap，四页 0 个 active: */
const tapFiles = allSrc
  .filter((f) => !TEXT_ONLY.includes(path.relative(root, f).split(path.sep).join('/')))
  .filter((f) => /\btap\b/.test(fs.readFileSync(f, 'utf8')))
check('全站 0 个 tap 触控热区', tapFiles.length === 0, tapFiles.map((f) => path.relative(root, f)))
check('index.css 已删 .tap 规则', !/\.tap\b/.test(read('src/index.css')))
for (const [name, file] of FOUR) {
  const n = count(read(file), /active:/g)
  check(`${name}：0 个 active: 触控反馈`, n === 0, n)
}

/* 4. 视口单位：四页 0 个 vw / vh */
for (const [name, file] of FOUR) {
  const src = read(file)
  const n = count(src, /\d(?:\.\d+)?(?:vw|vh)\b|\[(?:min|max)-h?[^\]]*vh\]/g)
  check(`${name}：0 个 vw/vh`, n === 0, n)
}

/* 5. 表格最小宽 ≤ 560（960 可用宽约 640） */
for (const [name, file] of FOUR) {
  const src = read(file)
  const widths = [...src.matchAll(/minWidth=\{(\d+)\}/g)].map((m) => Number(m[1]))
  check(`${name}：表格最小宽 ≤ 560（${widths.join(' / ') || '无表格'}）`, widths.every((w) => w <= 560), widths)
}

/* 6. flex-wrap 只做记录，用来盯住以后的回流（不是硬断言） */
for (const [name, file] of FOUR) {
  console.log(`INFO  ${name}：flex-wrap ${count(read(file), /flex-wrap/g)} 处`)
}

/* 7. 删掉移动端后不能留下窄屏口吻的注释 */
for (const [name, file] of FOUR) {
  check(`${name}：没有残留的窄屏注释`, !/窄屏|移动端|手机/.test(read(file)))
}

/* 8. 修订页的两笔状态必须跟着书走（0.4.7）：页面组件里不许再往 localStorage 写 */
for (const [name, file] of [
  ['修订', 'src/pages/RevisionPage.tsx'],
  ['修订·文风', 'src/components/StylePanel.tsx'],
]) {
  const n = count(read(file), /localStorage\.setItem/g)
  check(`${name}：不再往 localStorage 写状态`, n === 0, n)
}
check(
  '迁移模块只删不写（旧键搬完即清）',
  count(read('src/lib/legacyLocalState.ts'), /localStorage\.setItem/g) === 0,
)

if (fails.length) {
  console.log(`\n${fails.length} 项未通过`)
  process.exit(1)
}
console.log(`\n===== ${pass}/${pass} PASS =====`)
