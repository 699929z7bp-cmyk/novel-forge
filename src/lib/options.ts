/** 所有固定选项集中在这里，改规则不改组件 */

/** 题材池（大类）：只负责分组，不限制频道 —— 玄幻可以写女频，言情也可以写男频 */
export const GENRE_GROUPS = [
  '幻想类',
  '现实与时代类',
  '历史、古风类',
  '悬疑、推理、冒险类',
  '竞技、成长、游戏类',
  '轻松治愈、特殊风格类',
  '战争、军事、势力类',
] as const

/**
 * 具体题材（子类）：34 个，全部对所有频道开放。
 * 这一层才是决定界面的那一层（见 genreProfile.ts）：同是「幻想类」，
 * 玄幻要境界与宗门，科幻要科技等级与阵营，灵异要庙堂与乡绅。
 */
export const SUB_GENRES: Record<string, string[]> = {
  幻想类: ['玄幻', '奇幻', '魔幻', '科幻', '末世/灾变', '无限流', '灵异/志怪'],
  现实与时代类: ['现代都市', '校园', '娱乐圈', '职场', '年代文', '乡土/乡村', '现实向社会题材'],
  '历史、古风类': ['古言/古代世俗', '历史（正史向）', '历史架空', '武侠', '权谋'],
  '悬疑、推理、冒险类': ['本格推理', '社会派推理', '悬疑', '探案/刑侦', '冒险探秘'],
  '竞技、成长、游戏类': ['竞技', '游戏', '经营/基建'],
  '轻松治愈、特殊风格类': ['种田', '美食', '治愈日常', '快穿', '穿书/穿游'],
  '战争、军事、势力类': ['军事', '战争/争霸'],
}
/**
 * 标签候选池：只作建议，作者仍可手打任意标签。
 * 池子按「任何题材都可能用到」收录，具体推荐哪几个由 genreProfile 按题材与频道给。
 */
export const TAG_POOL = [
  '系统', '重生', '穿越', '无敌', '群像', '无CP', '克苏鲁', '规则怪谈', '直播', '签到',
  '长生', '幕后黑手', '反派', '开局流', '苟道', '扮猪吃虎', '宗门', '灵气复苏', '末日', '双强',
  '双男主', '双女主', 'HE', 'BE', '破镜重圆', '先婚后爱', '暗恋成真', '救赎', '爽文', '慢热',
  '日常', '轻松', '治愈', '成长', '权谋', '宫斗', '宅斗', '种田', '美食', '电竞',
  '副本', '穿书', '快穿', '无限流', '灵异', '刑侦', '本格', '社会派', '末世', '机甲',
  '星际', '武侠', '江湖', '军事', '战争', '基建', '经营', '校园', '职场', '娱乐圈',
  '年代', '乡土', '现实', '同人', '原著向', 'AU', '单元剧', '短篇', '长篇',
] as const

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
   * 全职判断口径：只有首订成立的频道（男频）才做首订中位数线；
   * 女频 / 纯爱 / 无 CP / 轻小说 / 严肃文学的生死指标不是首订，给 none 就不出全职红绿条，别拿 300 量所有频道。
   */
  fullTime?: {
    metric: 'firstOrder' | 'none'
    /** metric=firstOrder 时的中位数阈值 */
    threshold: number
    label: string
  }
}

/**
 * 频道（11 个）：决定读者池、指标与节奏口径，**不决定能写什么题材**。
 *
 * 频道与题材是两条独立的轴：玄幻可以写女频，言情也可以写男频，
 * 所以这里不写「某题材只能投某频道」的任何映射（见 genreProfile.ts 的说明）。
 * 频道只影响三件事：选题页的指标卡、目标字数参考、单章字数上限。
 */
