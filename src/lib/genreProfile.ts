/**
 * 题材适配（0.9.7 重构）：一本书选定题材之后，哪些界面、哪些栏目、哪些候选项跟它无关。
 *
 * 两条轴，互相不限制：
 *  - **题材**（大类 = 题材池 7 个，子类 = 具体题材 34 个）：决定「这一步在不在问这本书」。
 *  - **频道**（11 个）：决定读者池、指标与节奏，但**不决定能写什么题材**。
 *    玄幻可以写女频，言情也可以写男频；这里没有任何「某题材只能某频道」的映射，
 *    换题材时也不会再去清空频道（旧版本会，那正是写死的地方）。
 *
 * 四条硬规矩（改这里之前先读一遍）：
 *  1) 没选题（genreGroup 为空）一律全显示。空白书不该被猜成任何一类；猜错比多给更糟。
 *  2) 「无关」= 不渲染，不是折叠。折叠会让人以为里面藏着东西，正是这次要治的病。
 *  3) 只关入口与栏目，不关路由：老链接、分享链接、收藏的地址仍然打得开，不 404。
 *  4) 隐藏不等于删数据。被收起来的栏目，历史条目仍在库里、仍进备份与导出；
 *     改回题材或换个子类，它会原样回来。绝不因为换了题材就清空任何一张表。
 *
 * 单一真源：Layout（侧栏）/ CommandPalette（跳转面板）/ SetupPage（题材与标签候选）/
 * SettingPage（设定栏目与体检）/ OverviewPage（年表卡与完备度）/ settingStatus（分母）/
 * chapterTemplates（细纲范例）/ directionTemplates（方向模板）/ export（导出叫法）都读这里。
 */
import { CHANNELS, FACTION_TYPES, TAG_POOL, WORLD_DIMENSIONS, type ChannelDef } from './options'
import { SETTING_TABS } from './settingTabs'
import { RELATION_TYPES } from './relations'
import { NAV_GROUPS } from './stages'
import type { SettingGroupKey } from './settingStatus'

/** 只有「大类 + 子类」都定下来才算 ready；没定题材时不猜 */
export interface GenreProfile {
  /** 题材池（大类），如「幻想类」 */
  group: string
  /** 具体题材（子类），如「玄幻」「灵异/志怪」 */
  subs: string[]
  /** 频道只记录、不参与题材判定 */
  channel: string
  ready: boolean
  /** 该题材不显示的路由（入口层） */
  hiddenPages: string[]
  /** 默认关闭、该题材要打开的路由（如同人 / 穿书的原作宇宙） */
  shownPages: string[]
  /** 该题材不显示的设定栏目（SETTING_TABS 的 id） */
  hiddenTabs: string[]
  /** 该题材不显示的世界观维度 */
  hiddenWorldDims: string[]
  /** 该题材不显示的关系预设 */
  hiddenRelations: string[]
  /** 标签候选（值为 TAG_POOL 的成员） */
  tags: string[]
  /** 势力类型候选（值为 FACTION_TYPES 的成员） */
  factionTypes: string[]
  /** 界面上的叫法：同一件事在不同题材里不是同一个词 */
  labels: {
    /** 「力量体系 / 境界 / 科技等级 / 军衔与装备」 */
    power: string
    /** 「金手指 / 核心优势」 */
    golden: string
    /** 「势力 / 阵营 / 朝堂与门阀 / 门派与帮会」 */
    faction: string
    /** 「架空年表 / 事件年表 / 纪年大事表 / 战事年表」 */
    timeline: string
  }
}

/** 默认全开的一批路由 */
const ALL_PAGES = [
  '/overview', '/projects', '/setup', '/direction', '/setting', '/outline',
  '/chapters', '/manuscript', '/ops', '/revision', '/characters', '/foreshadows',
  '/timeline', '/materials', '/ai', '/settings', '/sync-ledger', '/verify',
  '/contracts', '/compliance',
]

