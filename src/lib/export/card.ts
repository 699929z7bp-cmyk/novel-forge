/**
 * 名片图导出（U-9）：人物卡 / 势力卡 / 境界图。
 *
 * 为什么不截图：这页的长相随密度、主题、窗口宽度变，截出来的图每次都不同，
 * 也没法当宣发素材（一张 1440 宽的半透明截图放小红书很糊）。这里用 canvas 自己排：
 * 固定 900×自适应、2 倍像素、浅底深字，导出的就是一张能直接发出去的卡。
 *
 * 也不引任何绘图库：只用 rect / fillText / 圆角路径，免得为一张图拖进几十 KB。
 */
import type { BuiltFile } from './types'

export interface CardLine {
  label: string
  value: string
}

export interface CardInput {
  /** 顶部小字：项目名 / 「人物卡」这类归属说明 */
  kicker: string
  title: string
  /** 标题下的一行：功能位 / 类型 / 等级数 */
  sub?: string
  lines: CardLine[]
  footer?: string
}

export const CARD_W = 900
export const CARD_PAD = 56

/** 一行能放多少「字符宽度」：中文算 1，西文数字算 0.55 */
export function visualWidth(text: string): number {
  let w = 0
  for (const ch of text) w += /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch) ? 1 : 0.55
  return w
}

/** 按可视宽度折行（不切英文单词，中文逐字断） */
export function wrapText(text: string, maxWidth: number): string[] {
  const out: string[] = []
  let cur = ''
  let w = 0
  for (const ch of text) {
    const cw = visualWidth(ch)
    if (w + cw > maxWidth && cur) {
      out.push(cur)
      cur = ch
      w = cw
    } else {
      cur += ch
      w += cw
    }
  }
  if (cur) out.push(cur)
  return out.length ? out : ['']
}

/** 卡片高度：随行数与折行数变，导出前先算出来（纯函数，好测） */
export function cardHeight(input: CardInput, width = CARD_W): number {
  const inner = width - CARD_PAD * 2
  const labelW = 96
  let h = CARD_PAD + 30 + 52 + (input.sub ? 34 : 0) + 28
  for (const l of input.lines) {
    const rows = wrapText(l.value || '（空）', (inner - labelW) / 17)
    h += Math.max(1, rows.length) * 30 + 14
  }
  h += input.footer ? 46 : 0
  return Math.round(h + CARD_PAD)
}

const FONT_STACK = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif'

/** 把一张卡画在画布上「从 top 开始、高 height」的那一段（单张和拼长图共用一套画法） */
function paintCard(ctx: CanvasRenderingContext2D, input: CardInput, top: number, height: number) {
  const width = CARD_W
  // 底：浅纸色 + 顶部一条品牌色，深色主题下也照这个来（导出物要能当素材，不跟主题变）
  ctx.fillStyle = '#faf8f4'
  ctx.fillRect(0, top, width, height)
  ctx.fillStyle = '#2f6b57'
  ctx.fillRect(0, top, width, 6)

  const inner = width - CARD_PAD * 2
  let y = top + CARD_PAD

  ctx.fillStyle = '#7c7a74'
  ctx.font = `16px ${FONT_STACK}`
  ctx.fillText(input.kicker, CARD_PAD, y + 16)
  y += 30

  ctx.fillStyle = '#1f1e1b'
  ctx.font = `600 46px ${FONT_STACK}`
  for (const line of wrapText(input.title || '未命名', inner / 46).slice(0, 2)) {
    ctx.fillText(line, CARD_PAD, y + 44)
    y += 52
  }

  if (input.sub) {
    ctx.fillStyle = '#5b5851'
    ctx.font = `20px ${FONT_STACK}`
    ctx.fillText(input.sub, CARD_PAD, y + 24)
    y += 34
  }

  // 分隔线
  y += 14
  ctx.strokeStyle = '#e6e1d7'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(CARD_PAD, y)
  ctx.lineTo(width - CARD_PAD, y)
  ctx.stroke()
  y += 14

  const labelW = 96
  for (const l of input.lines) {
    ctx.fillStyle = '#8a8780'
    ctx.font = `17px ${FONT_STACK}`
    ctx.fillText(l.label, CARD_PAD, y + 22)
    ctx.fillStyle = '#1f1e1b'
    ctx.font = `18px ${FONT_STACK}`
    const rows = wrapText(l.value || '（空）', (inner - labelW) / 17)
    let ry = y + 22
    for (const row of rows) {
      ctx.fillText(row, CARD_PAD + labelW, ry)
      ry += 30
    }
    y = ry + 14 - 22 + 8
  }

  if (input.footer) {
    ctx.fillStyle = '#9c988f'
    ctx.font = `15px ${FONT_STACK}`
    ctx.fillText(input.footer, CARD_PAD, top + height - CARD_PAD + 8)
  }
}

/** 画一张卡，返回 PNG 字节。纯 canvas，不依赖 DOM 之外的东西 */
export async function renderCard(input: CardInput, scale = 2): Promise<BuiltFile> {
  const height = cardHeight(input)
  const canvas = document.createElement('canvas')
  canvas.width = CARD_W * scale
  canvas.height = height * scale
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('这台机器不给画布，导不了图')
  ctx.scale(scale, scale)
  paintCard(ctx, input, 0, height)

  const blob = await new Promise<Blob | null>((res) => canvas.toBlob((b) => res(b), 'image/png'))
  if (!blob) throw new Error('导出失败：画布没给出图')
  return { name: `${safeName(input.title)}.png`, mime: 'image/png', bytes: new Uint8Array(await blob.arrayBuffer()) }
}

/** 拼长图时两张卡之间留的空：够分得开，又不至于像断页 */
const SHEET_GAP = 24