export const CHANNELS: ChannelDef[] = [
  {
    value: '男频',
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
    value: '女频',
    metrics: '收藏 / 营养液 / 订阅',
    constraint: '人物关系与情绪张力优先，文笔权重高',
    chapterHint: '2000–3000 字/章',
    targetRange: [200000, 400000],
    targetPresets: [200000, 300000, 400000],
    fullTime: { metric: 'none', threshold: 0, label: '女频看收藏/营养液/长期追订，不做首订全职线' },
    glossary: [
      { term: '收藏', note: '把书加进书架的人数，是女频最直观的追读意愿' },
      { term: '营养液', note: '读者给连载中的书投的月票类道具，榜单与曝光都看它' },
      { term: '订阅', note: '按章付费的购买人数；女频更看长期追订' },
    ],
  },
  {
    value: '纯爱（耽美）',
    metrics: '收藏 / 营养液 / 追订',
    constraint: '双主角关系张力早立，情感推进要慢于事件推进',
    chapterHint: '2000–3000 字/章',
    targetRange: [200000, 600000],
    targetPresets: [200000, 400000, 600000],
    fullTime: { metric: 'none', threshold: 0, label: '纯爱看收藏/营养液/追订，不做首订全职线' },
    glossary: [
      { term: '收藏', note: '加书架人数；纯爱读者对关系线成立与否最敏感' },
      { term: '营养液', note: '打榜与推荐位都看它，连载越长越吃积累' },
      { term: '追订', note: '最新章购买人数；关系线一断，掉得比其他频道都快' },
    ],
  },
  {
    value: '百合（GL）',
    metrics: '收藏 / 追读 / 订阅',
    constraint: '关系确认要慢，外部压力要具体到能伤到人',
    chapterHint: '2000–3000 字/章',
    targetRange: [150000, 400000],
    targetPresets: [150000, 250000, 400000],
    fullTime: { metric: 'none', threshold: 0, label: '百合看收藏/追读，不做首订全职线' },
    glossary: [
      { term: '收藏', note: '加书架人数；小频道里收藏比订阅更早分化' },
      { term: '追读', note: '看完最新章节的人数，用来判断要不要继续投资源' },
      { term: '订阅', note: '按章购买人数；百合读者更看关系是否可信' },
    ],
  },
  {
    value: '无 CP',
    metrics: '完读率 / 追读 / 收藏',
    constraint: '不靠感情线留人，靠目标、成长与群像',
    chapterHint: '2000–3500 字/章',
    targetRange: [300000, 1200000],
    targetPresets: [300000, 600000, 1200000],
    fullTime: { metric: 'none', threshold: 0, label: '无 CP 看完读率/追读，不做首订全职线' },
    glossary: [
      { term: '完读率', note: '读完最后一章的人数 ÷ 开始读第一章的人数' },
      { term: '追读', note: '看完最新章的人数；没有感情线时最依赖事件钩子' },
      { term: '收藏', note: '加书架人数；无 CP 的收藏更接近「信这个人能成事」' },
    ],
  },
  {
    value: '多元（性向多元）',
    metrics: '收藏 / 追读 / 口碑',
    constraint: '关系形态可以多，但每一条都要有自己的因果',
    chapterHint: '2000–3000 字/章',
    targetRange: [200000, 600000],
    targetPresets: [200000, 400000, 600000],
    fullTime: { metric: 'none', threshold: 0, label: '多元看收藏/追读/口碑，不做首订全职线' },
    glossary: [
      { term: '收藏', note: '加书架人数；多元读者对标签准确度极敏感' },
      { term: '追读', note: '看完最新章的人数' },
      { term: '口碑', note: '书评区的推荐密度；小频道主要靠它扩散' },
    ],
  },
  {
    value: '同人衍生小说',
    metrics: '收藏 / 完读率 / 圈层传播',
    constraint: '原作设定先立稳，再动人物；不能改的既定事实要交代清楚',
    chapterHint: '2000–3000 字/章',
    targetRange: [100000, 500000],
    targetPresets: [100000, 250000, 500000],
    fullTime: { metric: 'none', threshold: 0, label: '同人看收藏/完读/圈层传播，不做首订全职线' },
    glossary: [
      { term: '收藏', note: '加书架人数；同人读者先看「像不像原作」' },
      { term: '完读率', note: '读完人数 ÷ 开始人数；同人常被前情劝退' },
      { term: '圈层传播', note: '在同好圈里被转述、被推荐的速度，比平台曝光更决定生死' },
    ],
  },
  {
    value: '轻小说',
    metrics: '追读 / 收藏 / 章节留存',
    constraint: '短章、轻快、每章一个小钩子；设定边写边给',
    chapterHint: '1500–2500 字/章',
    targetRange: [100000, 400000],
    targetPresets: [100000, 200000, 400000],
    chapterWordsMax: 3000,
    fullTime: { metric: 'none', threshold: 0, label: '轻小说看追读/章节留存，不做首订全职线' },
    glossary: [
      { term: '追读', note: '看完最新章的人数；轻小说靠它判断节奏是否变慢' },
      { term: '收藏', note: '加书架人数' },
      { term: '章节留存', note: '点开这一章并读完的比例；短章里掉得最快' },
    ],
  },
  {
    value: '少儿 / 青少年文学（少年向）',
    metrics: '完读率 / 校园与家长口碑',
    constraint: '主角年龄贴近读者，冲突不血腥，结局要落在成长上',
    chapterHint: '1000–2000 字/章',
    targetRange: [30000, 150000],
    targetPresets: [30000, 60000, 150000],
    chapterWordsMax: 2500,
    fullTime: { metric: 'none', threshold: 0, label: '少年向看完读率与口碑，不做首订全职线' },
    glossary: [
      { term: '完读率', note: '读完人数 ÷ 开始人数；篇幅短，掉一章就是掉一半' },
      { term: '校园口碑', note: '老师、家长、同学之间互相推荐的比例' },
      { term: '适龄', note: '内容与读者年龄是否匹配，比爽点更影响采购与推荐' },
    ],
  },
  {
    value: '严肃文学',
    metrics: '完读率 / 评论与评审',
    constraint: '语言与结构优先，不追爽点密度；允许慢热',
    chapterHint: '3000–6000 字/章',
    targetRange: [80000, 300000],
    targetPresets: [80000, 150000, 300000],
    fullTime: { metric: 'none', threshold: 0, label: '严肃文学看完读与评审，不做首订全职线' },
    glossary: [
      { term: '完读率', note: '读完人数 ÷ 开始人数；慢热作品更看这一项' },
      { term: '评论密度', note: '每千字收到的有效评论数量' },
      { term: '评审', note: '刊物、奖项、编辑给出的外部评价，不走平台订阅那套' },
    ],
  },
  {
    value: '古典传统小说',
    metrics: '完读率 / 章回留存',
    constraint: '章回体、白描、世情笔法；回目要给信息，不要只对仗',
    chapterHint: '2000–4000 字/章',
    targetRange: [100000, 500000],
    targetPresets: [100000, 200000, 500000],
    fullTime: { metric: 'none', threshold: 0, label: '古典看章回留存，不做首订全职线' },
    glossary: [
      { term: '章回留存', note: '读完这一回并接着读下一回的比例' },
      { term: '回目', note: '每一回的标题；古典读者靠它判断这一回写什么' },
      { term: '完读率', note: '读完人数 ÷ 开始人数' },
    ],
  },
]

