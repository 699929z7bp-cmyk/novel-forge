import type { ChapterRow, Project, VolumeRow } from '../db/types'
import { countWords } from './rules'
import { topicStatus } from './topic'
import { outlineStatus } from './outlineStatus'
import { chapterStatus } from './chapterStatus'

/**
 * 项目库里每本书「现在该做哪一步」。
 * 口径与总览九阶段一致：看有没有可用的东西，不看有没有点过。
 * 单独抽出来是因为项目库要拿它做主按钮文案 —— 「继续」没用，「写第 3 章」才有用。
 */
export interface StageInput {
  project: Project
  chapters: ChapterRow[]
  /** 设定八栏里填了几栏 */
  settingFilled: number
  /** 卷明细：大纲阶段口径统一走 outlineStatus 纯函数 */
  volumes: VolumeRow[]
  dirDone: number
  dirTotal: number
  /** 红线数：和方向页同一个完成定义，填满但有红线也算没定好 */
  dirBlocking?: number
  /** 大纲红线数：和大纲页收口条同一口径，有矛盾就不能放行细纲 */
  volumeBlocking?: number
  opsDays: number
  /** 最近一次真正写正文的时间戳；识别停更书，把它拉回正文而不是带去运营 */
  lastWrite?: number
  /**
   * ① 的准入里还有一层市场证据（扫榜 / 对标 / 卖点 / 避雷）。
   * 不传 = 不看证据（老书、还没挂过选题板的书）；传了就与选题页、总览同一口径：
   * 表单 7 项全过也不够，证据没齐就还在①。
   */
  topicGate?: { ok: boolean; done: number; total: number }
}

export interface Stage {
  n: string
  label: string
  to: string
  cta: string
  /** 下一章章号，只在正文阶段有 */
  nextChapter?: number
}

/** 有正文但超过这么多天没动笔，判为停更：主按钮拉回正文，而不是带去排发布 */
const STALE_DAYS = 7

export function projectStage(i: StageInput): Stage {
  const p = i.project
  const sorted = [...i.chapters].sort((a, b) => a.index - b.index)
  const empty = sorted.find((c) => countWords(c.content) === 0)
  const hasText = sorted.some((c) => countWords(c.content) > 0)

  /**
   * 已经在写正文的书，就不再拿前面的步骤卡它。
   * 连载到一半的人要的是「写第 12 章」，不是「你的方向表还空着」——
   * 前九步是给新书铺路的，已经上路了就只看下一章。
   */
  if (!hasText) {
    /* 口径与选题页体检卡、总览九阶段一致：表单 7 项 + 市场证据 4 项，全过才算做完①。
       以前这里只看「有没有写卖点」，同一本书在总览挂「未完成」、在项目库已经被推到②。 */
    const topic = topicStatus(p)
    const gate = i.topicGate
    const gateOk = gate ? gate.ok : true
    if (topic.level !== 'ready' || !gateOk) {
      const evidenceLeft = !!gate && gate.total > 0 && gate.done < gate.total
      return {
        n: '①',
        label: '选题',
        to: '/setup',
        cta: evidenceLeft && gate ? `证据 ${gate.done}/${gate.total} · 去补` : '去①选题',
      }
    }
    if (i.dirDone < i.dirTotal || (i.dirBlocking ?? 0) > 0) {
      const red = i.dirBlocking ?? 0
      return {
        n: '②',
        label: '方向',
        to: '/direction',
        cta: red > 0 ? `方向 ${i.dirDone}/${i.dirTotal} · 有 ${red} 处红线` : `方向 ${i.dirDone}/${i.dirTotal} · 去填`,
      }
    }
    if (i.settingFilled < 5) {
      return { n: '③', label: '设定', to: '/setting', cta: `设定 ${i.settingFilled}/8 · 去补` }
    }
    const outline = outlineStatus(i.volumes)
    const red = i.volumeBlocking ?? 0
    if (!outline.done || red > 0) {
      const gaps = outline.gaps.map((g) => g.label)
      if (red > 0) gaps.push(`${red} 处章范围矛盾`)
      const cta = outline.volumeCount === 0 ? '去分卷' : `大纲待补：${gaps.join('、')}`
      return { n: '④', label: '大纲', to: '/outline', cta }
    }
    if (!chapterStatus(i.chapters).started) return { n: '⑤', label: '细纲', to: '/chapters', cta: '去拆章' }
  }
  if (empty) {
    return {
      n: '⑥',
      label: '正文',
      to: `/manuscript?index=${empty.index}`,
      cta: `写第 ${empty.index} 章`,
      nextChapter: empty.index,
    }
  }
  // 有正文但很久没动笔：别带去排发布/修订，先把人拉回正文接着写
  const idleDays = i.lastWrite ? Math.floor((Date.now() - i.lastWrite) / 864e5) : Infinity
  if (idleDays >= STALE_DAYS) return { n: '⑥', label: '正文', to: '/manuscript', cta: '继续写' }
  if (i.opsDays === 0) return { n: '⑦', label: '运营', to: '/ops', cta: '去排发布' }
  return { n: '⑧', label: '修订', to: '/revision', cta: '去修订' }
}

