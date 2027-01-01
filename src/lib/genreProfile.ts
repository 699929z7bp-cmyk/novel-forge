/**
 * 题材适配（0.9.7）：一本书选定题材之后，哪些界面、哪些栏目、哪些候选项跟它无关。
 *
 * 为什么要有这一层：九大类下面读者群、指标、世界观形态差别极大。
 * 言情作者打开设定页看到「力量体系 0 级」「金手指 0 条」，现代都市打开侧栏看到「架空年表」，
 * 都是「软件以为你要写那个」。无关的东西不该折叠起来让人翻，而该根本不出现。
 *
 * 四条硬规矩（改这里之前先读一遍）：
 *  1) 没选题（genreGroup 为空）一律全显示。空白书不该被猜成任何一类；猜错比多给更糟。
 *  2) 「无关」= 不渲染，不是折叠。折叠会让人以为里面藏着东西，正是这次要治的病。
 *  3) 只关入口与栏目，不关路由：老链接、分享链接、收藏的地址仍然打得开，不 404。
 *  4) 隐藏不等于删数据。被收起来的栏目，历史条目仍在库里、仍进备份与导出；
 *     改回题材或换个子类，它会原样回来。绝不因为换了题材就清空任何一张表。
 *
 * 单一真源：Layout（侧栏）/ CommandPalette（跳转面板）/ SetupPage（频道与标签候选）/
 * SettingPage（设定栏目与体检）/ OverviewPage（年表卡与完备度）/ settingStatus（分母）都读这里。
 */
import { CHANNELS, FACTION_TYPES, TAG_POOL, WORLD_DIMENSIONS, type ChannelDef } from './options'
import { SETTING_TABS } from './settingTabs'
import { RELATION_TYPES } from './relations'
import { NAV_GROUPS } from './stages'
import type { SettingGroupKey } from './settingStatus'

/** 只有「大类 + 子类」都定下来才算 ready；没定题材时不猜 */
export interface GenreProfile {
  group: string
  subs: string[]
  ready: boolean
  /** 该题材不显示的路由（入口层） */
  hiddenPages: string[]
  /** 默认关闭、该题材要打开的路由（如 /universe） */
  shownPages: string[]
  /** 该题材不显示的设定栏目（SETTING_TABS 的 id） */
  hiddenTabs: string[]
  /** 该题材不显示的世界观维度 */
  hiddenWorldDims: string[]
  /** 该题材不显示的关系预设 */
  hiddenRelations: string[]
  /** 频道候选（值为 CHANNELS.value） */
  channels: string[]
  /** 标签候选（值为 TAG_POOL 的成员） */
  tags: string[]
  /** 势力类型候选（值为 FACTION_TYPES 的成员） */
  factionTypes: string[]
  /** 界面上的叫法：同一件事在不同题材里不是同一个词 */
  labels: {
    /** 「力量体系 / 等级体系 / 科技等级」 */
    power: string
    /** 「金手指 / 核心优势」 */
    golden: string
    /** 「势力 / 阵营 / 朝堂与门阀」 */
    faction: string
    /** 「架空年表 / 事件年表 / 时间线」 */
    timeline: string
  }
}

/** 默认全开的一批路由 */
const ALL_PAGES = [
  '/overview',
  '/projects',
  '/setup',
  '/direction',
  '/setting',
  '/outline',
  '/chapters',
  '/manuscript',
  '/ops',
  '/revision',
  '/characters',
  '/foreshadows',
  '/timeline',
  '/materials',
  '/ai',
  '/settings',
  '/sync-ledger',
  '/verify',
  '/contracts',
  '/compliance',
]

/** 默认关闭的页：不在 ALL_PAGES 里，靠 shownPages 打开 */
const OFF_BY_DEFAULT = ['/universe']

const ALL_TABS = SETTING_TABS.map((t) => t.id as string)
const ALL_DIMS = [...WORLD_DIMENSIONS] as string[]
const ALL_RELATIONS = [...RELATION_TYPES] as string[]
const ALL_CHANNELS = CHANNELS.map((c) => c.value)
const ALL_TAGS = [...TAG_POOL] as string[]
const ALL_FACTION_TYPES = [...FACTION_TYPES] as string[]

