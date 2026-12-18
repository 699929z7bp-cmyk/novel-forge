/**
 * AI 辅助（可选，默认关闭）
 *
 * 边界写死在这里，不靠自觉：
 * 1. 只做「候选 / 草稿」——模型输出不直接写库、不改正文、不写细纲；草稿也要人点套用。
 * 2. 采纳是人点的动作，调用方拿到字符串之后自己决定塞进哪个字段。
 * 3. 正文页只引用 aiRevise（选中段落改写），拿到的仍是候选字符串，替换要人点。
 *    续写/生成正文这类入口一律不做：写正文这件事，软件不参与。
 * 4. 方向整页草稿由 aiDirection.ts 负责：只给结构化草稿，校验选项后由页面预览、人工套用。
 *
 * 接口按 OpenAI 兼容格式（/chat/completions），baseUrl 可指向任何兼容服务。
 */

export interface AiConfig {
  enabled: boolean
  baseUrl: string
  apiKey: string
  model: string
  temperature: number
}

export const DEFAULT_AI: AiConfig = {
  enabled: false,
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: '',
  temperature: 0.8,
}

export type AiHealth = { ok: true } | { ok: false; why: string }

/** Base URL 必须是可解析的 http(s) 地址，别让「已开启」徽章配一个必然失败的地址 */
export function validBaseUrl(value: string): boolean {
  try {
    const u = new URL(value.trim())
    return (u.protocol === 'http:' || u.protocol === 'https:') && !!u.hostname
  } catch {
    return false
  }
}

export function aiHealth(cfg: AiConfig): AiHealth {
  if (!cfg.enabled) return { ok: false, why: 'AI 辅助未开启' }
  if (!cfg.baseUrl.trim()) return { ok: false, why: '没填 Base URL' }
  if (!validBaseUrl(cfg.baseUrl)) return { ok: false, why: 'Base URL 格式不对（要写成 http:// 或 https:// 开头）' }
  if (!cfg.apiKey.trim()) return { ok: false, why: '没填 API Key' }
  if (!cfg.model.trim()) return { ok: false, why: '没填模型名' }
  return { ok: true }
}

export class AiError extends Error {}

export interface AiMessage {
  role: 'system' | 'user'
  content: string
}

/** 直接把请求发出去，拿到纯文本。任何异常都包成 AiError，页面只负责显示。 */
export async function aiChat(
  cfg: AiConfig,
  messages: AiMessage[],
  opts: { maxTokens?: number; timeoutMs?: number; temperature?: number } = {},
): Promise<string> {
  const health = aiHealth(cfg)
  if (!health.ok) throw new AiError(health.why)

  const url = `${cfg.baseUrl.trim().replace(/\/+$/, '')}/chat/completions`
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 60000)

  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: cfg.model.trim(),
        messages,
        temperature: opts.temperature ?? cfg.temperature,
        max_tokens: opts.maxTokens ?? 800,
        stream: false,
      }),
      signal: ctrl.signal,
    })

    if (!resp.ok) {
      const body = await resp.text().catch(() => '')
      const brief = body.replace(/\s+/g, ' ').slice(0, 200)
      throw new AiError(`接口返回 ${resp.status}${brief ? `：${brief}` : ''}`)
    }

    const data = (await resp.json()) as {
      choices?: { message?: { content?: string } }[]
    }
    const text = data.choices?.[0]?.message?.content?.trim()
    if (!text) throw new AiError('接口没有返回内容（检查模型名是否可用）')
    return text
  } catch (e) {
    if (e instanceof AiError) throw e
    if (e instanceof DOMException && e.name === 'AbortError') throw new AiError('请求超时，换个小模型或稍后再试')
    throw new AiError(e instanceof Error ? `请求失败：${e.message}` : '请求失败')
  } finally {
    window.clearTimeout(timer)
  }
}

/** 把模型输出切成候选：去编号、去符号、去重、挡掉前言和解释句。 */
export function splitCandidates(raw: string, max = 5): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const line of raw.split(/\r?\n/)) {
    let s = line
      .trim()
      .replace(/^[-*•·]\s*/, '')
      .replace(/^\d+[.、)]\s*/, '')
      .replace(/^[（(]\d+[）)]\s*/, '')
      .replace(/^["“「']|["”」']$/g, '')
      .trim()
    if (s.length < 6) continue
    if (/^(候选|以下是|说明|注意|提示|希望|如果|可选|共\s*\d)/.test(s)) continue
    const key = s.replace(/[\s，,。.、]/g, '')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(s)
    if (out.length >= max) break
  }
  return out
}

const SYSTEM = [
  '你是网络小说作者的选题助理，只输出候选项，不写正文、不写章节、不评论。',
  '输出格式：每行一条候选，行首不要编号、不要解释、不要前言后语。',
  '每条 15–40 个汉字，必须具体到能被读者一眼分辨，禁止使用「新颖」「独特」「有创意」「引发共鸣」这类空话。',
  '全部用简体中文。',
].join('\n')

