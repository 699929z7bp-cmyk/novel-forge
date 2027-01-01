import type { DirectionProfile } from '../db/types'
import type { GenreProfile } from './genreProfile'

export interface DirectionTemplate {
  id: string
  name: string
  tag: string
  /** 这套模板服务哪些具体题材（与 options.ts 的 SUB_GENRES 原值同名）；空数组 = 通用 */
  groups: string[]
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
 *
 * 题材适配（见 genreProfile.ts）：写言情的作者不该在列表里看见「规则怪谈」，
 * 写玄幻的作者也不该发现这里根本没有自己这一类。九大类各有一套，认不出就用通用那套。
 */
export const DIRECTION_TEMPLATES: DirectionTemplate[] = [
  {
    id: 'rules-horror',
    name: '规则怪谈',
    tag: '悬疑 · 第一人称',
    groups: ['悬疑', '灵异/志怪', '本格推理', '社会派推理', '探案/刑侦', '冒险探秘'],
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
    groups: ['现代都市', '职场', '娱乐圈', '校园'],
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
    groups: ['古言/古代世俗', '现代都市'],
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
    groups: ['历史（正史向）', '历史架空', '权谋', '武侠'],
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
  {
    id: 'xianxia-rise',
    name: '仙侠正道',
    tag: '仙侠 · 长线经营',
    groups: ['玄幻', '奇幻', '魔幻'],
    pitch: '一境界一层代价：升级靠资源与人情两条腿，越往上越难借力。',
    values: {
      pov: '第三人称限知',
      structure: '单线推进',
      tone: '克制写实',
      style: '细节铺陈',
      mainPleasure: '升级',
      mainHook: '悬念',
      likeWhat: '正统仙侠，资源紧张，人人都在算自己的气运',
      different: '每次破境都要还一笔人情债，境界越高越没人敢帮',
    },
    discipline: ['不写没有代价的破境', '不写超过 300 字的境界说明', '不让长辈集体降智成全主角'],
  },
  {
    id: 'xuanhuan-rise',
    name: '东方玄幻',
    tag: '玄幻 · 热血爽文',
    groups: ['玄幻'],
    pitch: '一章一口气：有明确的对手、明确的输赢，主角每次都赢得比上次贵一点。',
    values: {
      pov: '第三人称限知',
      structure: '单线推进',
      tone: '热血',
      style: '白描快节奏',
      mainPleasure: '打脸',
      mainHook: '危机',
      likeWhat: '少年从底层一步步打上来的热血玄幻',
      different: '赢一次就要背一次更大的名声，名声总比实力先到',
    },
    discipline: ['不在同一章里连升两级', '不写超过 300 字的体系说明', '不让对手只会站着嘲讽'],
  },
  {
    id: 'scifi-hard',
    name: '科幻硬核',
    tag: '科幻 · 技术推演',
    groups: ['科幻', '末世/灾变', '无限流'],
    pitch: '每个设定都要付物理账：读者信的是推演，不是名词。',
    values: {
      pov: '第三人称限知',
      structure: '单线推进',
      tone: '克制写实',
      style: '白描快节奏',
      mainPleasure: '揭秘',
      mainHook: '新信息',
      likeWhat: '硬科幻，一个技术设定带动整条故事线',
      different: '每次用技术解决问题，都要先交代它坏了会死多少人',
    },
    discipline: ['不写没有代价的技术', '不写超过 300 字的世界观说明', '不靠「量子」这类词糊弄过去'],
  },
  {
    id: 'game-level',
    name: '游戏竞技',
    tag: '游戏 · 版本推进',
    groups: ['游戏', '竞技', '经营/基建'],
    pitch: '一章一局：机制先讲清，输赢要有据可查，爽点来自「看得懂的操作」。',
    values: {
      pov: '第三人称限知',
      structure: '单线推进',
      tone: '热血',
      style: '白描快节奏',
      mainPleasure: '升级',
      mainHook: '悬念',
      likeWhat: '电竞 or 网游，主角靠读懂机制赢下本该输的局',
      different: '主角不靠手速，靠读版本改动，赢在别人还没反应过来的时候',
    },
    discipline: ['不写没有机制的胜利', '不写超过 300 字的数值说明', '不让对手突然犯低级错误'],
  },
  {
    id: 'derivative-canon',
    name: '同人衍生',
    tag: '衍生 · 原作同框',
    groups: ['穿书/穿游', '快穿'],
    pitch: '尊重原作既成事实，只补原作没写的空白：读者的爽点是「原来可以这样」。',
    values: {
      pov: '第三人称限知',
      structure: '单线推进',
      tone: '轻松沙雕',
      style: '细节铺陈',
      mainPleasure: '情感',
      mainHook: '反转',
      likeWhat: '同人续写，主角站在原作时间线的空隙里做事',
      different: '不改原作结局，只把原作一笔带过的那几年填满',
    },
    discipline: ['不推翻原作既定事实', '不让原作角色替主角开挂', '不写超过 300 字的原作复述'],
  },
  {
    id: 'daily-life',
    name: '生活流',
    tag: '日常 · 小目标',
    groups: ['种田', '美食', '治愈日常', '乡土/乡村', '年代文'],
    pitch: '一章做成一件小事，读者跟着把日子过好一点；不设大反派，压力来自具体的人情与拮据。',
    values: {
      pov: '第三人称限知',
      structure: '单元剧',
      tone: '克制写实',
      style: '细节铺陈',
      mainPleasure: '情感',
      mainHook: '新信息',
      likeWhat: '种田 / 美食 / 小城日常这类「把日子过起来」的长篇',
      different: '每一章都要留下一样能看见的东西：一道菜、一笔账、一亩地',
    },
    discipline: ['不写没有具体成果的章', '不让冲突靠天灾硬推', '不写超过 300 字的风物说明'],
  },
  {
    id: 'war-drift',
    name: '争霸 / 战事',
    tag: '军事 · 群像',
    groups: ['军事', '战争/争霸'],
    pitch: '一章一步棋：目标具体到一座城、一条补给线；赢了要付代价，输了要留下人。',
    values: {
      pov: '第三人称全知',
      structure: '群像多线',
      tone: '热血',
      style: '白描快节奏',
      mainPleasure: '升级',
      mainHook: '危机',
      likeWhat: '争霸、军旅、割据这类「一步步打下来」的长篇',
      different: '每次胜利都要写清粮、人、地三样里少了哪一样',
    },
    discipline: ['不写没有后勤的胜利', '不让敌方集体降智', '不写超过 300 字的战况总结'],
  },
]

/** 认不出题材时用：不出现任何题材专属名词，八项照填但不预设套路 */
export const GENERAL_DIRECTION_TEMPLATE: DirectionTemplate = {
  id: 'general',
  name: '通用起步',
  tag: '不预设题材',
  groups: [],
  pitch: '第一章就把「谁、想要什么、被什么挡住」写清；之后每章只推进其中一项。',
  values: {
    pov: '第三人称限知',
    structure: '单线推进',
    tone: '克制写实',
    style: '白描快节奏',
    mainPleasure: '获得',
    mainHook: '悬念',
    likeWhat: '同类作品里最稳的那一本，读者知道自己在看什么',
    different: '主角每解决一件事，都要付出一个能被读者记住的代价',
  },
  discipline: ['不写超过 300 字的设定说明文', '不写没有具体目标的章', '不让配角只为推动情节而存在'],
}

/** 题材池兜底：子类一条都没命中时，按池子给一套，仍然不跨池乱借 */
const POOL_DEFAULT: Record<string, string> = {
  幻想类: 'xuanhuan-rise',
  现实与时代类: 'urban-power',
  '历史、古风类': 'history-travel',
  '悬疑、推理、冒险类': 'rules-horror',
  '竞技、成长、游戏类': 'game-level',
  '轻松治愈、特殊风格类': 'daily-life',
  '战争、军事、势力类': 'war-drift',
}

/**
 * 这套书该看到哪几套方向模板：先按具体题材精确命中，再按题材池给一套，认不出给通用。
 * 没选题（ready=false）时全给——不猜作者要写什么。
 */
export function directionTemplatesFor(p: GenreProfile): DirectionTemplate[] {
  if (!p.ready) return [...DIRECTION_TEMPLATES, GENERAL_DIRECTION_TEMPLATE]
  const hits = DIRECTION_TEMPLATES.filter((t) => t.groups.some((g) => p.subs.includes(g) || g === p.group))
  if (hits.length) return hits
  const byPool = DIRECTION_TEMPLATES.find((t) => t.id === POOL_DEFAULT[p.group])
  return byPool ? [byPool] : [GENERAL_DIRECTION_TEMPLATE]
}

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