const MALE = ['男频付费', '男频免费', '短篇']
const FEMALE = ['女频付费', '女频免费', '短篇']

interface Rule {
  hidePages?: string[]
  showPages?: string[]
  hideTabs?: string[]
  /** 显式写 true = 本子类「金手指 / 力量体系」两栏都要（覆盖大类的隐藏） */
  keepTabs?: boolean
  hideDims?: string[]
  hideRelations?: string[]
  channels?: string[]
  tags?: string[]
  factionTypes?: string[]
  labels?: Partial<GenreProfile['labels']>
}

/**
 * 九大类的默认口径。子类只在「同一大类里差别真的够大」时才覆盖（见 SUB_RULES）。
 * 判断依据不是「这个题材能不能用」，而是「不写这类书的作者，会不会觉得这一步在问他别的书」。
 */
const GROUP_RULES: Record<string, Rule> = {
  玄幻: {
    channels: MALE,
    tags: ['系统', '重生', '穿越', '无敌', '群像', '无CP', '签到', '长生', '反派', '开局流', '苟道', '扮猪吃虎', '宗门', '灵气复苏', '克苏鲁', '幕后黑手'],
    factionTypes: ['宗门', '家族', '教派', '帮派', '势力', '其他'],
    labels: { timeline: '架空年表' },
  },
  都市: {
    hidePages: ['/timeline'],
    hideTabs: ['力量体系', '金手指'],
    hideDims: ['历史'],
    hideRelations: ['师徒'],
    channels: MALE,
    tags: ['系统', '重生', '穿越', '无敌', '群像', '直播', '幕后黑手', '反派', '扮猪吃虎', '灵气复苏', '签到'],
    factionTypes: ['组织', '帮派', '家族', '其他'],
    labels: { faction: '组织与公司', golden: '核心优势', timeline: '事件年表' },
  },
  仙侠: {
    channels: MALE,
    tags: ['系统', '重生', '穿越', '群像', '无CP', '签到', '长生', '苟道', '宗门', '灵气复苏'],
    factionTypes: ['宗门', '家族', '教派', '势力', '其他'],
    labels: { timeline: '架空年表' },
  },
  悬疑: {
    hidePages: ['/timeline'],
    hideTabs: ['力量体系', '金手指'],
    hideDims: ['经济'],
    channels: ['男频付费', '男频免费', '女频付费', '短篇'],
    tags: ['规则怪谈', '克苏鲁', '群像', '无CP', '幕后黑手', '反派', '重生', '直播'],
    factionTypes: ['组织', '势力', '帮派', '其他'],
    labels: { timeline: '事件年表' },
  },
  历史: {
    hideTabs: ['力量体系', '金手指'],
    channels: MALE,
    tags: ['重生', '穿越', '群像', '反派', '无敌', '长生'],
    factionTypes: ['官府', '家族', '势力', '帮派', '其他'],
    labels: { faction: '朝堂与门阀', timeline: '纪年大事表' },
  },
  科幻: {
    hideTabs: ['金手指', '力量体系'],
    channels: MALE,
    tags: ['系统', '重生', '穿越', '无敌', '群像', '无CP', '末日', '克苏鲁', '长生'],
    factionTypes: ['组织', '势力', '其他'],
    labels: { power: '科技等级', faction: '阵营', timeline: '纪年大事表' },
  },
  游戏: {
    channels: MALE,
    tags: ['系统', '穿越', '群像', '直播', '无敌', '开局流', '签到'],
    factionTypes: ['组织', '势力', '教派', '其他'],
    labels: { power: '等级体系', timeline: '版本年表' },
  },
  言情: {
    hideTabs: ['力量体系', '金手指'],
    hideDims: ['历史'],
    channels: FEMALE,
    tags: ['重生', '穿越', '群像', '无CP', '双强', '反派', '幕后黑手'],
    factionTypes: ['家族', '官府', '组织', '其他'],
    labels: { faction: '门第与人情', timeline: '时间线' },
  },
  衍生: {
    showPages: ['/universe'],
    channels: ALL_CHANNELS,
    tags: ['系统', '重生', '穿越', '无敌', '群像', '无CP', '幕后黑手', '反派'],
    labels: { timeline: '原作年表' },
  },
}

