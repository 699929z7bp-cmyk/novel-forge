/**
 * 工具台：把内置库里「带空可填」的模板抽成表单，填完生成一段可以直接喂给 AI 的完整提示词。
 *
 * 为什么需要这一层：
 * 6,083 条里有一批是「给 AI 的骨架」——`{填写小说类型}` `{主角名}` 这种占位一直到上场都得手改；
 * 素材页能看能复制，但复制出去还得自己找齐 5 个空、再逐个替换，实际没人这么用。
 *
 * 纯函数，不碰网络与 Dexie：孔位识别、填充、成段。
 */

/** 占位：单花括号、里面不出花括号、不出换行、最长 24 字（再长就是正文里的括号而不是空） */
const HOLE = /\{([^{}\n]{1,24})\}/g

/**
 * 花括号里的东西到底是不是「空」。
 *
 * 光看形状不够：正文里可能出现 `{"a":1}` 这类代码片段、或者 `{此处省略三千字}` 这类叙述性括号，
 * 把它们当输入框会凭空多出几个要填的空。所以再卡三道：
 *   1. 不能含 ASCII 引号 / 冒号 / 分号 / 逗号 —— 那基本是 JSON 或代码；
 *   2. 必须含至少一个汉字 —— 占位是给人看的中文短语；
 *   3. 不能以数字或标点开头。
 */
export function isHole(inner: string): boolean {
  const s = String(inner ?? '').trim()
  if (!s) return false
  if (/[":;,]/.test(s)) return false
  if (!/[\u4e00-\u9fa5]/.test(s)) return false
  if (/^[\d\p{P}]/u.test(s)) return false
  return true
}

/**
 * 「填写小说类型」→「小说类型」。
 * 库里写法不统一，有的写「填写X」，有的直接写「X」或「性别、身份、核心处境」；
 * 表单标签要短，所以只剥掉「填写」这个动词。
 */
export function holeLabel(raw: string): string {
  return String(raw ?? '')
    .replace(/^填写/, '')
    .trim()
}

/** 一条模板里要填哪些空：去重、保序（顺序就是正文里第一次出现的顺序，填表时跟读一遍） */
export function holesOf(content: string): string[] {
  const out: string[] = []
  for (const m of String(content ?? '').matchAll(HOLE)) {
    if (!isHole(m[1])) continue
    const label = holeLabel(m[1])
    if (!label || out.includes(label)) continue
    out.push(label)
  }
  return out
}

/**
 * 用 values 把占位换掉；没填的**保留原占位**，不换成空字符串。
 * 保留是有意的：生成结果里带着 `{主角名}`，作者一眼能看见还缺什么，而不是读出一句莫名其妙的话。
 *
 * 用 replace 的函数形式（不是 `$1` 字符串）：作者填进去的内容里带 `$` 或反斜杠也不会被当成替换语法。
 */
export function fillPrompt(content: string, values: Record<string, string>): string {
  return String(content ?? '').replace(HOLE, (all, inner: string) => {
    if (!isHole(inner)) return all
    const v = values[holeLabel(inner)]
    return v && v.trim() ? v.trim() : all
  })
}

/** 还差几个空 —— 生成按钮旁边要显示，全填完才提示「可以用了」 */
export function missingOf(content: string, values: Record<string, string>): string[] {
  return holesOf(content).filter((h) => !(values[h] ?? '').trim())
}
