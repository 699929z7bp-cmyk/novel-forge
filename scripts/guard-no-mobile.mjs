#!/usr/bin/env node
/**
 * 守卫：全项目不许出现任何移动端相关的代码或数据。
 *
 * 这是一条硬规矩，不是「尽量」：墨稿是 Tauri 桌面应用，最小窗口 960×700，
 * 窄栏一律用容器查询（@container）处理，跟「手机 / 平板」没有半点关系。
 * 一旦有人又写 `sm:`、又加 viewport meta、又按 navigator.userAgent 分流，
 * 说明他脑子里装的是网页那一套，会把桌面版式拆坏 —— 在构建之前就拦下来。
 *
 * 查什么（每条都给出 why）：
 *   1. viewport meta（width=device-width / initial-scale）
 *      网页用来「适配手机」的第一件事；桌面应用加了它，Tauri 窗口会被当成浏览器视口缩放。
 *   2. 移动端识别：navigator.userAgent / userAgentData / maxTouchPoints / isMobile / isPhone / isTablet
 *      桌面端只有一个设备，不存在「判断是不是手机」这回事。
 *   3. 触摸事件：touchstart / touchmove / touchend / touchcancel
 *      桌面用 pointer 事件；写 touch* 等于假设有手指。
 *   4. 按输入设备形态分流：pointer: coarse / hover: none / safe-area-inset
 *   5. 小于 768px 的 @media (max-width: …)：那是手机竖屏宽度，桌面最小 960。
 *   6. Tailwind 视口前缀 sm: md: lg: xl: 2xl:（只在 className 的行、只在引号字符串里判，
 *      避免把 ui.tsx 里作为对象键的 `sm:` / `md:` 尺寸档误判）。
 *   7. 字面量 mobile / 手机 / 平板 / 移动端
 *
 * 用法：node scripts/guard-no-mobile.mjs → 干净退出 0，有命中退出 1 并列出 file:line。
 * 已挂在 npm run build 的 prebuild 上，构建前必过。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = process.cwd()
const SRC = join(ROOT, 'src')
const EXT = new Set(['.ts', '.tsx', '.css', '.html'])

const RULES = [
  {
    id: 'viewport-meta',
    re: /width\s*=\s*device-width|initial-scale\s*=/i,
    why: '视图口 meta 是给手机浏览器用的；桌面窗口不该被它缩放',
  },
  {
    id: 'mobile-detect',
    re: /\bnavigator\.(userAgent|userAgentData|platform|maxTouchPoints)\b|\b(isMobile|isPhone|isTablet|isTouchDevice)\b/i,
    why: '桌面只有一个设备，不需要「判断是不是手机」',
  },
  {
    id: 'touch-events',
    re: /\btouch(start|move|end|cancel)\b/i,
    why: '桌面用 pointer 事件；touch* 等于假设有手指',
  },
  {
    id: 'device-media',
    re: /pointer\s*:\s*coarse|hover\s*:\s*none|safe-area-inset/i,
    why: '按输入设备形态分流，是移动端适配的做法',
  },
  {
    id: 'phone-width',
    re: /@media[^{]*max-width\s*:\s*(\d{2,3})px/i,
    /** 只在宽度 < 768 时算命中：960 以上的 max-width 是桌面窄窗，允许 */
    check: (m) => Number(m[1]) < 768,
    why: '小于 768px 的媒体查询是手机竖屏宽度；桌面最小窗口 960，请用 @container',
  },
  {
    id: 'text-mobile',
    re: /\bmobile\b|手机|平板|移动端/i,
    why: '这个产品不做移动端，代码和文案里都不该出现',
  },
]

/** className 里才判的视口前缀（ui.tsx 的 sm:/md: 是尺寸档对象键，不是断点） */
const VIEWPORT_PREFIX = /(?:^|[\s"'`])(sm|md|lg|xl|2xl):/

function walk(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if (EXT.has(name.slice(name.lastIndexOf('.')))) out.push(p)
  }
  return out
}

const hits = []
for (const file of walk(SRC)) {
  const lines = readFileSync(file, 'utf8').split('\n')
  lines.forEach((line, i) => {
    const at = `${relative(ROOT, file).replace(/\\/g, '/')}:${i + 1}`
    for (const rule of RULES) {
      const m = line.match(rule.re)
      if (!m) continue
      if (rule.check && !rule.check(m)) continue
      hits.push({ at, id: rule.id, why: rule.why, text: line.trim().slice(0, 160) })
    }
    // 视口前缀只在带 className 的行上判，且必须落在引号字符串里
    if (/className/.test(line)) {
      for (const str of line.matchAll(/["'`]([^"'`]*)["'`]/g)) {
        if (VIEWPORT_PREFIX.test(str[1])) {
          hits.push({
            at,
            id: 'viewport-prefix',
            why: 'Tailwind 的 sm:/md:/lg: 按窗口宽度改结构；本产品按主栏宽度（@container）改结构',
            text: line.trim().slice(0, 160),
          })
          break
        }
      }
    }
  })
}

if (hits.length === 0) {
  console.log('guard-no-mobile: 干净，src/ 下没有任何移动端代码或数据。')
  process.exit(0)
}

console.error(`guard-no-mobile: 命中 ${hits.length} 处。这个产品是桌面应用，不许出现移动端的东西：\n`)
for (const h of hits) {
  console.error(`  ${h.at}  [${h.id}]`)
  console.error(`    ${h.text}`)
  console.error(`    为什么不行：${h.why}`)
}
console.error('\n改法：窄栏用 @container（容器查询），断点按主栏宽度而不是窗口宽度；')
console.error('      导出 HTML 不要塞 viewport meta；不要按 UA / 触摸能力分流。')
process.exit(1)