/**
 * 「系列 / 宇宙」不属于题材（2027-01-02）。
 *
 * 以前它靠 `showPages` 只对同人 / 穿书打开，于是「都市三部曲共用一套世界观」这件事
 * 在现代都市里根本没有入口 —— 而系列恰恰是最常见的非同一本书需求。
 * 现在它是库级结构：只要库里有系列或不止一本书，就该能进。
 * 进不进得去由项目库的入口条件决定（见 ProjectsPage 的 `universeEligible`），
 * 不再由单本书的题材决定。
 */
const ALWAYS_OPEN = ['/universe']

/** 默认关闭的页：不在 ALL_PAGES 里，但 ALWAYS_OPEN 里的例外放行 */
const OFF_BY_DEFAULT = ['/universe']

const ALL_TABS = SETTING_TABS.map((t) => t.id as string)
const ALL_DIMS = [...WORLD_DIMENSIONS] as string[]
const ALL_RELATIONS = [...RELATION_TYPES] as string[]
const ALL_TAGS = [...TAG_POOL] as string[]
const ALL_FACTION_TYPES = [...FACTION_TYPES] as string[]

interface Rule {
  hidePages?: string[]
  showPages?: string[]
  hideTabs?: string[]
  /** 显式写 true = 本子类「金手指 / 力量体系」两栏都要（覆盖大类与频道的隐藏） */
  keepTabs?: boolean
  hideDims?: string[]
  hideRelations?: string[]
  tags?: string[]
  factionTypes?: string[]
  labels?: Partial<GenreProfile['labels']>
}

/** 两个「现实题材都用不上」的栏目：现实与时代类的通用口径 */
const REALISM: Rule = { hideTabs: ['力量体系', '金手指'], hideDims: ['历史'] }

/**
 * 七个题材池的默认口径。
 *
 * 判断依据不是「这个题材能不能用」，而是「不写这类书的作者，会不会觉得这一步在问他别的书」。
 * 池子里的默认口径取「这个池最常见的那批书」，具体题材再往下收（见 SUB_RULES）。
 */
const GROUP_RULES: Record<string, Rule> = {
  幻想类: {
    // 玄幻 / 奇幻 / 魔幻 都要境界、宗门、架空年表：池子默认全给，科幻与灵异在子类里收
    tags: ['系统', '重生', '穿越', '无敌', '群像', '无CP', '反派', '长生', '宗门', '灵气复苏', '幕后黑手', '开局流'],
    factionTypes: ['宗门', '家族', '教派', '势力', '其他'],
    labels: { power: '境界', faction: '宗门与家族', timeline: '架空年表' },
  },
  现实与时代类: {
    ...REALISM,
    hideRelations: ['师徒'],
    tags: ['群像', '现实', '成长', '职场', '校园', '年代', '娱乐圈', '乡土', '慢热', '日常'],
    factionTypes: ['组织', '家族', '官府', '其他'],
    labels: { faction: '组织与人情', golden: '核心优势', timeline: '事件年表' },
  },
  '历史、古风类': {
    hideTabs: ['力量体系', '金手指'],
    tags: ['权谋', '宫斗', '宅斗', '江湖', '武侠', '群像', '穿越', '重生', '种田'],
    factionTypes: ['官府', '家族', '势力', '帮派', '其他'],
    labels: { faction: '朝堂与门阀', timeline: '纪年大事表' },
  },
  '悬疑、推理、冒险类': {
    hideTabs: ['力量体系', '金手指'],
    tags: ['刑侦', '本格', '社会派', '灵异', '规则怪谈', '克苏鲁', '群像', '无CP', '幕后黑手'],
    factionTypes: ['组织', '官府', '势力', '帮派', '其他'],
    labels: { timeline: '事件年表', faction: '组织与势力' },
  },
  '竞技、成长、游戏类': {
    tags: ['电竞', '副本', '成长', '群像', '系统', '爽文', '经营', '基建'],
    factionTypes: ['组织', '势力', '家族', '其他'],
    labels: { power: '等级体系', faction: '队伍与联盟', timeline: '赛季与版本年表' },
  },
  '轻松治愈、特殊风格类': {
    hideTabs: ['力量体系'],
    tags: ['日常', '轻松', '治愈', '种田', '美食', '慢热', '群像', '穿书', '快穿'],
    factionTypes: ['组织', '家族', '其他'],
    labels: { timeline: '时间线', faction: '人情与邻里' },
  },
  '战争、军事、势力类': {
    hideTabs: ['金手指'],
    tags: ['军事', '战争', '权谋', '群像', '基建', '反派'],
    factionTypes: ['势力', '官府', '家族', '帮派', '其他'],
    labels: { power: '军衔与实力', faction: '阵营与军阀', timeline: '战事年表' },
  },
}
/**
 * 题材池名的别名（2027-01-02）。
 *
 * 池名末字有「类 / 向」两种写法（用户清单里是「历史、古风向」「战争、军事、势力向」，
 * 库里存的是「…类」）。改键要连带动库里所有已存的 genreGroup 值，收益只是措辞，
 * 所以不迁移数据 —— 而是让两种写法都认：旧数据、外部导入、手抄的清单都能落到同一套规则上。
 */
