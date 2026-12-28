import type { ChapterRow, DirectionProfile } from '../db/types'
import { composeOneLineState } from './direction'
import { countWords } from './rules'
import { splitSentences } from './style'

/**
 * 方向简报：把六个维度压成「下游能直接用」的几行。
 *
 * 方向页写了六个维度，但设定、大纲、细纲、正文、修订、AI 各自为政，
 * 用户填完只得到一条进度条。这个文件是「方向 → 下游」的唯一转换层：
 * 页面要显示什么、AI 要带什么、检查要对照什么，都从这里取，别各写一套文案。
 */

export interface DirectionBrief {
  /** 六个维度里至少填了一个 */
  filled: boolean
  /** 一行：视角 · 结构 · 基调 · 文风 · 爽点 · 钩子 */
  line: string
  /** 给 AI 的六行，只加这六行，不塞正文 */
  aiLines: string[]
  /** 一句话定位（自动拼或手写） */
  oneLine: string
}

/**
 * 方向行补齐。
 *
 * 方向页会直接读 likeWhat.length、discipline.map、oneLine.trim()。数据只要缺一个字段
 * （旧版本写的行、导入的备份、半截写入），整页就掉进错误边界 ——「这一页出了点问题」。
 * 读的时候补空串，写回去仍然是真实值，不改数据本身。
 */
export function fillDirection(row: DirectionProfile): DirectionProfile {
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  return {
    ...row,
    pov: str(row.pov),
    structure: str(row.structure),
    tone: str(row.tone),
    style: str(row.style),
    mainPleasure: str(row.mainPleasure),
    mainHook: str(row.mainHook),
    likeWhat: str(row.likeWhat),
    different: str(row.different),
    oneLine: str(row.oneLine),
    note: str(row.note),
    discipline: Array.isArray(row.discipline) ? row.discipline.map(str) : ['', '', ''],
  }
}

export function directionBrief(dir?: DirectionProfile): DirectionBrief {
  const oneLine = dir ? composeOneLineState(dir).text : ''
  const parts = [dir?.pov, dir?.structure, dir?.tone, dir?.style, dir?.mainPleasure, dir?.mainHook].filter(
    (x): x is string => !!x && !!x.trim(),
  )
  const aiLines = dir
    ? [
        `视角：${dir.pov || '未定'}`,
        `结构：${dir.structure || '未定'}`,
        `基调：${dir.tone || '未定'}`,
        `文风：${dir.style || '未定'}`,
        `主线爽点：${dir.mainPleasure || '未定'}`,
        `钩子偏好：${dir.mainHook || '未定'}`,
      ]
    : []
  if (oneLine) aiLines.push(`一句话定位：${oneLine}`)
  if (dir?.discipline?.some((x) => x.trim())) {
    aiLines.push(`写作纪律：${dir.discipline.filter((x) => x.trim()).join('；')}`)
  }
  return {
    filled: parts.length > 0,
    line: parts.length ? parts.join(' · ') : '还没定方向',
    aiLines,
    oneLine,
  }
}

/** 设定 / 大纲 / 细纲 / 正文共用的一条「方向尺」，带跳回方向页的入口 */
export const DIRECTION_ROUTE = '/direction'

export interface StructureAdvice {
  structure: string
  /** 一句主提示 */
  headline: string
  /** 具体到可执行的点 */
  points: string[]
}

/** 大纲页：结构不同，分卷与交汇节奏不同。只给建议，不硬拦。 */
export function structureAdvice(dir?: DirectionProfile): StructureAdvice | null {
  if (!dir?.structure) return null
  const map: Record<string, StructureAdvice> = {
    单线推进: {
      structure: '单线推进',
      headline: '所有支线都要能回到主线，写副线就是在欠债。',
      points: ['每卷只设一个主目标，卷内冲突围着它转', '支线最多两条，每 10 章必须回到主线一次', '卷末高潮要直接解决或恶化这个主目标'],
    },
    双线并行: {
      structure: '双线并行',
      headline: '两条线都要有独立钩子，交汇太晚读者只追一条。',
      points: ['每 3–5 章让两条线交汇一次（人物、地点、因果任选）', '每卷至少一次「两条线同时推进」的高潮', '每条线各自要有主角或准主角，不能一条全是配角'],
    },
    单元剧: {
      structure: '单元剧',
      headline: '主线推进慢，追更动力全靠单个事件的质量。',
      points: ['每 5–10 章一个单元，单元内自洽、单元末留钩子', '卷末收束一个大单元，顺带推进主线一格', '单元之间的人物关系要累积，不能每单元重置'],
    },
    群像多线: {
      structure: '群像多线',
      headline: '至少三条能独立推进的线，每卷至少一次交汇。',
      points: ['每条线都要有独立目标和独立危机，不能全靠主角驱动', '每卷安排一次多线交汇（共同事件或共同敌人）', '人物一多就记不住：每条线常驻视角不超过 2 人'],
    },
  }
  return map[dir.structure] ?? null
}