/**
 * 目标平台：投哪里决定榜单、指标口径与节奏惯例。
 * 只列常见几家，选「其他」不拦着；写死的是名字，不是规则——平台口径随时会变。
 */
export const PLATFORMS = [
  '番茄',
  '起点',
  '七猫',
  '晋江',
  '知乎盐选',
  '豆瓣阅读',
  '掌阅',
  '塔读',
  '飞卢',
  'SF轻小说',
  '其他',
] as const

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

export const VERDICTS = [
  { value: 'doing' as const, label: '做', desc: '方向成立，可以开书' },
  { value: 'pivot' as const, label: '换角度', desc: '题材能做，但当前切入点要改' },
  { value: 'not' as const, label: '不做', desc: '这个题材对我没有优势，换一个' },
]

/**
 * 决定的「人话」，全站只此一份。
 *
 * 为什么需要它：库里存的 verdict 可能来自更早的版本或导入（`go` / `drop` 之类），
 * 这些值不在今天的 `VERDICTS` 三档里。以前项目库用「不是 doing、不是 pivot 就当不做」的三段式，
 * 于是 `go`（当时的意思是「决定做」）被显示成 **「历史决定：不做」** —— 正好说反。
 * 现在统一走这里：认不出的值写「旧记录」，不猜、不冒充任何一档。
 */
export type VerdictValue = (typeof VERDICTS)[number]['value']

export function isVerdict(v: string | undefined | null): v is VerdictValue {
  return v === 'doing' || v === 'pivot' || v === 'not'
}

/** 项目库行上的写法；空值返回空串，调用方自己 filter */
export function verdictLabel(v: string | undefined | null): string {
  if (v === 'doing') return '决定做'
  if (v === 'pivot') return '换角度'
  if (v === 'not') return '不做'
  return v ? '旧记录' : ''
}

/** 方向页徽标的写法（过去时）；同样是认不出就「旧记录」 */
export function verdictPastLabel(v: string | undefined | null): string {
  if (v === 'doing') return '曾决定做'
  if (v === 'pivot') return '曾换角度'
  if (v === 'not') return '曾判定不做'
  return v ? '旧记录' : ''
}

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