const GROUP_ALIASES: Record<string, string> = {
  '历史、古风向': '历史、古风类',
  '战争、军事、势力向': '战争、军事、势力类',
}

/** 池名归一：认不出的原样返回（不猜、不强行归类） */
export function canonGroup(raw?: string): string {
  const g = String(raw ?? '').trim()
  return GROUP_ALIASES[g] ?? g
}
/**
 * 具体题材（子类）的口径：34 条，键必须与 options.ts 的 SUB_GENRES 原值一致。
 * 只写「和本池默认口径确实不同」的项；相同就不写，免得两处各说一套。
 */
const SUB_RULES: Record<string, Rule> = {
  // ---------- 幻想类 ----------
  玄幻: {
    tags: ['系统', '重生', '穿越', '无敌', '宗门', '灵气复苏', '签到', '长生', '苟道', '扮猪吃虎', '反派', '开局流'],
    labels: { power: '境界', faction: '宗门与家族', timeline: '架空年表' },
  },
  奇幻: {
    tags: ['系统', '穿越', '群像', '无敌', '长生', '反派', '幕后黑手'],
    labels: { power: '力量体系', faction: '阵营与结社', timeline: '架空年表' },
  },
  魔幻: {
    tags: ['系统', '重生', '群像', '反派', '长生'],
    labels: { power: '魔力等级', faction: '家族与教团', timeline: '架空年表' },
  },
  科幻: {
    hideTabs: ['力量体系', '金手指'],
    tags: ['机甲', '星际', '末世', '系统', '群像', '无CP', '长生', '克苏鲁'],
    factionTypes: ['组织', '势力', '其他'],
    labels: { power: '科技等级', faction: '阵营', timeline: '纪年大事表' },
  },
  '末世/灾变': {
    hideTabs: ['金手指'],
    tags: ['末世', '末日', '群像', '系统', '无CP', '反派'],
    labels: { power: '进化等级', faction: '幸存者阵营', timeline: '灾变纪年' },
  },
  无限流: {
    hideRelations: ['师徒'],
    tags: ['无限流', '副本', '规则怪谈', '群像', '系统', '无CP'],
    labels: { power: '强化等级', timeline: '轮回记录' },
  },
  '灵异/志怪': {
    hideTabs: ['力量体系', '金手指'],
    hideDims: ['经济'],
    tags: ['灵异', '克苏鲁', '规则怪谈', '群像', '无CP'],
    factionTypes: ['官府', '教派', '家族', '其他'],
    labels: { faction: '道门与乡绅', timeline: '事件年表' },
  },

  // ---------- 现实与时代类 ----------
  现代都市: { hideRelations: ['师徒'], tags: ['群像', '现实', '职场', '成长', '爽文'], labels: { faction: '组织与公司' } },
  校园: { hideTabs: ['力量体系', '金手指', '势力'], hideRelations: ['师徒'], tags: ['校园', '成长', '群像', '日常', '暗恋成真'] },
  娱乐圈: { tags: ['娱乐圈', '群像', '爽文', '成长'], labels: { faction: '公司与团队' } },
  职场: { hideRelations: ['师徒'], tags: ['职场', '现实', '成长', '群像'], labels: { faction: '组织与公司', golden: '核心优势' } },
  年代文: { tags: ['年代', '群像', '现实', '种田'], labels: { faction: '单位与人情', timeline: '年代纪事' } },
  '乡土/乡村': { tags: ['乡土', '现实', '群像', '种田', '慢热'], labels: { faction: '村里的人情', timeline: '年月记事' } },
  现实向社会题材: { hideRelations: [], tags: ['现实', '社会派', '群像', '慢热'], labels: { faction: '机构与关系' } },

  // ---------- 历史、古风类 ----------
  '古言/古代世俗': {
    hideRelations: ['上下级'],
    tags: ['宫斗', '宅斗', '权谋', '双强', '先婚后爱', '群像', '重生'],
    labels: { faction: '门第与人情', timeline: '纪年大事表' },
  },
  '历史（正史向）': { tags: ['权谋', '群像', '反派'], labels: { faction: '朝堂与门阀', timeline: '纪年大事表' } },
  历史架空: { tags: ['权谋', '穿越', '群像', '基建', '战争'], labels: { faction: '朝堂与门阀', timeline: '架空纪年' } },
  武侠: {
    tags: ['武侠', '江湖', '群像', '复仇', '爽文'],
    factionTypes: ['家族', '势力', '官府', '帮派', '其他'],
    labels: { power: '武功境界', faction: '门派与帮会', timeline: '江湖纪事' },
  },
  权谋: { tags: ['权谋', '宫斗', '群像', '反派'], labels: { faction: '派系与门阀', timeline: '纪年大事表' } },

  // ---------- 悬疑、推理、冒险类 ----------
  本格推理: { hideDims: ['经济'], tags: ['本格', '刑侦', '无CP'], labels: { timeline: '事件年表' } },
  社会派推理: { tags: ['社会派', '现实', '群像'], labels: { faction: '机构与人情' } },
  悬疑: { tags: ['灵异', '规则怪谈', '无CP', '幕后黑手', '群像'], labels: { timeline: '事件年表' } },
  '探案/刑侦': { tags: ['刑侦', '本格', '群像'], labels: { faction: '警队与团伙' } },
  冒险探秘: { hideTabs: ['金手指'], tags: ['群像', '悬疑', '成长'], labels: { power: '能力与器械', timeline: '行程年表' } },

  // ---------- 竞技、成长、游戏类 ----------
  竞技: { tags: ['电竞', '成长', '群像', '爽文'], labels: { power: '等级与排名', timeline: '赛季年表', faction: '队伍与联盟' } },
  游戏: { tags: ['副本', '电竞', '系统', '爽文', '群像'], labels: { power: '等级体系', timeline: '版本年表', faction: '公会与阵营' } },
  '经营/基建': { hideTabs: ['力量体系'], tags: ['经营', '基建', '种田', '群像'], labels: { power: '规模等级', faction: '组织与商户', timeline: '建设年表' } },

  // ---------- 轻松治愈、特殊风格类 ----------
  种田: { tags: ['种田', '日常', '慢热', '治愈', '群像'], labels: { timeline: '时间线' } },
  美食: { hideTabs: ['金手指', '势力'], tags: ['美食', '日常', '治愈', '慢热'] },
  治愈日常: { hideTabs: ['金手指', '势力'], tags: ['日常', '治愈', '轻松', '慢热'] },
  快穿: { tags: ['快穿', '系统', '重生', '群像'], labels: { power: '任务评级', timeline: '任务序列', faction: '任务方与配角' } },
  '穿书/穿游': { tags: ['穿书', '穿越', '系统', '爽文'], labels: { power: '原书设定', timeline: '原书时间线' } },

  // ---------- 战争、军事、势力类 ----------
  军事: { tags: ['军事', '战争', '群像'], labels: { power: '军衔与装备', faction: '阵营与部队', timeline: '战事年表' } },
  '战争/争霸': { tags: ['战争', '权谋', '群像', '基建'], labels: { power: '国力等级', faction: '势力与盟友', timeline: '战事年表' } },
}