export interface StyleMeasure {
  words: number
  chapters: number
  /** 平均句长（字） */
  avgSentence: number
  /** ≥35 字的句子占比 */
  longShare: number
  /** ≤10 字的句子占比 */
  shortShare: number
  /** 平均段长（字） */
  avgPara: number
}

/** 修订页：把「文风选择」和实际写出来的句子放在一起量。 */
export function measureStyle(chapters: Pick<ChapterRow, 'content'>[]): StyleMeasure {
  const withText = chapters.filter((c) => c.content.trim())
  const words = withText.reduce((n, c) => n + countWords(c.content), 0)
  const sentences = withText.flatMap((c) => splitSentences(c.content))
  const paras = withText.flatMap((c) =>
    c.content
      .split(/\n+/)
      .map((p) => p.trim())
      .filter((p) => countWords(p) > 0),
  )
  const n = sentences.length
  const avgSentence = n ? Math.round((sentences.reduce((s, x) => s + countWords(x), 0) / n) * 10) / 10 : 0
  const longShare = n ? sentences.filter((s) => countWords(s) >= 35).length / n : 0
  const shortShare = n ? sentences.filter((s) => countWords(s) <= 10).length / n : 0
  const avgPara = paras.length ? Math.round((words / paras.length) * 10) / 10 : 0
  return { words, chapters: withText.length, avgSentence, longShare, shortShare, avgPara }
}

export interface StyleNote {
  key: string
  text: string
  evidence: string
}

/**
 * 文风对照：只出「注意」，不判对错。
 * 样本太少（<500 字）就不下结论——短样本的平均句长没有意义。
 */
export function styleNotes(choice: string | undefined, m: StyleMeasure): StyleNote[] {
  if (!choice || m.words < 500 || m.avgSentence === 0) return []
  const out: StyleNote[] = []
  const pct = (x: number) => `${Math.round(x * 100)}%`
  if (choice === '白描快节奏' && m.avgSentence > 28) {
    out.push({
      key: 'plain-long',
      text: `选的是「白描快节奏」，但平均句长 ${m.avgSentence} 字，读起来会拖。白描通常在 15–25 字。`,
      evidence: `依据：${m.chapters} 章 ${m.words.toLocaleString()} 字，平均句长 ${m.avgSentence} 字，长句占 ${pct(m.longShare)}`,
    })
  }
  if (choice === '白描快节奏' && m.longShare < 0.05 && m.shortShare > 0.6) {
    out.push({
      key: 'plain-choppy',
      text: `短句占 ${pct(m.shortShare)}，白描不等于全用短句；连续短句会让节奏发飘。`,
      evidence: `依据：≤10 字的句子占 ${pct(m.shortShare)}，≥35 字占 ${pct(m.longShare)}`,
    })
  }
  if (choice === '细节铺陈' && m.avgSentence < 16) {
    out.push({
      key: 'detail-short',
      text: `选的是「细节铺陈」，但平均句长只有 ${m.avgSentence} 字，铺陈通常靠长句把环境、动作拉开。`,
      evidence: `依据：平均句长 ${m.avgSentence} 字，平均段长 ${m.avgPara} 字`,
    })
  }
  if (choice === '文青叙述' && m.longShare < 0.12) {
    out.push({
      key: 'literary-flat',
      text: `选的是「文青叙述」，但长句只占 ${pct(m.longShare)}，语言辨识度多半立不住。`,
      evidence: `依据：≥35 字的句子占 ${pct(m.longShare)}，平均句长 ${m.avgSentence} 字`,
    })
  }
  if (choice === '爽感优先' && m.avgPara > 220) {
    out.push({
      key: 'fast-fat-para',
      text: `平均每段 ${m.avgPara} 字，爽感优先一般靠短段推节奏；这一段一段读下来会闷。`,
      evidence: `依据：${m.chapters} 章，平均段长 ${m.avgPara} 字`,
    })
  }
  return out
}

export interface DisciplineResult {
  rule: string
  /** 机器能不能查；不能查的一律标「人工」，不装能查 */
  machine: boolean
  status: 'ok' | 'hit' | 'manual'
  text: string
  evidence?: string
}

const LONG_PARA = 300