/**
 * 子类覆盖：只收「和本大类默认口径确实不同」的那些。
 * 键是子类名（SUB_GENRES 里的原值）；「无限流」在两个大类下含义一致，共用一条。
 */
const SUB_RULES: Record<string, Rule> = {
  都市异能: { showPages: ['/timeline'], keepTabs: true, hideRelations: ['师徒'] },
  灵气复苏: { showPages: ['/timeline'], keepTabs: true, hideRelations: ['师徒'] },
  无限流: { showPages: ['/timeline'], hideTabs: ['力量体系'], hideRelations: ['师徒'] },
  赘婿逆袭: { hideTabs: ['力量体系'], hideRelations: ['师徒'] },
  商战职场: { hideTabs: ['力量体系', '金手指'] },
  都市日常: { hideTabs: ['力量体系', '金手指', '势力'] },
  规则怪谈: { keepTabs: true, hideDims: [] },
  诡秘悬疑: { keepTabs: true },
  刑侦推理: { hideTabs: ['力量体系', '金手指'] },
  民俗恐怖: { hideTabs: ['力量体系', '金手指'] },
  星际文明: { showPages: ['/universe'], labels: { power: '科技等级', timeline: '纪年大事表' } },
  赛博朋克: { labels: { power: '义体等级' } },
  时空穿梭: { hideTabs: ['金手指', '力量体系'] },
  硬核科技: { hideTabs: ['金手指', '力量体系'] },
  末世危机: { hideTabs: ['力量体系'] },
  东方玄幻: { showPages: ['/universe'] },
  异世大陆: { showPages: ['/universe'] },
  王朝争霸: { showPages: ['/universe'] },
  高武世界: { labels: { power: '武道境界' } },
  克苏鲁玄幻: { labels: { power: '理智等级' } },
  修真文明: { labels: { power: '修真境界' } },
  古典仙侠: { labels: { power: '修真境界' } },
  幻想修仙: { showPages: ['/universe'], labels: { power: '修真境界' } },
  洪荒封神: { showPages: ['/universe'], labels: { power: '神位阶序' } },
  古代言情: { labels: { faction: '门第与人情' } },
  宫斗宅斗: { hideDims: [], labels: { faction: '门第与派系' } },
  种田文: { hideDims: [] },
  年代文: { hideDims: [], labels: { faction: '单位与人情' } },
  现代言情: { hidePages: ['/timeline'], hideTabs: ['势力'], hideRelations: ['师徒'] },
  同人衍生: { showPages: ['/universe'] },
  诸天万界: { showPages: ['/universe'] },
  影视改编: { showPages: ['/universe'] },
}