/** 长图总高（纯函数，好测）：所有卡 + 卡间空 */
export function cardSheetHeight(inputs: CardInput[], width = CARD_W): number {
  if (inputs.length === 0) return 0
  return inputs.reduce((sum, i) => sum + cardHeight(i, width), 0) + SHEET_GAP * (inputs.length - 1)
}

/**
 * 多张卡拼成一张竖长图（C-P2-4）。
 * 看完即知：一条关系、一次宣发要发给对方 8 个文件是灾难；一张长图能直接丢进群和文档。
 */
export async function renderCardSheet(inputs: CardInput[], scale = 2): Promise<BuiltFile> {
  if (inputs.length === 0) throw new Error('没有勾选任何一张卡')
  const total = cardSheetHeight(inputs)
  const canvas = document.createElement('canvas')
  canvas.width = CARD_W * scale
  // 画布有高度上限（浏览器约 32767px）：18 张卡在 2 倍图下就会撞顶，提前说清楚而不是导出一张黑图
  if (total * scale > 32000) throw new Error(`一次拼 ${inputs.length} 张太长了，分两批导`)
  canvas.height = total * scale
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('这台机器不给画布，导不了图')
  ctx.scale(scale, scale)
  let top = 0
  for (const input of inputs) {
    const h = cardHeight(input)
    paintCard(ctx, input, top, h)
    top += h + SHEET_GAP
  }
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob((b) => res(b), 'image/png'))
  if (!blob) throw new Error('导出失败：画布没给出图')
  return {
    name: `${safeName(`人物卡 ×${inputs.length}`)}.png`,
    mime: 'image/png',
    bytes: new Uint8Array(await blob.arrayBuffer()),
  }
}

const safeName = (s: string): string =>
  (s || '未命名')
    .replace(/[\\/:*?"<>|]/g, '·')
    .replace(/\s+/g, ' ')
    .slice(0, 40)

/** 直接落盘（导出按钮调这个，失败由调用方 toast）。这里不引 index 的 downloadFile：会绕成循环依赖 */
export async function exportCard(input: CardInput): Promise<void> {
  const file = await renderCard(input)
  const view = new Uint8Array(file.bytes)
  const url = URL.createObjectURL(new Blob([view.buffer as ArrayBuffer], { type: file.mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** 直接落盘多张拼成的长图（C-P2-4）；失败由调用方 toast */
export async function exportCardSheet(inputs: CardInput[]): Promise<void> {
  const file = await renderCardSheet(inputs)
  const view = new Uint8Array(file.bytes)
  const url = URL.createObjectURL(new Blob([view.buffer as ArrayBuffer], { type: file.mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const join = (v: unknown): string => (Array.isArray(v) ? v.filter(Boolean).join('、') : String(v ?? '').trim())

/** 人物卡：写作者拿它去发宣发图，字段就挑最能说明「这个人有什么戏」的 */
export function personCard(projectTitle: string, c: Record<string, unknown>): CardInput {
  return {
    kicker: projectTitle ? `${projectTitle} · 人物卡` : '人物卡',
    title: String(c.name ?? '').trim() || '未命名',
    sub: [join(c.role), join(c.faction)].filter(Boolean).join(' · ') || undefined,
    lines: [
      { label: '想要', value: join(c.want) },
      { label: '阻碍', value: join(c.obstacle) },
      { label: '关系变化', value: join(c.relationCurve) },
      { label: '性格', value: join(c.personality) },
      { label: '一句话', value: join(c.catchphrase) },
      { label: '首次出场', value: c.firstChapter == null ? '' : `第 ${c.firstChapter} 章` },
    ],
    footer: '由墨稿 · 设定库导出',
  }
}

/** 势力卡：盟友/敌对是最能在图上说清「他站在哪边」的两个字段 */
export function factionCard(projectTitle: string, f: Record<string, unknown>, memberCount = 0): CardInput {
  return {
    kicker: projectTitle ? `${projectTitle} · 势力卡` : '势力卡',
    title: String(f.name ?? '').trim() || '未命名',
    sub: [join(f.type), memberCount ? `${memberCount} 人` : ''].filter(Boolean).join(' · ') || undefined,
    lines: [
      { label: '理念', value: join(f.ideology) },
      { label: '立场', value: join(f.stance) },
      { label: '盟友', value: join(f.allies) },
      { label: '敌对', value: join(f.enemies) },
      { label: '备注', value: join(f.note) },
    ],
    footer: '由墨稿 · 设定库导出',
  }
}

/** 境界图：一列阶梯，越高越窄，一眼看出「上面还有多远」 */
export interface TierLike {
  /** 真实数据用 name；这里也认 label，方便外部传 */
  name?: string
  label?: string
  /** 标志 / 特征 */
  mark?: string
  condition?: string
  revealVolume?: number | null
}

export function tierLadder(projectTitle: string, tiers: TierLike[], systemName = '力量体系', cardName = '境界图'): CardInput {
  const names = tiers.map((t) => String(t.label ?? t.name ?? '').trim() || '未命名')
  const lines: CardLine[] = tiers.map((t, i) => {
    const bits = [
      String(t.mark ?? '').trim(),
      String(t.condition ?? '').trim(),
      t.revealVolume == null ? '' : `第 ${t.revealVolume} 卷解锁`,
    ].filter(Boolean)
    return { label: `第 ${i + 1} 阶`, value: `${names[i]}${bits.length ? `（${bits.join(' · ')}）` : ''}` }
  })
  return {
    kicker: projectTitle ? `${projectTitle} · ${cardName}` : cardName,
    title: systemName || '力量体系',
    sub: `${tiers.length} 阶`,
    lines: lines.length ? lines : [{ label: '空', value: '还没建等级' }],
    footer: '由墨稿 · 设定库导出',
  }
}
