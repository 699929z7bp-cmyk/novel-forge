/**
 * 伏笔簿页移动端残留 + 结构门禁（0.6.0 起，批次 F）
 *
 * 只看源码，不起浏览器：
 *   1. 移动端残留（断点类 / 横向滚动兜底 / 触控反馈 / 视口单位 / 窄屏口吻）
 *   2. 本批确认过的结构事实不许回退（时间轴死宽、嵌套按钮、空态三支、章号可跳）
 *   3. 可测性：界面上的关键节点都有 data-testid，spec 不靠文案定位
 *   4. CSV 与人物清单同一套骨架（BOM + 行尾 CRLF + 作品名前缀）
 *
 * 跑法：node e2e/audit-fs.mjs
 */
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')

const PAGE = read('src/pages/ForeshadowPage.tsx')
const CSV = read('src/lib/export/foreshadow.ts')
const FILES = [
  ['伏笔簿页', PAGE],
  ['伏笔 CSV 导出', CSV],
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
const count = (src, re) => (src.match(re) ?? []).length
const BREAK = /(?<=[\s"'`])(?:sm|md|lg|xl|2xl):[a-z[]|\bmin-\[/g
const VIEWPORT = /\d(?:\.\d+)?(?:vw|vh)\b|\[(?:min|max)-[wh]?[^\]]*(?:vw|vh)[^\]]*\]/g

for (const [name, src] of FILES) {
  check(`${name}：0 个断点类`, count(src, BREAK) === 0, count(src, BREAK))
  check(`${name}：0 个 overflow-x-auto`, count(src, /overflow-x-auto/g) === 0, count(src, /overflow-x-auto/g))
  check(`${name}：0 个 active: 触控反馈`, count(src, /active:/g) === 0, count(src, /active:/g))
  check(`${name}：0 个 vw/vh`, count(src, VIEWPORT) === 0, count(src, VIEWPORT))
  check(`${name}：0 个 tap 热区`, count(src, /\btap\b/g) === 0, count(src, /\btap\b/g))
  check(`${name}：没有窄屏口吻的注释`, !/窄屏|移动端|手机/.test(src))
}

/* ---- 结构：本批确认过的实事不许回退 ---- */
check('时间轴没有写死的 minWidth（C 批删掉的 498 死值）', !/minWidth/.test(PAGE))
check('时间轴没有 overflow-x-auto（C 批删掉的横向滚动层）', !/overflow-x-auto/.test(PAGE))
{
  const rowStart = PAGE.indexOf('data-testid={`nf-fs-row-')
  const seg = PAGE.slice(rowStart, PAGE.indexOf('{expanded && (', rowStart))
  check('行结构：toggle 按钮先关掉，章号按钮在它后面', seg.indexOf('</button>') > 0 && seg.indexOf('章埋') > seg.indexOf('</button>'), {
    closeAt: seg.indexOf('</button>'),
    plantAt: seg.indexOf('章埋'),
  })
  check('行内章号是真按钮（点了跳正文）', /navigate\(`\/manuscript\?index=\$\{draft\.planChapter\}`\)/.test(seg))
}
check('每行只占一个 Tab 停靠点：章号按钮 tabIndex=-1', (PAGE.match(/tabIndex=\{-1\}/g) ?? []).length >= 2)
check('行容器接管 ← →，章号可用方向键进入', /e\.key !== 'ArrowRight' && e\.key !== 'ArrowLeft'/.test(PAGE))
check('空库空态有「+ 埋第一条」入口', PAGE.includes('+ 埋第一条'))
check('筛空空态给出「清空筛选」出口', PAGE.includes('当前筛选没有结果'))
check('删掉「这一栏是空的」这种废话', !PAGE.includes('这一栏是空的'))
check('空库 NextStep 只说一件事', PAGE.includes(`? [{ label: '先记第一条伏笔', ok: false }]`))
check('搜索占位符不再重复总数', !/placeholder="[^"]*（共/.test(PAGE))

/* ---- 可测性：spec 靠 testid 定位，不靠文案 ---- */
const TESTIDS = [
  'nf-fs-page',
  'nf-fs-readonly',
  'nf-fs-toolbar',
  'nf-fs-tabs',
  'nf-fs-search',
  'nf-fs-list',
  'nf-fs-timeline',
  'nf-fs-row-',
  'nf-fs-group-',
]
for (const id of TESTIDS) check(`有 data-testid="${id}"`, PAGE.includes(`data-testid="${id}"`) || PAGE.includes(`\`${id}\${`))

/* ---- CSV 与人物清单同一套骨架（X6） ---- */
check('CSV 带 UTF-8 BOM', /0xef, 0xbb, 0xbf/.test(CSV))
check('CSV 行尾是 CRLF 且结尾补换行', /join\('\\r\\n'\) \+ '\\r\\n'/.test(CSV))
check('CSV 文件名带作品名前缀 + 时间戳', /safe\(projectTitle\)/.test(CSV) && /stamp\(\)/.test(CSV))
check('CSV 表头 8 列，含「计划回收章 / 实际回收章」', /'计划回收章'/.test(CSV) && /'实际回收章'/.test(CSV))

if (fails.length) {
  console.log(`\n${fails.length} 项未通过`)
  process.exit(1)
}
console.log(`\n===== ${pass}/${pass} PASS =====`)
