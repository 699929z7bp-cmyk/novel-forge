import type { DirectionProfile } from '../db/types'

export interface DirectionTemplate {
  id: string
  name: string
  tag: string
  pitch: string
  values: Pick<
    DirectionProfile,
    'pov' | 'structure' | 'tone' | 'style' | 'mainPleasure' | 'mainHook' | 'likeWhat' | 'different'
  >
  discipline: string[]
}

/**
 * 题材模板只填「空白」：已经写过的字段不覆盖。
 * 想换一套，要在界面上勾「覆盖已填」，再点一次；不拿模板替人做决定。
 */
export const DIRECTION_TEMPLATES: DirectionTemplate[] = [
  {
    id: 'rules-horror',
    name: '规则怪谈',
    tag: '悬疑 · 第一人称',
    pitch: '规则流日常 + 生存压力：每一章都要用一条规则换一次安全，读者跟主角一起算。',
    values: {
      pov: '第一人称',
      structure: '单线推进',
      tone: '悬疑压迫',
      style: '白描快节奏',
      mainPleasure: '揭秘',
      mainHook: '危机',
      likeWhat: '《我在规则怪谈里当物业》这种规则流日常',
      different: '主角靠业主满意度 KPI 存活，不是靠打怪',
    },
    discipline: ['不写超过 300 字的设定说明文', '不让主角连续两章被动挨打', '不为了让读者爽而让反派降智'],
  },
  {
    id: 'urban-power',
    name: '都市异能',
    tag: '都市 · 升级流',
    pitch: '能力有明确代价，升级要付账：爽点来自「用得起」，不是「随便开挂」。',
    values: {
      pov: '第三人称限知',
      structure: '单线推进',
      tone: '爽感优先',
      style: '白描快节奏',
      mainPleasure: '升级',
      mainHook: '悬念',
      likeWhat: '都市异能升级流，开局拿到一个会反噬的能力',
      different: '每次用能力都要拿一段记忆换，越强越记不清自己',
    },
    discipline: ['不写没有代价的能力升级', '不写超过 300 字的设定说明文', '不写没有具体目标的章'],
  },
  {
    id: 'female-romance',
    name: '女频言情',
    tag: '言情 · 双视角',
    pitch: '女主先搞事业，感情是副线：每章至少推进一次关系，但不靠误会拖三章。',
    values: {
      pov: '双视角交替',
      structure: '双线并行',
      tone: '轻松沙雕',
      style: '细节铺陈',
      mainPleasure: '情感',
      mainHook: '反转',
      likeWhat: '《先婚后爱》这类先签合同、后谈感情的都市言情',
      different: '女主先搞事业，男主是她的甲方，感情线跟着项目进度走',
    },
    discipline: ['不写误会拖三章', '不让男主替女主做决定', '不写没有关系推进的章'],
  },
  {
    id: 'history-travel',
    name: '历史穿越',
    tag: '历史 · 种田基建',
    pitch: '不靠系统，只靠现代管理经验：每章解决一个具体问题，代价是暴露身份的风险。',
    values: {
      pov: '第三人称限知',
      structure: '单线推进',
      tone: '悬疑压迫',
      style: '细节铺陈',
      mainPleasure: '揭秘',
      mainHook: '危机',
      likeWhat: '《回到明朝当王爷》那种用现代经验改历史的穿越',
      different: '主角不靠系统，只靠项目管理，每解决一个问题就多一个怀疑他的人',
    },
    discipline: ['不写现代词汇直接穿越', '不写超过 300 字的制度说明', '不让历史人物集体降智'],
  },
]

/**
 * 返回只含「要改的字段」的 patch，以及实际填了几项。
 * overwrite=false 时只补空字段 / 空纪律槽；true 时八项与纪律整组替换。
 */
export function applyDirectionTemplate(
  dir: DirectionProfile,
  tpl: DirectionTemplate,
  overwrite = false,
): { patch: Partial<DirectionProfile>; filled: number } {
  const keys = Object.keys(tpl.values) as Array<keyof DirectionTemplate['values']>
  const patch: Partial<DirectionProfile> = {}
  let filled = 0
  for (const key of keys) {
    if (overwrite || !String(dir[key] ?? '').trim()) {
      patch[key] = tpl.values[key]
      filled += 1
    }
  }

  const next = overwrite ? [] : [...(dir.discipline ?? [])]
  let added = 0
  for (const rule of tpl.discipline) {
    if (next.includes(rule)) continue
    if (overwrite) {
      if (next.length < 3) {
        next.push(rule)
        added += 1
      }
      continue
    }
    const idx = next.findIndex((x) => !x.trim())
    if (idx >= 0) {
      next[idx] = rule
      added += 1
    } else if (next.length < 3) {
      next.push(rule)
      added += 1
    }
  }
  if (added) {
    patch.discipline = next
    filled += 1
  }
  return { patch, filled }
}
