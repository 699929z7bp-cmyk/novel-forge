/** 所有固定选项集中在这里，改规则不改组件 */

export const GENRE_GROUPS = [
  '玄幻',
  '都市',
  '仙侠',
  '悬疑',
  '历史',
  '科幻',
  '游戏',
  '言情',
  '衍生',
] as const

export const SUB_GENRES: Record<string, string[]> = {
  玄幻: ['东方玄幻', '异世大陆', '王朝争霸', '高武世界', '克苏鲁玄幻'],
  都市: ['都市异能', '都市日常', '灵气复苏', '赘婿逆袭', '商战职场', '无限流'],
  仙侠: ['修真文明', '古典仙侠', '幻想修仙', '洪荒封神'],
  悬疑: ['规则怪谈', '民俗恐怖', '刑侦推理', '无限流', '诡秘悬疑'],
  历史: ['架空历史', '秦汉唐宋', '明清风云', '种田基建'],
  科幻: ['星际文明', '末世危机', '时空穿梭', '赛博朋克', '硬核科技'],
  游戏: ['游戏异界', '电子竞技', '虚拟网游', '游戏制作'],
  言情: ['古代言情', '宫斗宅斗', '年代文', '现代言情', '种田文'],
  衍生: ['同人衍生', '诸天万界', '影视改编'],
}

export const TAG_POOL = [
  '系统',
  '重生',
  '穿越',
  '无敌',
  '群像',
  '无CP',
  '克苏鲁',
  '规则怪谈',
  '直播',
  '签到',
  '长生',
  '幕后黑手',
  '反派',
  '开局流',
  '苟道',
  '扮猪吃虎',
  '宗门',
  '灵气复苏',
  '末日',
  '双强',
]

export interface ChannelDef {
  value: string
  metrics: string
  constraint: string
  /** 频道常见的单章字数区间：只作建议，不参与体检，避免女频只剩一句「按频道习惯」 */
  chapterHint: string
  /** 后台指标的人话解释：第一次写网文的人分不清首订、追订、均订 */
  glossary: { term: string; note: string }[]
  /** 频道口径里的单章字数上限；没有硬口径的频道不填，体检就不出这一项 */
  chapterWordsMax?: number
  /** 某个频道对日更的特殊说明；填了才在「日更字数」下面出现 */
  dailyHint?: string
  /**
   * 目标总字数的常见区间（字）。只作参考，不做门禁：
   * 写超长或写超短都是作者的选择，软件只需要让人知道「同频道的人大致在哪个量级」。
   */
  targetRange?: [number, number]
  /** 目标字数的三个预设：跟频道走，短篇不该出现「200 万字」 */
  targetPresets?: number[]
  /**
   * 全职判断口径：只有首订成立的频道（男频付费）才做首订中位数线；
   * 免费/女频/短篇的生死指标不是首订，给 none 就不出全职红绿条，别拿 300 量所有频道。
   */
  fullTime?: {
    metric: 'firstOrder' | 'none'
    /** metric=firstOrder 时的中位数阈值 */
    threshold: number
    label: string
  }
}