/**
 * 频道口径：频道**不决定题材**，只决定两件与界面有关的事。
 *  - 同人 / 穿书 才需要「原作宇宙」这一页；
 *  - 严肃文学、古典传统小说、少儿向 不看「力量体系 / 金手指」这两栏。
 * 换频道不清数据、不清题材，也不清频道本身。
 *
 * 键必须与 options.ts 的 CHANNELS.value 逐字一致（含空格与全角括号）：
 * 「无CP」少一个空格就查不到，整条规则静默失效——勾了「无 CP」的书仍会出现「暗恋」。
 * `tests/channelRules.test.ts` 钉住这一点，别再靠肉眼对。
 */
/**
 * 频道的口径。
 *
 * **频道只影响「推荐的标签」「几个叫法」「有没有原作宇宙」，绝不 hideTabs。**
 * 这一条是 2027-01-02 改的：原来 少儿 / 严肃文学 / 古典 三个频道各写了
 * `hideTabs: ['力量体系', '金手指']`，于是「玄幻 + 严肃文学」「幻想 + 少儿向」
 * 这种完全成立（而且很常见）的组合，力量体系栏会被频道悄悄拿走 ——
 * 频道决定的是读者池与指标，不是「这本书有没有境界」。题材那一步才管这个。
 */
export const CHANNEL_RULES: Record<string, Rule> = {
  男频: { tags: ['系统', '重生', '无敌', '爽文', '群像'] },
  女频: { tags: ['双强', '先婚后爱', '宫斗', '宅斗', '暗恋成真', '群像'] },
  '纯爱（耽美）': { tags: ['双男主', 'HE', '破镜重圆', '救赎', '暗恋成真'] },
  '百合（GL）': { tags: ['双女主', 'HE', '救赎', '日常'] },
  '无 CP': { tags: ['无CP', '群像', '成长'], hideRelations: ['暗恋'] },
  '多元（性向多元）': { tags: ['群像', 'HE', '救赎'] },
  同人衍生小说: { tags: ['同人', '原著向', 'AU'], labels: { timeline: '原作年表' } },
  轻小说: { tags: ['轻松', '日常', '校园', '单元剧'], labels: { power: '设定等级' } },
  '少儿 / 青少年文学（少年向）': { tags: ['成长', '校园', '轻松', '群像'], hideRelations: ['婚姻'] },
  严肃文学: { tags: ['现实', '群像', '慢热'] },
  古典传统小说: {
    tags: ['群像', '现实', '慢热'],
    labels: { faction: '门第与家族', timeline: '纪年' },
  },
}