/** 没选题时的口径：全给。见文件头第 1 条 */
export function openProfile(): GenreProfile {
  return {
    group: '',
    subs: [],
    ready: false,
    hiddenPages: [],
    shownPages: [],
    hiddenTabs: [],
    hiddenWorldDims: [],
    hiddenRelations: [],
    channels: [...ALL_CHANNELS],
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
 * 传入的只要求有 genreGroup / subGenres：调用方给 Project 或表单草稿都行。
 */
export function profileOf(project?: { genreGroup?: string; subGenres?: string[] } | null): GenreProfile {
  const group = String(project?.genreGroup ?? '').trim()
  const subs = (project?.subGenres ?? []).map((s) => String(s ?? '').trim()).filter(Boolean)
  if (!group) return openProfile()

  const base = openProfile()
  const groupRule = GROUP_RULES[group]
  // 没登记过的大类按「全显示」处理：新题材不该一进来就少半屏
  let p: GenreProfile = { ...base, group, subs, ready: true }

  const apply = (rule?: Rule) => {
    if (!rule) return
    p = {
      ...p,
      hiddenPages: union(p.hiddenPages, rule.hidePages),
      shownPages: union(p.shownPages, rule.showPages),
      hiddenTabs: rule.keepTabs
        ? p.hiddenTabs.filter((t) => t !== '金手指' && t !== '力量体系')
        : union(p.hiddenTabs, rule.hideTabs),
      hiddenWorldDims: union(p.hiddenWorldDims, rule.hideDims),
      hiddenRelations: union(p.hiddenRelations, rule.hideRelations),
      channels: rule.channels ?? p.channels,
      tags: rule.tags ?? p.tags,
      factionTypes: rule.factionTypes ?? p.factionTypes,
      labels: { ...p.labels, ...rule.labels },
    }
  }

  apply(groupRule)
  // 子类顺序按作者勾选顺序：先勾的先说话，后勾的再补
  for (const s of subs) apply(SUB_RULES[s])
  // 归一：显式打开的页从「关闭」名单里摘掉，免得两个名单打架
  p.hiddenPages = p.hiddenPages.filter((x) => !p.shownPages.includes(x))
  return p
}

/** 这一页该不该出现在入口里（侧栏 / 跳转面板 / 首页卡） */
export function pageVisible(p: GenreProfile, to: string): boolean {
  if (!p.ready) return true
  // 子类可以把大类关掉的页重新打开（都市异能要回事件年表），所以「开」优先于「关」
  if (p.shownPages.includes(to)) return true
  if (p.hiddenPages.includes(to)) return false
  if (OFF_BY_DEFAULT.includes(to)) return p.shownPages.includes(to)
  return ALL_PAGES.includes(to)
}

/** 侧栏分组：按档案过滤后的 NAV_GROUPS 副本；组里一条都不剩就整组不出现 */
export function navGroupsFor(p: GenreProfile): { label: string; items: string[]; count?: boolean }[] {
  return NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((to) => pageVisible(p, to)) })).filter((g) => g.items.length > 0)
}

/** 设定页栏目：按档案过滤后的 SETTING_TABS（保持原顺序与量词） */
export function settingTabsFor(p: GenreProfile): typeof SETTING_TABS {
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

/** 频道候选：言情只剩女频，玄幻只剩男频；短篇永远在 */
export function channelsFor(p: GenreProfile): ChannelDef[] {
  const hit = CHANNELS.filter((c) => p.channels.includes(c.value))
  return hit.length ? hit : CHANNELS
}

/** 标签候选：只影响「建议」列表，作者仍可手打任意标签 */
export function tagsFor(p: GenreProfile): string[] {
  if (!p.ready) return [...ALL_TAGS]
  const hit = p.tags.filter((t) => ALL_TAGS.includes(t))
  return hit.length ? hit : [...ALL_TAGS]
}

/** 世界观维度候选：都市没有「历史」维度，悬疑没有「经济」维度 */
export function worldDimsFor(p: GenreProfile): string[] {
  return ALL_DIMS.filter((d) => !p.hiddenWorldDims.includes(d))
}

/** 关系预设：现代都市没有「师徒」这一档；作者自建的类型不受影响 */
export function relationsFor(p: GenreProfile): string[] {
  return ALL_RELATIONS.filter((r) => !p.hiddenRelations.includes(r))
}

/** 势力类型候选：都市没有「宗门 / 教派」，历史没有「组织」的现代含义 */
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
 * 分母必须跟着栏目走：言情藏了「金手指 / 力量体系」两栏，体检还写「6/8」，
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
  const who = [p.group, ...p.subs].filter(Boolean).join(' / ')
  return `「${hidden.join('、')}」与当前题材（${who}）无关，已不显示；库里已有的条目仍在，改题材或换子类就会回来。`
}

/** 给测试与文档用：把一本题材的完整口径摊平成一屏文字 */
export function describeProfile(p: GenreProfile): string {
  return [
    `题材：${p.ready ? [p.group, ...p.subs].filter(Boolean).join(' / ') : '未选题（全显示）'}`,
    `隐藏页：${p.hiddenPages.join('、') || '无'}`,
    `打开页：${p.shownPages.filter((x) => OFF_BY_DEFAULT.includes(x)).join('、') || '无'}`,
    `隐藏栏目：${p.hiddenTabs.join('、') || '无'}`,
    `频道：${p.channels.join('、')}`,
    `维度：${worldDimsFor(p).join('、')}`,
  ].join(' | ')
}