export const CHANNELS: ChannelDef[] = [
  {
    value: '男频付费',
    metrics: '首订 / 追订 / 均订',
    constraint: '前 3 万字完成第一个大爽点，节奏可缓',
    chapterHint: '2500–3500 字/章',
    targetRange: [600000, 1500000],
    targetPresets: [600000, 1000000, 1500000],
    fullTime: { metric: 'firstOrder', threshold: 300, label: '首订中位数 ≥ 300' },
    glossary: [
      { term: '首订', note: '上架第一章 24 小时内的订阅人数，决定编辑给不给后续推荐' },
      { term: '追订', note: '最新一章的订阅人数；掉得慢才说明读者没跑' },
      { term: '均订', note: '所有已上架章节的平均订阅，看整本书的稳定收入' },
    ],
  },
  {
    value: '男频免费',
    metrics: '完读率 / 推荐流转化',
    constraint: '前 3 章爆点，单章 2000 字左右，日更 6000+',
    chapterHint: '1800–2200 字/章',
    targetRange: [800000, 2000000],
    targetPresets: [800000, 1200000, 2000000],
    fullTime: { metric: 'none', threshold: 0, label: '免费站看完成读率与推荐流转化，不做首订全职线' },
    glossary: [
      { term: '完读率', note: '读完最后一章的人数 ÷ 开始读第一章的人数' },
      { term: '推荐流转化', note: '信息流曝光后点进来、并继续读下一章的比例' },
    ],
    // 「2000 字左右」按上下 25% 取上限，超出就不是「左右」了
    chapterWordsMax: 2500,
  },
  {
    value: '女频付费',
    metrics: '收藏 / 营养液 / 订阅',
    constraint: '人物关系与情绪张力优先，文笔权重高',
    chapterHint: '2000–3000 字/章',
    targetRange: [200000, 400000],
    targetPresets: [200000, 300000, 400000],
    fullTime: { metric: 'none', threshold: 0, label: '女频付费看收藏/营养液/长期追订，不做首订全职线' },
    glossary: [
      { term: '收藏', note: '把书加进书架的人数，是女频最直观的追读意愿' },
      { term: '营养液', note: '读者给连载中的书投的月票类道具，榜单与曝光都看它' },
      { term: '订阅', note: '按章付费的购买人数；女频付费更看长期追订' },
    ],
  },
  {
    value: '女频免费',
    metrics: '完读率 / 追读',
    constraint: '开篇 500 字进冲突',
    chapterHint: '1500–2500 字/章',
    targetRange: [300000, 600000],
    targetPresets: [300000, 450000, 600000],
    fullTime: { metric: 'none', threshold: 0, label: '女频免费看完读率/追读，不做首订全职线' },
    glossary: [
      { term: '完读率', note: '读完最后一章的人数 ÷ 开始读第一章的人数' },
      { term: '追读', note: '看完最新章节的人数；免费站用它判断要不要继续给量' },
    ],
  },
  {
    value: '短篇',
    metrics: '前三行留存 / 付费转化',
    constraint: '1–3 万字完结，首句即钩子；按日更排期推进',
    dailyHint: '短篇也按日更排期管理：哪怕一周写完，也填计划每天写多少（例如 3000）。',
    chapterHint: '1500–2500 字/章',
    targetRange: [10000, 30000],
    targetPresets: [10000, 20000, 30000],
    fullTime: { metric: 'none', threshold: 0, label: '短篇看前三行留存/付费转化，不做全职线' },
    glossary: [
      { term: '前三行留存', note: '读到第三行还没划走的人；短篇的生死线' },
      { term: '付费转化', note: '读到最后并愿意付费解锁的比例' },
    ],
  },
]

export const HOOK_TYPES = ['悬念', '反转', '新信息', '危机', '承诺'] as const

export const PLEASURE_TYPES = ['打脸', '升级', '获得', '揭秘', '情感', '经营', '复仇', '反转'] as const

export const CHARACTER_ROLES = [
  '主角',
  '主要对手',
  '终极对手',
  '助力者',
  '情感线',
  '对照组',
] as const

/**
 * 卷一必须有的世界观维度。
 * 「势力」不再是一维：势力有自己的库（阵营、盟友、敌对、成员），
 * 在世界观里再写一遍，等于同一件事两个地方维护，写久了必然对不上。
 */
export const WORLD_DIMENSIONS = ['地理', '历史', '规则', '经济', '日常质感'] as const

/**
 * 名词表的类型：只收「不是人、不是组织」的词。
 * 人物去人物谱系，组织去势力栏 —— 名词表的价值是「专有名词不写错」，
 * 不是把全书的实体都塞进一张表。
 *
 * 「组织」曾经在列表里，和这句话正好相反：作者能在这里建一个宗门，
 * 势力栏里再建一个，两处各有一份盟友 / 敌对，写着写着就分家了。
 * 所以「组织」下放到 LEGACY：老条目照常显示、能读能改，但不能再新建。
 */
