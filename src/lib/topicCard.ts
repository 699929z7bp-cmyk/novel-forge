/**
 * 选题卡：把这一页的结构化结果压成一段能直接发给编辑/朋友/社群的文本。
 *
 * 为什么单独抽成纯函数：
 * 1) 复制出去的内容代表这本书的门面，格式要稳定，不能随手拼；
 * 2) 空字段不能变成「题材： / 」这种半截话，得整行省略；
 * 3) 有单测兜着，改文案时不会悄悄把「万字」写成「字」。
 */
export interface TopicCardInput {
  title?: string
  genreGroup?: string
  subGenres?: string[]
  tags?: string[]
  channel?: string
  /** 目标平台：投哪里；没有就整行不出现 */
  platform?: string
  topicLine?: string
  pitch?: string
  targetWords?: number
  chapterWords?: number
  dailyWords?: number
  /** 体检通过项 / 总项；不知道就不传，不硬凑一个 7/7 */
  passed?: number
  total?: number
  /** 四条证据（扫榜 / 对标 / 卖点 / 避雷）；没有市场证据就不传，整行不出现 */
  evidence?: { done: number; total: number }
}

/** 字数换成人话：1500000 → 150 万；15000 → 1.5 万；800 → 800 字 */
export function words(n?: number): string {
  const v = Number(n) || 0
  if (v <= 0) return ''
  if (v < 10000) return Math.round(v) + ' 字'
  const w = v / 10000
  const text = Number.isInteger(w) ? String(w) : w.toFixed(1).replace(/\.0$/, '')
  return text + ' 万字'
}

/** 一段可粘贴的选题卡；没有的字段整行不出现，不留下空标签 */
export function topicCardText(p: TopicCardInput): string {
  const lines: string[] = []
  const title = (p.title ?? '').trim()
  lines.push(title ? '《' + title + '》' : '《未命名》')

  const subs = (p.subGenres ?? []).filter(Boolean)
  const genre = [p.genreGroup, subs.join('、')].filter(Boolean).join(' / ')
  if (genre) lines.push('题材：' + genre)

  const tags = (p.tags ?? []).filter(Boolean)
  if (tags.length) lines.push('标签：' + tags.join('、'))

  if (p.channel) lines.push('频道：' + p.channel)
  if (p.platform) lines.push('平台：' + p.platform)

  const topicLine = (p.topicLine ?? '').trim()
  if (topicLine) lines.push('一句话：' + topicLine)

  const pitch = (p.pitch ?? '').trim()
  if (pitch) lines.push('卖点：' + pitch)

  const length = [
    words(p.targetWords) && '目标 ' + words(p.targetWords),
    words(p.chapterWords) && '单章 ' + words(p.chapterWords),
    words(p.dailyWords) && '日更 ' + words(p.dailyWords),
  ].filter(Boolean)
  if (length.length) lines.push('篇幅：' + length.join(' · '))

  /*
   * 体检一行：一个总数 + 括号里两层原数。
   *
   * 以前是「体检 7/7」和「立项 四条证据 2/4」两行——表单 7 项和证据 4 项是两套分母，
   * 编辑拿到手要先自己加一遍才知道这选题到底几成；作者又需要看见「差在证据还是差在表单」。
   * 折中：外面报合计 9/11（和页面上 Hero 那个环同一个数），括号里留 7/7 · 2/4。
   * 只有一层数据时不做加法：表单齐了就写 7/7，别硬凑成 11。
   */
  const formTotal = p.total && p.total > 0 ? p.total : 0
  const formPassed = p.passed ?? 0
  const ev = p.evidence && p.evidence.total > 0 ? p.evidence : undefined
  if (formTotal > 0 && ev) {
    const grand = formTotal + ev.total
    const grandPassed = formPassed + ev.done
    lines.push('体检：' + grandPassed + '/' + grand + '（表单 ' + formPassed + '/' + formTotal + ' · 证据 ' + ev.done + '/' + ev.total + '）')
  } else if (formTotal > 0) {
    lines.push('体检：' + formPassed + '/' + formTotal)
  } else if (ev) {
    lines.push('体检：证据 ' + ev.done + '/' + ev.total)
  }

  return lines.join('\n')
}

/**
 * 剪贴板写入，带降级。
 *
 * navigator.clipboard 只在 https / localhost 可用；局域网 IP 打开、或浏览器权限被拒时
 * 会直接抛异常。这里退到 execCommand('copy')，再不行返回 false 让调用方给提示，
 * 而不是让按钮点下去毫无反应。
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    /* 继续走降级 */
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.top = '-9999px'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}