/** 没选题时的口径：全给。见文件头第 1 条 */
export function openProfile(): GenreProfile {
  return {
    group: '',
    subs: [],
    channel: '',
    ready: false,
    hiddenPages: [],
    shownPages: [],
    hiddenTabs: [],
    hiddenWorldDims: [],
    hiddenRelations: [],
    tags: [...ALL_TAGS],
    factionTypes: [...ALL_FACTION_TYPES],
    labels: { power: '力量体系', golden: '金手指', faction: '势力', timeline: '年表' },
  }
}

/** 数组规则一律「并」：大类和子类各自关掉的都算关掉；要重新打开得写 keepTabs */
function union(a: string[], b?: string[]): string[] {
  return b && b.length ? [...new Set([...a, ...b])] : a
}

/**
 * 解析一本书的适配档案。
 * 传入的只要求有 genreGroup / subGenres / channel：调用方给 Project 或表单草稿都行。
 */
export function profileOf(
  project?: { genreGroup?: string; subGenres?: string[]; channel?: string } | null,
): GenreProfile {
  const group = canonGroup(project?.genreGroup)
  const subs = (project?.subGenres ?? []).map((s) => String(s ?? '').trim()).filter(Boolean)
  const channel = String(project?.channel ?? '').trim()
  // 频道对界面有影响，但「没选题」这条硬规矩优先：一本书一个字都没填时，不因为选了频道就少半屏
  if (!group) {
    const base = openProfile()
    const chRule = CHANNEL_RULES[channel]
    if (!chRule) return { ...base, channel }
    return { ...base, channel, shownPages: chRule.showPages ?? [], tags: chRule.tags ?? base.tags }
  }

  // 标签从空开始收：题材给什么就用什么，频道只在题材一个字都没给时兜底。
  // 反过来（频道后写覆盖）会把「悬疑」的灵异 / 规则怪谈整条盖成「系统 / 无敌」，实测过。
  let p: GenreProfile = { ...openProfile(), group, subs, channel, ready: true, tags: [] }

  /** tagsMode='fill'：只在还没有标签时补，用来守住「题材优先」 */
  const apply = (rule?: Rule, tagsMode: 'override' | 'fill' = 'override') => {
    if (!rule) return
    const nextTags =
      rule.tags && rule.tags.length
        ? tagsMode === 'fill' && p.tags.length
          ? p.tags
          : rule.tags
        : p.tags
    p = {
      ...p,
      hiddenPages: union(p.hiddenPages, rule.hidePages),
      shownPages: union(p.shownPages, rule.showPages),
      hiddenTabs: rule.keepTabs
        ? p.hiddenTabs.filter((t) => t !== '金手指' && t !== '力量体系')
        : union(p.hiddenTabs, rule.hideTabs),
      hiddenWorldDims: union(p.hiddenWorldDims, rule.hideDims),
      hiddenRelations: union(p.hiddenRelations, rule.hideRelations),
      tags: nextTags,
      factionTypes: rule.factionTypes ?? p.factionTypes,
      labels: { ...p.labels, ...rule.labels },
    }
  }

  // 顺序：题材池默认 → 具体题材 → 频道。后面的能覆盖前面的叫法，隐藏项一律「并」；
  // 标签例外：题材可以逐层收窄，频道只补空 —— 选「男频」不该把悬疑的标签全换成系统/无敌。
  apply(GROUP_RULES[group])
  for (const s of subs) apply(SUB_RULES[s])
  apply(CHANNEL_RULES[channel], 'fill')
  if (!p.tags.length) p.tags = [...ALL_TAGS]
  // 归一：显式打开的页从「关闭」名单里摘掉，免得两个名单打架
  p.hiddenPages = p.hiddenPages.filter((x) => !p.shownPages.includes(x))
  return p
}

