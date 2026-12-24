/**
 * 素材 → 正文：把一条素材的正文变成可以直接插进 textarea 的段落块。
 *
 * 两个坑，都是真机上踩出来的：
 * 1) 素材正文第一行是出处（`【剧情结构 · 模板】`），直接插会把「分类标签」写进小说正文；
 * 2) 正文页段落格式是「一段一行、段间不空行」（缩进只在导出时加）。素材里常带空行，
 *    原样插进去会让这一章的段落密度和别处不一致，后面统计段长、导出都会跟着乱。
 *
 * 纯函数，不碰 Dexie / DOM，可直接单测。
 */

/** 出处行的形状：整行被【】包住，最多出现在第一行 */
const HEAD_RE = /^【[^】]{0,40}】$/

/**
 * 把素材正文切成段落：去掉出处行、去掉空行、每段去首尾空白、段内多空格压成一个。
 * 故意不合并短段：素材里的短句（「他没说话。」）本身就是一段，合了会改文气。
 */
export function materialParas(content: string): string[] {
  const out: string[] = []
  let first = true
  for (const raw of String(content ?? '').split(/\r?\n/)) {
    const line = raw.replace(/[ \t\u3000]+/g, ' ').trim()
    if (first) {
      first = false
      if (HEAD_RE.test(line)) continue
    }
    if (!line) continue
    out.push(line)
  }
  return out
}

/** 段落块：一段一行，段间不空行（正文页就是这么排的） */
export function materialBlock(content: string): string {
  return materialParas(content).join('\n')
}

/**
 * 在光标处插入块。返回新文本与插入后的光标（落在块末尾，接着往下写不用自己找）。
 * 前后缺换行就补一个 —— 否则素材会和上一段黏成一句。
 */
export function insertAt(text: string, caret: number, block: string): { text: string; caret: number } {
  const src = String(text ?? '')
  const b = String(block ?? '').trim()
  if (!b) return { text: src, caret: Math.min(Math.max(caret, 0), src.length) }
  const at = Math.min(Math.max(caret, 0), src.length)
  const lead = at > 0 && src[at - 1] !== '\n' ? '\n' : ''
  const tail = at < src.length && src[at] !== '\n' ? '\n' : ''
  const mid = lead + b + tail
  return { text: src.slice(0, at) + mid + src.slice(at), caret: at + lead.length + b.length }
}

/** 插到本章末尾：先去掉末尾空白，再接一行 */
export function insertAtEnd(text: string, block: string): { text: string; caret: number } {
  const src = String(text ?? '').replace(/\s+$/, '')
  const b = String(block ?? '').trim()
  if (!b) return { text: src, caret: src.length }
  const next = src ? `${src}\n${b}` : b
  return { text: next, caret: next.length }
}

/** 一句话预览：弹层/列表里显示前 N 字，别把整条正文摊在窄栏里 */
export function previewOf(content: string, n = 46): string {
  const paras = materialParas(content)
  const s = paras[0] ?? ''
  return s.length > n ? `${s.slice(0, n)}…` : s
}


/** 正文页调用点：按 where 分派到光标处 / 章末 */
export function applyInsert(
  text: string,
  caret: number,
  block: string,
  where: 'caret' | 'end',
): { text: string; caret: number } {
  return where === 'end' ? insertAtEnd(text, block) : insertAt(text, caret, block)
}

/**
 * 这条素材是「提示词骨架」还是「能直接用的片段」。
 *
 * 6,083 条里有一大类是给 AI 的骨架：正文长这样 ——「请扮演资深网文结构师…【小说类型】{填写小说类型}」。
 * 它插进正文没有意义，但在素材页里复制去做提示词很有用。所以不删、不改内容，只在插入前告诉作者一声。
 *
 * 判据取两条最容易认的：{} 占位符出现 ≥2 处；或出现明显的指令词。判不出的当片段（宁可少打扰）。
 */
const PROMPT_VERB = /请扮演|请作为|请根据|按以下|以下是|生成一段|帮我写|请写|输出格式|模板结构|要求：/
export function looksLikePrompt(content: string): boolean {
  const s = String(content ?? '')
  const holes = (s.match(/\{[^{}\n]{1,24}\}/g) ?? []).length
  if (holes >= 2) return true
  return PROMPT_VERB.test(s)
}

/** 卡片上的小标签 */
export function kindLabel(content: string): '提示词' | '片段' {
  return looksLikePrompt(content) ? '提示词' : '片段'
}