/** 去掉对话与标题后判断这一段的「说明文」长度：引号里是台词，不算设定说明 */
function narrativeLength(para: string): number {
  return countWords(para.replace(/[「『“"][^」』”"]*[」』”"]/g, ''))
}

/** 被动挨打：只认「被 + 动词」这种明确句式，不做语义猜测 */
const PASSIVE = /被(打|抓|押|救|审|逼|威胁|羞辱|踩|坑|堵|围|追|绑|关|罚|撤|夺|抢|骗)/g

function passiveHits(text: string): number {
  return (text.match(PASSIVE) ?? []).length
}

/**
 * 写作纪律检查：只查三类机器真能查的，其余标「人工」。
 * 宁可少查，也不要用关键词假装读懂了剧情。
 */
export function disciplineChecks(
  content: string,
  discipline: string[],
  prevContent = '',
): DisciplineResult[] {
  const list = discipline.filter((x) => x.trim())
  const body = content.trim()
  return list.map((rule) => {
    if (rule === '不写超过 300 字的设定说明文') {
      if (!body) return { rule, machine: true, status: 'manual', text: '这一章还没有正文' }
      const hits = body
        .split(/\n+/)
        .map((p) => p.trim())
        .filter((p) => narrativeLength(p) >= LONG_PARA)
      if (!hits.length) {
        return { rule, machine: true, status: 'ok', text: `没有超过 ${LONG_PARA} 字的纯说明段`, evidence: '按段落去掉台词后计字' }
      }
      const longest = [...hits].sort((a, b) => narrativeLength(b) - narrativeLength(a))[0]
      return {
        rule,
        machine: true,
        status: 'hit',
        text: `有 ${hits.length} 段超过 ${LONG_PARA} 字的说明文`,
        evidence: `最长一段 ${narrativeLength(longest)} 字：${longest.slice(0, 18)}…`,
      }
    }

    if (rule === '不让主角连续两章被动挨打') {
      if (!body) return { rule, machine: true, status: 'manual', text: '这一章还没有正文' }
      const now = passiveHits(body)
      const prev = passiveHits(prevContent)
      if (now === 0) return { rule, machine: true, status: 'ok', text: '本章没抓到「被……」句式' }
      if (prev >= 3 && now >= 3) {
        return {
          rule,
          machine: true,
          status: 'hit',
          text: '连续两章主角都在挨打',
          evidence: `本章 ${now} 处、上一章 ${prev} 处「被 + 动词」`,
        }
      }
      return {
        rule,
        machine: true,
        status: now >= 5 ? 'hit' : 'ok',
        text: now >= 5 ? '本章被动句偏多' : '被动句只在这一章出现',
        evidence: `本章 ${now} 处、上一章 ${prev} 处（≥3 处才提示）`,
      }
    }

    if (rule === '章末不用「一切才刚刚开始」收尾') {
      if (!body) return { rule, machine: true, status: 'manual', text: '这一章还没有正文' }
      const tail = body.slice(-80)
      const hit = /一切.{0,4}才.{0,4}开始|才刚刚开始|这才开始/.test(tail)
      return hit
        ? { rule, machine: true, status: 'hit', text: '章末用了「才刚刚开始」式收尾', evidence: `结尾：${tail.slice(-30)}` }
        : { rule, machine: true, status: 'ok', text: '章末没有套话式收尾' }
    }

    return { rule, machine: false, status: 'manual', text: '这条只能人读，工具不猜剧情' }
  })
}

/** 正文页顶部提示：本章爽点/钩子与方向主线是对上了，还是偏了 */
export function chapterDirectionHint(
  dir: DirectionProfile | undefined,
  chapter: Pick<ChapterRow, 'pleasureType' | 'hookType'>,
): { text: string; drift: boolean } | null {
  if (!dir || (!chapter.pleasureType && !chapter.hookType)) return null
  const bits: string[] = []
  let drift = false
  if (dir.mainPleasure) {
    if (chapter.pleasureType === dir.mainPleasure) bits.push(`爽点「${chapter.pleasureType}」= 主线`)
    else if (chapter.pleasureType) {
      bits.push(`爽点「${chapter.pleasureType}」≠ 主线「${dir.mainPleasure}」`)
      drift = true
    }
  }
  if (dir.mainHook) {
    if (chapter.hookType === dir.mainHook) bits.push(`钩子「${chapter.hookType}」= 偏好`)
    else if (chapter.hookType) {
      bits.push(`钩子「${chapter.hookType}」≠ 偏好「${dir.mainHook}」`)
      drift = true
    }
  }
  if (!bits.length) return null
  return { text: bits.join(' · '), drift }
}
