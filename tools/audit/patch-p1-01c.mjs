import fs from 'node:fs'
import path from 'node:path'
const ROOT = 'F:/新 小说工作台/src'
const edits = []
function must(file, oldText, newText) {
  const p = path.join(ROOT, file)
  const src = fs.readFileSync(p, 'utf8')
  const n = src.split(oldText).length - 1
  if (n !== 1) throw new Error(`[${file}] expected 1 match, got ${n}:\n${oldText.slice(0, 90)}`)
  edits.push({ p, src, oldText, newText })
}
const F = 'pages/ChapterPlanPage.tsx'

// 1. 表格容器接上滚动回调
must(
  F,
  `          <ScrollFade
            className="max-h-[clamp(16rem,calc(100dvh-18rem),48rem)] overflow-auto overscroll-contain thin-scroll"
          >`,
  `          <ScrollFade
            onScroll={onTableScroll}
            className="max-h-[clamp(16rem,calc(100dvh-18rem),48rem)] overflow-auto overscroll-contain thin-scroll"
          >`,
)

// 2. tbody：上下占位行 + 只渲染窗口内的分组
must(
  F,
  `              <tbody>
                {shownGroups.map((g, gi) => (
                  <Fragment key={g.volume?.id ?? \`rest-\${gi}\`}>
                    {hasRanges && (`,
  `              <tbody>
                {topH > 0 && (
                  <tr aria-hidden style={{ height: topH }}>
                    <td colSpan={12} className="border-0 p-0" />
                  </tr>
                )}
                {shownGroups.map((g, gi) => {
                  // 只渲染窗口内的行；整卷都在窗口外就整块跳过，别让 React 白跑两千次
                  const base = layout.starts[gi] + (hasRanges ? 1 : 0)
                  const headIdx = layout.starts[gi]
                  const headIn = hasRanges && headIdx >= ws && headIdx < we
                  const from = Math.max(0, ws - base)
                  const to = Math.min(g.chapters.length, we - base)
                  if (to <= from && !headIn) return null
                  return (
                  <Fragment key={g.volume?.id ?? \`rest-\${gi}\`}>
                    {hasRanges && headIn && (`,
)

// 3. 卷首行固定高度
must(
  F,
  `                      <tr className="bg-paper-deep/45">`,
  `                      <tr className="bg-paper-deep/45" style={{ height: HEAD_H }}>`,
)

// 4. 章节行按窗口切片
must(
  F,
  `                    {g.chapters.map((row) => {
                      const words = countWords(row.content)
                      return (`,
  `                    {g.chapters.slice(from, to).map((row) => {
                      const words = countWords(row.content)
                      return (`,
)

// 5. 行高 + 章号标记（回车下移、新增后定位要用）
must(
  F,
  `                        <tr
                          key={row.id}
                          id={\`ch-\${row.index}\`}`,
  `                        <tr
                          key={row.id}
                          id={\`ch-\${row.index}\`}
                          data-ch={row.index}
                          style={{ height: ROW_H }}`,
)

// 6. 收尾：补底部占位行
must(
  F,
  `                  </Fragment>
                ))}
              </tbody>`,
  `                  </Fragment>
                  )
                })}
                {botH > 0 && (
                  <tr aria-hidden style={{ height: botH }}>
                    <td colSpan={12} className="border-0 p-0" />
                  </tr>
                )}
              </tbody>`,
)

// 7. 窄屏卡片只在窄屏渲染 / 宽屏表格只在宽屏渲染
must(
  F,
  `          {visible.length > 0 && (
          <>
          <div className="space-y-2 md:hidden">`,
  `          {visible.length > 0 && (
          <>
          {!wide && (
          <div className="space-y-2 md:hidden">`,
)

must(
  F,
  `                })}
              </Fragment>
            ))}
          </div>

          <div className="hidden overflow-hidden rounded-xl border border-line bg-surface md:block">`,
  `                })}
              </Fragment>
            ))}
          </div>
          )}

          {wide && (
          <div className="overflow-hidden rounded-xl border border-line bg-surface md:block">`,
)

must(
  F,
  `            </table>
          </ScrollFade>
          </div>`,
  `            </table>
          </ScrollFade>
          </div>
          )}`,
)

console.log('stage3 ok', edits.length)
for (const e of edits) fs.writeFileSync(e.p, e.src.replace(e.oldText, e.newText), 'utf8')
