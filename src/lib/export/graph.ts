/**
 * 关系图导出（B10 / C-P1-9）：把页面上的那张 SVG 变成能发出去的 PNG / SVG。
 *
 * 两个坑必须在这里解决，不能推给使用者：
 *   1. 图里的颜色全是 `var(--color-…)`（跟着纸感/夜读主题走）。直接序列化出去的 SVG
 *      在没有那套 CSS 变量的地方会变成一片黑 —— 所以导出前按当前主题把变量**解析成字面色值**；
 *   2. SVG 只有 viewBox、没有宽高，图片渲染器会按 300×150 画。导出时补上宽高与白底，
 *      SVG 也不是透明的（贴进文档/微信才不会变成一团黑）。
 */
import type { BuiltFile } from './types'

const NS = 'http://www.w3.org/2000/svg'

const safe = (s: string): string =>
  s
    .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60) || '未命名作品'

const stamp = (): string => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
}

/** 把 `var(--x, fallback)` 换成当前主题下的字面色值 */
export function resolveVars(value: string, read: (name: string) => string): string {
  return value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^)]*))?\)/g, (_, name: string, fallback?: string) => {
    const v = read(name).trim()
    if (v) return v
    return (fallback ?? '').trim() || 'none'
  })
}

export interface GraphImage {
  /** 完整、可直接落盘的 SVG 文本（带 xml 声明） */
  text: string
  width: number
  height: number
}

/** 克隆 → 解析颜色 → 补宽高与白底 → 序列化 */
export function serializeGraph(svg: SVGSVGElement): GraphImage {
  const vb = (svg.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number)
  const width = Number.isFinite(vb[2]) && vb[2] > 0 ? vb[2] : svg.clientWidth || 760
  const height = Number.isFinite(vb[3]) && vb[3] > 0 ? vb[3] : svg.clientHeight || 340

  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', NS)
  clone.setAttribute('width', String(width))
  clone.setAttribute('height', String(height))
  clone.setAttribute('viewBox', `${vb[0] ?? 0} ${vb[1] ?? 0} ${width} ${height}`)

  const root = getComputedStyle(document.documentElement)
  const read = (name: string) => root.getPropertyValue(name)
  const bg = root.getPropertyValue('--color-surface').trim() || '#ffffff'

  const all: Element[] = [clone, ...Array.from(clone.querySelectorAll('*'))]
  for (const el of all) {
    for (const attr of ['fill', 'stroke']) {
      const v = el.getAttribute(attr)
      if (v && v.includes('var(')) el.setAttribute(attr, resolveVars(v, read))
    }
    const style = el.getAttribute('style')
    if (style && style.includes('var(')) el.setAttribute('style', resolveVars(style, read))
  }
  // 字体：SVG 里没有 font-family 就用页面上的那一套，否则中文会掉成衬线体
  if (!clone.getAttribute('font-family')) {
    clone.setAttribute('font-family', getComputedStyle(svg).fontFamily || 'system-ui, sans-serif')
  }

  // 白底（垫在最下面，盖住整个 viewBox）
  const rect = document.createElementNS(NS, 'rect')
  rect.setAttribute('x', String(vb[0] ?? 0))
  rect.setAttribute('y', String(vb[1] ?? 0))
  rect.setAttribute('width', String(width))
  rect.setAttribute('height', String(height))
  rect.setAttribute('fill', bg)
  clone.insertBefore(rect, clone.firstChild)

  const text = `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`
  return { text, width, height }
}

/** SVG 文本 → PNG 字节（scale=2 给到 2 倍图，贴进文档不糊） */
export async function svgToPng(image: GraphImage, scale = 2): Promise<Uint8Array> {
  const blob = new Blob([image.text], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.decoding = 'sync'
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('图渲染失败：导出中止'))
      img.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(image.width * scale)
    canvas.height = Math.round(image.height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('这台机器不支持画布导出')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!out) throw new Error('PNG 生成失败：导出中止')
    return new Uint8Array(await out.arrayBuffer())
  } finally {
    URL.revokeObjectURL(url)
  }
}

function save(file: BuiltFile): void {
  const view = new Uint8Array(file.bytes)
  const blob = new Blob([view.buffer as ArrayBuffer], { type: file.mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportGraphSvg(svg: SVGSVGElement, projectTitle: string): BuiltFile {
  const image = serializeGraph(svg)
  const file: BuiltFile = {
    name: `${safe(projectTitle)}-人物关系图-${stamp()}.svg`,
    mime: 'image/svg+xml;charset=utf-8',
    bytes: new TextEncoder().encode(image.text),
  }
  save(file)
  return file
}

export async function exportGraphPng(svg: SVGSVGElement, projectTitle: string): Promise<BuiltFile> {
  const image = serializeGraph(svg)
  const file: BuiltFile = {
    name: `${safe(projectTitle)}-人物关系图-${stamp()}.png`,
    mime: 'image/png',
    bytes: await svgToPng(image),
  }
  save(file)
  return file
}
