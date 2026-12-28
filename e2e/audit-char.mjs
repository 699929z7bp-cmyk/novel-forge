/**
 * 人物谱系页移动端残留门禁（0.5.5 起，批次 F）
 *
 * 只看源码，不起浏览器：断点类、横向滚动兜底、触控反馈、视口单位、窄屏口吻。
 * 名单只收"这一页自己的文件"，公共组件（EntityList / ui）由 audit-four 全站口径兜。
 *
 * 跑法：node e2e/audit-char.mjs
 */
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')

const FILES = [
  ['人物谱系页', 'src/pages/CharacterPage.tsx'],
  ['关系图', 'src/components/RelationGraph.tsx'],
  ['关系区', 'src/components/RelationEditor.tsx'],
  ['关系演进', 'src/components/RelationTimeline.tsx'],
  ['冲突矩阵', 'src/components/ConflictMatrix.tsx'],
  ['人物档案弹窗', 'src/components/CharacterDialog.tsx'],
  ['从正文反推弹窗', 'src/components/CharacterReverseDialog.tsx'],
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
/** `[min(92vw,880px)]` / `max-h-[42vh]` 这类任意值里的视口单位 */
const VIEWPORT = /\d(?:\.\d+)?(?:vw|vh)\b|\[(?:min|max)-[wh]?[^\]]*(?:vw|vh)[^\]]*\]/g

for (const [name, file] of FILES) {
  const src = read(file)
  check(`${name}：0 个断点类`, count(src, BREAK) === 0, count(src, BREAK))
  check(`${name}：0 个 overflow-x-auto`, count(src, /overflow-x-auto/g) === 0, count(src, /overflow-x-auto/g))
  check(`${name}：0 个 active: 触控反馈`, count(src, /active:/g) === 0, count(src, /active:/g))
  check(`${name}：0 个 vw/vh`, count(src, VIEWPORT) === 0, count(src, VIEWPORT))
  check(`${name}：0 个 tap 热区`, count(src, /\btap\b/g) === 0, count(src, /\btap\b/g))
  check(`${name}：没有窄屏口吻的注释`, !/窄屏|移动端|手机/.test(src))
}

/* 冲突矩阵的固定行高：960 下要装得下焦点圈 */
check('冲突矩阵最大高是像素值（不跟视口走）', /maxHeight: 520/.test(read('src/components/ConflictMatrix.tsx')))
check('关系列表最大高是像素值（不跟视口走）', /max-h-\[300px\]/.test(read('src/components/RelationEditor.tsx')))

if (fails.length) {
  console.log(`\n${fails.length} 项未通过`)
  process.exit(1)
}
console.log(`\n===== ${pass}/${pass} PASS =====`)