export const TERM_TYPES = ['地名', '物品', '概念', '称谓', '事件'] as const

/** 旧版本允许的类型：只用来展示历史数据，不再出现在新建选项里 */
export const LEGACY_TERM_TYPES = ['人物', '势力', '功法', '其他', '组织'] as const

/**
 * 组织 / 阵营的子类型（宗门、家族、官府……）。
 *
 * 名词表的「组织」与势力栏共用这一套：同一个组织只在势力栏建一条，
 * 名词表里只登记叫法与定义。两边各写一套枚举，写着写着就变成两个词。
 */
export const ORG_TYPES = ['宗门', '家族', '势力', '官府', '帮派', '教派', '组织', '其他'] as const

/** 势力栏的类型 = 组织子类型（同一个枚举，避免两处各长一套） */
export const FACTION_TYPES = ORG_TYPES

/* ---------------- M4 验证 ---------------- */

export const BOOK_STATUS = ['连载', '完结', '断更'] as const

export const OPENING_SCENES = [
  '被退婚',
  '穿越醒来',
  '系统激活',
  '家族被灭',
  '重生回到过去',
  '离婚',
  '失业',
  '车祸',
  '葬礼',
  '退学',
  '被开除',
  '被夺机缘',
  '欠债上门',
  '队友背刺',
  '灵异事件',
  '搬家入住',
] as const

export const PITFALL_POOL = [
  '主角窝囊超过3章',
  '女主不出现',
  '感情线抢主线',
  '主角圣母',
  '虐主',
  '反派降智',
  'NTR',
  '金手指无代价',
  '后期战力崩坏',
  '频繁换地图',
  '大段说明文',
  '配角喧宾夺主',
] as const

export const VERDICTS = [
  { value: 'doing' as const, label: '做', desc: '方向成立，可以开书' },
  { value: 'pivot' as const, label: '换角度', desc: '题材能做，但当前切入点要改' },
  { value: 'not' as const, label: '不做', desc: '这个题材对我没有优势，换一个' },
]

/* ---------------- M6 创作方向 ---------------- */

export interface ChoiceDef {
  value: string
  desc: string
}

export const POVS: ChoiceDef[] = [
  { value: '第一人称', desc: '代入强，信息窄，写不了主角不知道的事' },
  { value: '第三人称限知', desc: '贴着主角写，最稳的主流选择' },
  { value: '第三人称全知', desc: '能写多方视角，容易松散' },
  { value: '双视角交替', desc: '两条线互相咬合，对结构要求高' },
]

export const STRUCTURES: ChoiceDef[] = [
  { value: '单线推进', desc: '一条主线走到底，最不容易崩' },
  { value: '双线并行', desc: '主线 + 暗线，每 3–5 章交汇一次' },
  { value: '单元剧', desc: '一章一个事件，靠人物成长串起来' },
  { value: '群像多线', desc: '三条以上视角，读者要记很多人' },
]

export const TONES: ChoiceDef[] = [
  { value: '爽感优先', desc: '爽点密度第一，逻辑可以让人一步' },
  { value: '热血', desc: '情绪高、对抗强，靠气势推' },
  { value: '悬疑压迫', desc: '信息差推动，读者一直不安' },
  { value: '轻松沙雕', desc: '靠反差和吐槽，节奏要快' },
  { value: '克制写实', desc: '细节真实，爽点少但耐读' },
]

export const STYLES: ChoiceDef[] = [
  { value: '白描快节奏', desc: '短句、动作、少形容词' },
  { value: '细节铺陈', desc: '环境与质感，慢热' },
  { value: '对白驱动', desc: '靠对话推进，人物区分度要求高' },
  { value: '文青叙述', desc: '语言有辨识度，付费站更吃这套' },
]