/** 这一页该不该出现在入口里（侧栏 / 跳转面板 / 首页卡） */
export function pageVisible(p: GenreProfile, to: string): boolean {
  if (p.shownPages.includes(to)) return true
  if (ALWAYS_OPEN.includes(to)) return true
  if (p.hiddenPages.includes(to)) return false
  if (OFF_BY_DEFAULT.includes(to)) return p.shownPages.includes(to)
  if (!p.ready) return true
  return ALL_PAGES.includes(to)
}

/** 侧栏分组：按档案过滤后的 NAV_GROUPS 副本；组里一条都不剩就整组不出现 */
export function navGroupsFor(p: GenreProfile): { label: string; items: string[]; count?: boolean }[] {
  return NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((to) => pageVisible(p, to)) })).filter(
    (g) => g.items.length > 0,
  )
}

/** 设定页栏目：按档案过滤后的 SETTING_TABS（保持原顺序与量词） */
export function settingTabsFor(p: GenreProfile) {
  const out = SETTING_TABS.filter((t) => !p.hiddenTabs.includes(t.id))
  return (out.length ? out : SETTING_TABS) as typeof SETTING_TABS
}

/** 栏目叫法：同一栏在这本书里叫什么（言情不叫「势力」，历史叫「朝堂与门阀」） */
export function tabLabelOf(p: GenreProfile, id: string): string {
  if (id === '力量体系') return p.labels.power
  if (id === '金手指') return p.labels.golden
  if (id === '势力') return p.labels.faction
  return id
}

