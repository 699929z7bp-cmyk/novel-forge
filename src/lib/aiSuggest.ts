/**
 * 总览 AI 建议场景（纯函数，只读派生）
 *
 * 边界与 lib/ai.ts 一致：这里只决定「当前书可以让 AI 在哪几个动作上出候选」，
 * 不在总览调模型、不提供总览内采纳落库。真正的候选生成发生在 verify / direction /
 * manuscript 各页，采纳是人点的动作，写进哪个字段由对应页负责。
 */

export interface AiSuggestInput {
  /** 方向是否已经定完 */
  dirDone: boolean
  /** 方向还待补的条目数 */
  dirIssueCount: number
  /** 有没有已经写下的正文 */
  hasText: boolean
  /** 细纲章数（预留，便于后续按阶段给建议） */
  chapterCount: number
}

export type AiSuggestKind = 'verify' | 'direction' | 'manuscript'

export interface AiSuggestion {
  kind: AiSuggestKind
  label: string
  desc: string
  route: string
}

export function aiSuggestions(input: AiSuggestInput): AiSuggestion[] {
  const out: AiSuggestion[] = []

  // 选题验证：起步阶段就可出差异化备选，采纳填进空格
  out.push({
    kind: 'verify',
    label: '差异化备选',
    desc: '在选题验证页出几条区别于同类的备选，采纳填进空格。',
    route: '/verify',
  })

  // 方向定位：还没定完或有待补项时，给定位 / 视角 / 爽点的说法
  if (!input.dirDone || input.dirIssueCount > 0) {
    out.push({
      kind: 'direction',
      label: '定位与爽点补强',
      desc: '把视角、爽点和“哪里不一样”补清楚，AI 只给说法，判断由你定。',
      route: '/direction',
    })
  }

  // 正文改写：已有正文时，才在选中段落上做润色 / 降重 / 降 AI 味
  if (input.hasText) {
    out.push({
      kind: 'manuscript',
      label: '段落润色 / 降重 / 降 AI 味',
      desc: '选中正文一段，只改写法不动情节；结果先给你看，替换要你点。',
      route: '/manuscript',
    })
  }

  return out
}
