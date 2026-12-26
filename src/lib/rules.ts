import type { ChapterRow, CharacterRow } from '../db/types'

/** 报警阈值全部可配，不硬编码在页面里 */
export interface AlarmConfig {
  /** 连续 N 章无爽点 → 红 */
  noPleasure: number
  /** 连续 N 章无钩子 → 红 */
  noHook: number
  /** 某人物连续 N 章未出场 → 黄 */
  charGap: number
  /** 单章字数偏离目标 ±X → 黄 */
  wordDeviation: number
}

export const DEFAULT_ALARMS: AlarmConfig = {
  noPleasure: 3,
  noHook: 5,
  charGap: 20,
  wordDeviation: 0.3,
}

export type AlarmCode = 'no-pleasure' | 'no-hook' | 'char-gap' | 'word-dev'

export interface Alarm {
  id: string
  level: 'red' | 'yellow'
  code: AlarmCode
  title: string
  detail: string
  chapterIndex?: number
  /** 没有具体章节可跳时，至少给一个能去改的地方 —— 报警不能只说不做 */
  goto?: { to: string; label: string }
}

/** 中文环境按「非空白字符数」计字数 */
export function countWords(text: string | null | undefined): number {
  // 库里的行可能来自更早的版本（字段是后加的），少内容就算 0 字，别把整页带崩
  return (text ?? '').replace(/\s+/g, '').length
}

/**
 * 不含标点的字数：只数字与字母数字。
 * 只给导出/统计用 —— 界面上（目录、底栏、总览、进度）一律 `countWords`，
 * 两个口径混着显示，作者会以为字数掉了。
 */
export function countWordsNoPunct(text: string | null | undefined): number {
  return ((text ?? '').match(/[\p{L}\p{N}]/gu) ?? []).length
}

function streakRanges(items: ChapterRow[], isEmpty: (c: ChapterRow) => boolean) {
  const out: { from: number; to: number }[] = []
  let start = -1
  items.forEach((c, i) => {
    if (isEmpty(c)) {
      if (start === -1) start = i
    } else if (start !== -1) {
      out.push({ from: start, to: i - 1 })
      start = -1
    }
  })
  if (start !== -1) out.push({ from: start, to: items.length - 1 })
  return out
}

/**
 * M2 三条报警 + 字数偏离
 * 输入必须是已按 index 升序的章节
 */
export function computeAlarms(
  chapters: ChapterRow[],
  characters: CharacterRow[],
  cfg: AlarmConfig,
): Alarm[] {
  const out: Alarm[] = []
  const sorted = chapters

  for (const r of streakRanges(sorted, (c) => !c.pleasureType)) {
    const len = r.to - r.from + 1
    if (len >= cfg.noPleasure) {
      out.push({
        id: `pleasure-${r.from}`,
        level: 'red',
        code: 'no-pleasure',
        title: `第 ${sorted[r.from].index}–${sorted[r.to].index} 章连续 ${len} 章无爽点`,
        // 按这一段的具体章号给动作，别让每张卡片都说同一句话
        detail: `这 ${len} 章连着没有爽点：第 ${sorted[r.to].index} 章加一次小翻盘（打脸 / 升级 / 获得），或把这 ${len} 章并成 ${Math.max(1, Math.ceil(len / 2))} 章。`,
        chapterIndex: sorted[r.from].index,
      })
    }
  }

  for (const r of streakRanges(sorted, (c) => !c.hookType)) {
    const len = r.to - r.from + 1
    if (len >= cfg.noHook) {
      out.push({
        id: `hook-${r.from}`,
        level: 'red',
        code: 'no-hook',
        title: `第 ${sorted[r.from].index}–${sorted[r.to].index} 章连续 ${len} 章无章末钩子`,
        detail: '没有钩子的章节就是掉读者的章节。给每章补一个悬念 / 反转 / 新信息 / 危机 / 承诺。',
        chapterIndex: sorted[r.from].index,
      })
    }
  }

  const lastIndex = sorted.length ? sorted[sorted.length - 1].index : 0
  for (const ch of characters) {
    const hits = sorted.filter((c) => (c.characterIds ?? []).includes(ch.id!)).map((c) => c.index)
    if (!hits.length) {
      out.push({
        id: `char-${ch.id}-never`,
        level: 'yellow',
        code: 'char-gap',
        title: `人物「${ch.name}」尚未在任何章节出场`,
        detail: `功能位：${ch.role || '未填'}。有功能位却没戏份，说明这个人物会被写废。`,
        goto: { to: '/setting', label: '去核对人物' },
      })
      continue
    }
    const gaps: { from: number; to: number }[] = []
    if (hits[0] > 1) gaps.push({ from: 1, to: hits[0] })
    for (let i = 1; i < hits.length; i++) gaps.push({ from: hits[i - 1], to: hits[i] })
    if (lastIndex > hits[hits.length - 1]) {
      gaps.push({ from: hits[hits.length - 1], to: lastIndex })
    }
    const widest = gaps.sort((a, b) => b.to - b.from - (a.to - a.from))[0]
    if (widest && widest.to - widest.from - 1 > cfg.charGap) {
      out.push({
        id: `char-${ch.id}-gap`,
        level: 'yellow',
        code: 'char-gap',
        title: `人物「${ch.name}」在第 ${widest.from}–${widest.to} 章之间消失 ${widest.to - widest.from - 1} 章`,
        detail: '配角有头无尾是长篇最常见的崩塌点：交代去向，或直接删掉这条线。',
        chapterIndex: widest.from,
      })
    }
  }

  for (const c of sorted) {
    // 目标字数非正（0 / 负数 / 脏值）不当分母，避免偏离比率失真
    if (!(c.content ?? '').trim() || !c.wordTarget || c.wordTarget <= 0) continue
    const n = countWords(c.content)
    const dev = Math.abs(n - c.wordTarget) / c.wordTarget
    if (dev > cfg.wordDeviation) {
      out.push({
        id: `word-${c.id}`,
        level: 'yellow',
        code: 'word-dev',
        title: `第 ${c.index} 章字数偏离目标：${n} / ${c.wordTarget}`,
        detail: `偏离 ${Math.round(dev * 100)}%，超过阈值 ${Math.round(cfg.wordDeviation * 100)}%。检查是否注水或缺戏。`,
        chapterIndex: c.index,
      })
    }
  }

  return out.sort((a, b) => {
    if (a.level !== b.level) return a.level === 'red' ? -1 : 1
    return (a.chapterIndex ?? 0) - (b.chapterIndex ?? 0)
  })
}

export const LEVEL_STYLE: Record<Alarm['level'], string> = {
  red: 'border-danger-line bg-danger-bg text-danger-ink-strong',
  yellow: 'border-warn-line bg-warn-bg text-warn-ink',
}