/**
 * 频道候选：**永远是全部 11 个**，不按题材收。
 * 这个函数留着是为了让「频道与题材解耦」这件事只有一处实现 ——
 * 任何地方想按题材筛频道，都得先改这里，改的时候会看到这段注释。
 */
export function channelsFor(_p?: GenreProfile): ChannelDef[] {
  return CHANNELS
}

/** 标签候选：只影响「建议」列表，作者仍可手打任意标签 */
export function tagsFor(p: GenreProfile): string[] {
  if (!p.ready) return [...ALL_TAGS]
  const hit = p.tags.filter((t) => ALL_TAGS.includes(t))
  return hit.length ? hit : [...ALL_TAGS]
}

/** 世界观维度候选：现实题材没有「历史」维度，灵异与本格不追「经济」 */
export function worldDimsFor(p: GenreProfile): string[] {
  return ALL_DIMS.filter((d) => !p.hiddenWorldDims.includes(d))
}

/** 关系预设：无 CP 不需要「暗恋」；作者自建的类型不受影响 */
export function relationsFor(p: GenreProfile): string[] {
  return ALL_RELATIONS.filter((r) => !p.hiddenRelations.includes(r))
}

/** 势力类型候选：都市没有「宗门 / 教派」，武侠没有「组织」 */
export function factionTypesFor(p: GenreProfile): string[] {
  return p.factionTypes.length ? p.factionTypes : [...ALL_FACTION_TYPES]
}

/** 年表那张卡在本书里叫什么 */
export function timelineTitleOf(p: GenreProfile): string {
  return p.labels.timeline
}

/**
 * 设定完成度里该按题材收起来的组。
 *
 * 分母必须跟着栏目走：藏了「金手指 / 力量体系」两栏，体检还写「6/8」，
 * 作者盯着永远填不满的两格，只会去建一堆自己不需要的东西。
 */
export function hiddenGroupKeys(p: GenreProfile): SettingGroupKey[] {
  const out: SettingGroupKey[] = []
  if (p.hiddenTabs.includes('势力')) out.push('factions')
  if (p.hiddenTabs.includes('金手指')) out.push('goldenFingers')
  if (p.hiddenTabs.includes('力量体系')) out.push('power')
  return out
}

/** 设定页有几栏被题材收起来了：给作者一句实话，别让人以为数据没了 */
export function hiddenTabNote(p: GenreProfile): string | null {
  const hidden = ALL_TABS.filter((t) => p.hiddenTabs.includes(t))
  if (!hidden.length) return null
  const who = [p.group, ...p.subs, p.channel].filter(Boolean).join(' / ')
  return '「' + hidden.join('、') + '」与当前题材（' + who + '）无关，已不显示；库里已有的条目仍在，改题材大类或换具体题材就会回来。'
}

/** 给测试与文档用：把一本题材的完整口径摊平成一屏文字 */
export function describeProfile(p: GenreProfile): string {
  return [
    '题材：' + (p.ready ? [p.group, ...p.subs].filter(Boolean).join(' / ') : '未选题（全显示）'),
    '频道：' + (p.channel || '未选'),
    '隐藏栏目：' + (p.hiddenTabs.join('、') || '无'),
    '维度：' + worldDimsFor(p).join('、'),
    '年表叫法：' + p.labels.timeline,
    '叫法：力量体系→' + p.labels.power + '、势力→' + p.labels.faction + '、年表→' + p.labels.timeline,
  ].join(' | ')
}