/** 出候选：只返回字符串数组，绝不落库。 */
export async function aiCandidates(
  cfg: AiConfig,
  task: string,
  context: string,
  count = 5,
): Promise<string[]> {
  const raw = await aiChat(
    cfg,
    [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: `${task}\n\n已有信息：\n${context}\n\n请给 ${count} 条候选，每行一条。` },
    ],
    { maxTokens: 700 },
  )
  const list = splitCandidates(raw, count)
  if (!list.length) throw new AiError('返回的内容没有可用候选，重试一次或换个模型')
  return list
}

/** 测试连接：发一句最小请求，只关心通不通。 */
export async function aiPing(cfg: AiConfig): Promise<string> {
  // 测试连接就是在「还没开启」时验证配置通不通，不能被 enabled 开关挡在门外；
  // 但 baseUrl / key / model 的合法性仍照常校验（那正是要测的东西）。
  const text = await aiChat(
    { ...cfg, enabled: true },
    [
      { role: 'system', content: '只回复两个字：可用' },
      { role: 'user', content: 'ping' },
    ],
    { maxTokens: 16, timeoutMs: 20000 },
  )
  return text.slice(0, 40)
}

/** 正文改写：只改写法，不动内容。「不生成正文」这条边界落在提示词里，也落在没有续写入口上。 */
export type ReviseMode = 'polish' | 'dedupe' | 'deai'

export const REVISE_LABEL: Record<ReviseMode, string> = {
  polish: '润色',
  dedupe: '降重',
  deai: '降 AI 味',
}

/** 改写温度：候选可以发散，改写必须稳。抽成纯函数便于回归。 */
export function reviseTemperature(global: number): number {
  return Math.min(global, 0.5)
}

const REVISE_TASK: Record<ReviseMode, string> = {
  polish: '把这一段改顺、改得更有画面感：删掉重复和口水话，调整语序，但每一个事实都留着。',
  dedupe: '降低和常见网文表达的重复度：换掉高频套话和固定搭配（如「不由得」「缓缓」「嘴角勾起」），意思和情节一律不变。',
  deai: '去掉 AI 腔：删掉「仿佛」「似乎」「不禁」「心中暗道」这类空转词、硬凑的排比和对仗式总结，改成人话，句子长短错落。',
}

const REVISE_SYSTEM = [
  '你是中文小说编辑，只做文字层面的改写，绝不参与创作。',
  '硬性要求：不改剧情、不改人物关系、不改事件先后顺序；不新增任何情节、对话、心理描写或细节；不删关键信息；人称和时态保持原样。',
  '篇幅控制在原文的 85%–115%，不要合并或拆分成明显的几段。',
  '只输出改写后的正文本身：不要标题、不要编号、不要引号包裹、不要任何解释或前后缀。',
  '全部用简体中文。',
].join('\n')

export function reviseMessages(mode: ReviseMode, text: string, styleLines: string[] = []): AiMessage[] {
  const task = REVISE_TASK[mode]
  if (!task) throw new AiError('未知的改写类型')
  // 只有传了方向才追加：没有方向的书，提示词和以前一模一样
  const style = styleLines.length
    ? `\n\n这本书的写作方向（改写要服从它，但情节一个字都不许动）：\n${styleLines.join('\n')}`
    : ''
  return [
    { role: 'system', content: REVISE_SYSTEM },
    { role: 'user', content: `${task}${style}\n\n原文（只改这一段，不要续写、不要补情节）：\n${text}` },
  ]
}

/** 把模型输出整理成 1–2 条候选段落：去掉包裹引号、去掉「改写后：」这种前缀、去掉过短的碎片。 */
export function splitRevisions(raw: string, max = 2): string[] {
  const cleaned = raw
    .replace(/\r\n/g, '\n')
    .replace(/^\s*(改写后|修改后|润色后|结果)[:：]\s*/i, '')
    .trim()
  const parts = cleaned
    .split(/\n{2,}/)
    .map((s) => s.trim().replace(/^["“「]|["”」]$/g, '').trim())
    .filter((s) => s.length >= 10)
  const out = parts.length ? parts : [cleaned.replace(/^["“「]|["”」]$/g, '').trim()].filter((s) => s.length >= 10)
  return out.slice(0, max)
}

/** 改写一段文字，返回候选。调用方负责让人点「替换」。 */
export async function aiRevise(
  cfg: AiConfig,
  mode: ReviseMode,
  text: string,
  styleLines: string[] = [],
): Promise<string[]> {
  const raw = await aiChat(cfg, reviseMessages(mode, text, styleLines), {
    maxTokens: Math.min(2000, Math.max(400, Math.ceil(text.length * 1.6))),
    timeoutMs: 90000,
    // 改写要稳：候选可以发散，但「只改写法不改原意」靠低温度才守得住。
    // 用户把全局温度拉高是为了候选，不该把改写也带跑偏。
    temperature: reviseTemperature(cfg.temperature),
  })
  const list = splitRevisions(raw)
  if (!list.length) throw new AiError('没拿到改写结果，重试一次或换个模型')
  return list
}
