/**
 * AI 辅助（可选，默认关闭）
 *
 * 边界写死在这里，不靠自觉：
 * 1. 只做「出候选」——模型输出永远只进候选区，不写库、不改正文、不写细纲。
 * 2. 采纳是人点的动作，调用方拿到字符串之后自己决定塞进哪个字段。
 * 3. 正文页不引用本文件。写正文这件事，软件不参与。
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

export function aiHealth(cfg: AiConfig): AiHealth {
  if (!cfg.enabled) return { ok: false, why: 'AI 辅助未开启' }
  if (!cfg.baseUrl.trim()) return { ok: false, why: '没填 Base URL' }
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
  opts: { maxTokens?: number; timeoutMs?: number } = {},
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
        temperature: cfg.temperature,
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
  const text = await aiChat(
    cfg,
    [
      { role: 'system', content: '只回复两个字：可用' },
      { role: 'user', content: 'ping' },
    ],
    { maxTokens: 16, timeoutMs: 20000 },
  )
  return text.slice(0, 40)
}
