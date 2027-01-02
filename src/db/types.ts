export type ID = number

/** 章节状态机（P2-5）：规划/待写/写作中/已定稿/已发布，另留旧别名 draft/todo。
 *  判定口径见 lib/chapterStatusValue.ts 的 isDone() —— 别在这里写死比较。 */
export type ChapterStatus = 'planning' | 'draft' | 'todo' | 'writing' | 'done' | 'published'

/**
 * 设定条目的生命周期（v26 可选字段，见 lib/settingLifecycle）：
 * 在用 / 备查 / 废弃。备查与废弃不进「未引用 / 未标卷 / 缺定义」的自检。
 */
export type SettingLifecycle = '在用' | '备查' | '废弃'

export interface BaseRow {
  id?: ID
  /** 全局唯一身份，跨设备同步/协作用；本地自增 id 不出本机 */
  gid?: string
  projectId: ID
  createdAt: number
  updatedAt: number
}

/** 项目 = 一本书，同时承载「一、选题」的三层题材与频道 */
export interface Project {
  id?: ID
  /** 全局唯一身份，跨设备同步/协作用；本地自增 id 不出本机 */
  gid?: string
  title: string
  /** 大类，只能 1 个 */
  genreGroup: string
  /** 子类，1-2 个 */
  subGenres: string[]
  /** 标签，3-5 个 */
  tags: string[]
  /** 一句话题材描述 */
  topicLine?: string
  /** 核心卖点（谁 + 困境 + 手段 + 回报） */
  pitch: string
  /**
   * 卖点三条验收线的勾选：存稳定 key，不存文案。
   * 以前放 localStorage，换设备就丢；跟着项目行走，同步时一起过去。
   */
  pitchChecks?: string[]
  /**
   * 修订页「开始修订前」六条清单的勾选：存稳定 key，不存文案。
   * 以前放 localStorage，清缓存 / 换电脑就丢；跟着项目行走，导出与同步一起带走。
   */
  revisionChecks?: string[]
  /** 修订页文风体检里「采纳这条」的提示 key：同上，跟着项目行走 */
  styleAdopted?: string[]
  /** 细纲常用视图：本书已存的筛选组合；跟着项目行走，随备份 / 同步跨设备带走 */
  planViews?: Array<{ id: string; name: string; filter: object; savedAt: number }>
  /**
   * 本书自建的关系类型（C-P2-1）：只存作者自己加的，预设 8 种永远在。
   * 跟着项目行走 —— 关系是这本书的设定，换设备就得还在。
   */
  relationTypes?: string[]
  /** 频道，决定指标与节奏 */
  channel: string
  /**
   * 目标平台：投哪里。选题页与方向页补充区同一个值（方向页只是同源的快捷入口）。
   * 不参与准入判定——老项目不该因为新增字段被打回①。
   */
  platform?: string
  /** 挂到哪个「宇宙 / 系列」下；null = 独立单本 */
  universeId?: ID | null
  /** 篇幅与更新（3.2 / 3.3） */
  targetWords: number
  chapterWords: number
  dailyWords: number
  stockWords: number
  startDate: string
  /** 本项目开篇桥段（用于同质化比对） */
  opening?: string
  /** 历史决定：做 / 不做 / 换角度；只作记录，不参与分组与一致性检查 */
  verdict?: '' | 'doing' | 'not' | 'pivot'
  verdictNote?: string
  /** 3 个差异化备选方案 */
  alternatives?: string[]
  /** 每周休息几天（0–6），产能测算用 */
  restDays?: number
  /** 本书覆盖的报警阈值；缺省走全局默认（见 lib/rules DEFAULT_ALARMS） */
  alarms?: Partial<{
    noPleasure: number
    noHook: number
    charGap: number
    wordDeviation: number
  }>
  /** 软删标记：非空即进回收站，列表统一过滤；只有彻底删除才级联清空 */
  deletedAt?: number | null
  /** 人工标记完结：归入「完结」组，不再因久未动笔被打成搁置 */
  finished?: boolean
  /** 置顶：在所属分组内排到最前，常用书随手钉住 */
  pinned?: boolean
  /** 封面图：压缩后的 dataURL；缺省回退首字色块 */
  cover?: string
  createdAt: number
  updatedAt: number
}

export interface WorldDimRow extends BaseRow {
  dimension: string
  content: string
  /** 第几卷揭露，null = 未释放 */
  revealVolume: number | null
  order: number
  /** 设定状态：在用 / 备查 / 废弃（备查与废弃不进自检）。v26 可选字段 */
  lifecycle?: SettingLifecycle
}

export interface GoldenFingerRow extends BaseRow {
  name: string
  ability: string
  boundary: string
  cost: string
  growthPath: string
  failCondition: string
  counter: string
  revealVolume: number | null
  /** 第一次在正文里用它，第几章；null = 还没用（v21 新增，用于「出现太晚」） */
  awakeningChapter?: number | null
  /** 设定状态：在用 / 备查 / 废弃（备查与废弃不进自检）。v26 可选字段 */
  lifecycle?: SettingLifecycle
}

/** 势力 / 组织：宗门、家族、官府、帮派、教派等，与名词表里的「组织」条目互补 */
export interface FactionRow extends BaseRow {
  name: string
  type: string
  /** 理念 / 目标 */
  ideology: string
  /** 立场 / 势力范围 */
  stance: string
  /** 盟友：必须是势力表里的名字（v21 起是外键，不再是自由标签） */
  allies: string[]
  /** 敌对：同上 */
  enemies: string[]
  /**
   * allies / enemies 的 id 版本（0.1.41 起）。
   *
   * 名字仍然留着：导出、AI 提示词、关系图上的字都要它，而且老数据、外部导入的
   * 数据只有名字。ids 是「关系到底指向哪一条」的锚 —— 只靠名字的话，
   * 改名就得靠级联字符串替换，漏一处就静默断链。
   */
  alliesId?: ID[]
  enemiesId?: ID[]

  note: string
  /** 第几卷揭露，null = 未释放 */
  revealVolume: number | null
  order: number
  /** 设定状态：在用 / 备查 / 废弃（备查与废弃不进自检）。v26 可选字段 */
  lifecycle?: SettingLifecycle
}

export interface CharacterRow extends BaseRow {
  name: string
  aliases: string[]
  /** 功能位 */
  role: string
  /** 戏份档位（0.1.83）：主角 / 配角 / 小配角 —— 决定这一档的档案要填几项 */
  tier?: string
  want: string
  obstacle: string
  relationCurve: string
  firstChapter: number | null
  /** 外貌形象（可选，老数据缺省按空串） */
  appearance?: string
  /** 性格（可选） */
  personality?: string
  /** 背景小传（可选） */
  background?: string
  /** 口头禅 / 语言习惯（可选） */
  catchphrase?: string
  /** 信物 / 随身物（可选） */
  keepsake?: string
  /** 所属阵营 / 势力（可选，存名字，给显示和导出用） */
  faction?: string
  /** 上面那个名字对应的势力 id（0.1.41 起）；名字改了由级联同步 */
  factionId?: ID
  /** 人物弧光：起点 → 终点的变化（可选） */
  arc?: string
  /**
   * 手排顺序（0.1.63 起）：档案区点 ↑ ↓ 时写入，1 起连续。
   * 没写过的按 createdAt 排在后面 —— 老数据不用迁移。
   */
  order?: number
}

export interface PowerTier {
  /** 行身份：上下移时用它当 React key，不能用下标（下标一变，输入框里的光标会跳到别人身上） */
  uid?: string
  name: string
  mark: string
  condition: string
  /** 第几卷解锁这一级；null = 还没排（v21 新增，老数据缺省按 null） */
  revealVolume?: number | null
}

export interface PowerSystem {
  projectId: ID
  tiers: PowerTier[]
  advance: string
  jumpRule: string
  ceiling: string
  /** 与金手指的关系：被设定自检与 AI 上下文读取，不是死字段 */
  relation: string
  updatedAt: number
}

/**
 * 名词：只留「叫法 + 定义 + 别称」。
 *
 * v21 删掉了三个字段（原 `related` / `status` / `firstChapter`）：
 * 关联靠引用索引反查，状态与首次出现章都由正文算 ——
 * 手填一份、正文再有一份，两边对不上时没有谁说了算。
 */
export interface TermRow extends BaseRow {
  name: string
  type: string
  definition: string
  /** 别称 / 别名 */
  aliases?: string[]
  /** 第几卷释放，null = 未释放（v21 补：体检一直按这个口径算「未标释放卷」，名词却没有这个字段） */
  revealVolume?: number | null
  /** 备注（v21 迁移时把旧的「关联」「状态」拼到这里） */
  note?: string
  /** 设定状态：在用 / 备查 / 废弃（备查与废弃不进自检）。v26 可选字段 */
  lifecycle?: SettingLifecycle
}

/**
 * 设定 → 正文的引用索引（v20，本机派生表，不进备份 / 同步）。
 *
 * 一条 = 「某个设定在某一章里出现了几次」。索引器整本扫一次，
 * 章节或设定一变就把整本标脏、下次打开设定页重建；不做逐条增量，
 * 因为一次重建 100 万字也只有几百毫秒，逐条增量反而容易算错。
 */
export interface SettingRefRow extends BaseRow {
  /** 来源表：terms / factions / goldenFingers / characters / numericFacts */
  sourceTable: string
  /** 来源行 id（本地自增，不出本机） */
  sourceId: ID
  /** 建索引那一刻的名字，源行被删了也能显示成人话 */
  sourceName: string
  chapterId: ID
  chapterIndex: number
  /** 这一章里出现了几次（正名 + 别名合计） */
  count: number
}

/** 设定改动历史（v20）：每条设定保留最近 20 版，可回滚、可看谁改的 */
export interface SettingHistoryRow extends BaseRow {
  /** 来源表名 */
  table: string
  rowId: ID
  /** 改前整行快照（删除时为空对象） */
  before: string
  /** 改后整行快照（删除时为空对象） */
  after: string
  /** 谁改的：本机角色 / 登录名，拿不到就写「本机」 */
  actor: string
  /** 一句话说明：新建 / 改「名称」 / 删除 / 回滚 */
  action: string
  /** 这次改动的时刻（与 createdAt 同值，单独存一份方便按时间排序 / 清理） */
  at: number
}

export interface VolumeRow extends BaseRow {
  /** 对外卷号（1..n）；排序归一后连续无空洞 */
  index: number
  /** 展示序：与卷号解耦，调序只动它；旧数据缺省时回退 index */
  order?: number
  title: string
  goal: string
  conflict: string
  climax: string
  hook: string
  /**
   * 这一卷覆盖的章号区间（含两端）。
   * 不逐章挂 volumeId，是因为作者按卷规划，一次填两个数就够；
   * 没填的卷不认领任何章，那些章导出时进「未分卷」。
   */
  fromChapter?: number | null
  toChapter?: number | null
  /** 本卷出场人物（人物谱 id 列表）；导入时随人物 id 一并重映射 */
  characterIds?: ID[]
  /** 副线 / 支线走向 */
  sideLines?: string
  /** 卷状态：规划中 / 连载中 / 已完卷（存中文展示值） */
  status?: string
  /** 卷标签 */
  tags?: string[]
  /** 备注（次要信息，不进导出正文） */
  note?: string
  /** 故事内时间跨度（天），与章节 storyDay 对齐 */
  storyDayFrom?: number | null
  storyDayTo?: number | null
}

export interface ChapterRow extends BaseRow {
  index: number
  title: string
  goal: string
  conflict: string
  /** 章末钩子类型，'' = 无钩子 */
  hookType: string
  /** 爽点类型，'' = 无爽点 */
  pleasureType: string
  characterIds: ID[]
  wordTarget: number
  content: string
  /** 章节状态：五态 + 旧别名 draft/todo，见 lib/chapterStatusValue.ts */
  status: ChapterStatus
  /** 最后一次真正写正文的时间。改细纲、改状态都不动它，总览的「上次动笔」只认这个 */
  writtenAt?: number
  /** 故事内第几天，用于时间线校验；null / 未填 = 未标时间 */
  storyDay?: number | null
  /** 章节标签（多值，自由文本）；v26 回填空数组 */
  tags?: string[]
  /** 支线归属（单选文本，如「主角线 / 复仇线」）；v26 回填空串 */
  sideLine?: string
  /** 叙事视角（单选文本，如「第三人称 · 沈砚视角」）；v26 回填空串 */
  viewpoint?: string
}

/**
 * 方向页做比例统计时真正需要的字段。
 *
 * 正文不端过来：500 章 × 3000 字就是 150 万字符，只为算占比不值得。
 * 只带一份「取样后的数」（字数 / 句长 / 的我他计数），约 6 个数字 / 章；
 * 视角与文风漂移规则靠这些数判断，不需要原文。
 */
export interface ChapterMeta {
  index: number
  pleasureType: string
  hookType: string
  signals?: {
    words: number
    sentences: number
    avgSentence: number
    dePer100: number
    first: number
    third: number
  }
}

/** 本机投影表的一行：从 chapters 取样后落盘，读方向统计时不再碰正文。 */
export interface ChapterMetaRow extends ChapterMeta {
  id?: number
  projectId: number
  chapterId: number
  updatedAt: number
  /** 下面这些是目录要用的轻字段：有了它们，正文页不必为了标题/字数把全书正文读进内存 */
  title?: string
  status?: ChapterStatus
  wordCount?: number
  wordTarget?: number
  writtenAt?: number
}

/** 目录/翻章用的轻量章（不含正文）。正文页只在这里读标题、状态、字数。 */
export interface ChapterBrief extends ChapterMeta {
  chapterId: number
  title: string
  status: ChapterStatus
  wordCount: number
  wordTarget: number
  writtenAt: number
  updatedAt: number
}

export interface ForeshadowRow extends BaseRow {
  plantChapter: number | null
  content: string
  planChapter: number | null
  resolved: boolean
  /**
   * 回收思路：想到怎么收的时候随手记一句，不用等真写到那一章。
   * 后加的字段，老数据没有这一列，读的时候按空串处理。
   */
  note?: string
  /**
   * 实际在第几章回收。勾「已回收」时按当时的写作进度自动填一次，之后可改。
   * 后加的可选字段，老数据没有就按 null 处理：只显示「已回收」，不显示实收章。
   */
  resolvedChapter?: number | null
}

/* ---------------- M3 一致性校验 ---------------- */

/**
 * 金手指约束词典：一条 = 一个「能力词 + 禁区词」组合。
 * 正文某段同时出现两者 → 疑似越界，交人确认。
 */
export interface ConstraintRow extends BaseRow {
  label: string
  abilityKeyword: string
  forbidKeyword: string
  note: string
  enabled: boolean
  /** 设定状态：在用 / 备查 / 废弃（备查与废弃不进自检）。v26 可选字段 */
  lifecycle?: SettingLifecycle
}

/** 数值登记表：正文里出现这个名词 + 单位，数字对不上就报 */
export interface NumericFactRow extends BaseRow {
  name: string
  /** null = 还没填数（新建默认）；0 是一个真实的数，不等于「没填」 */
  value: number | null
  unit: string
  /** 单位的同义写法（栋 / 幢、元 / 块）；v21 新增，减少「换个量词就报」的误报 */
  unitAliases?: string[]
  /** 允许偏差：正文数字落在 value ± tolerance 内不算冲突（「约三百人」）；null = 严格相等 */
  tolerance?: number | null
  note: string
  /** 设定状态：在用 / 备查 / 废弃（备查与废弃不进自检）。v26 可选字段 */
  lifecycle?: SettingLifecycle
}

/** 已忽略的问题（按稳定 key 记录，换版本也不会重复报） */
export interface DismissedRow {
  id?: ID
  /** 全局唯一身份，跨设备同步/协作用；本地自增 id 不出本机 */
  gid?: string
  projectId: ID
  key: string
  createdAt: number
  /** 忽略时写的理由，修订页复盘时能看到「当初为什么判它不算错」；旧记录缺省为空 */
  reason?: string
}

/* ---------------- M4 选题验证 ---------------- */

/** 题材信号：一次观测 = 一行，看最新那条 */
export interface SignalRow extends BaseRow {
  sampleDate: string
  /** 分类榜前 50 里同题材本数（0–50） */
  sameGenreInTop50: number
  /** 前 50 名头部作品平均字数（万字） */
  topAvgWords: number
  /** 近 90 天新书榜里跑出来的同题材作品数 */
  newInRank90d: number
  note: string
}

/** 对标书 */
export interface BenchmarkRow extends BaseRow {
  title: string
  author: string
  /** 总字数（万字） */
  words: number
  /** 连载 / 完结 / 断更 */
  status: string
  favorites: number
  /** 首订（估算） */
  firstOrder: number
  dailyWords: number
  chapterWords: number
  rating: number
  tags: string[]
  /** 一句话简介（人工压缩） */
  blurb: string
  /** 开篇桥段 */
  opening: string
  /** 简介与我的卖点撞车（人工勾选） */
  pitchClash: boolean
  /** 封面图 URL（DaoSearch full 的 cover_url），断网/重开仍在；旧数据缺省为空 */
  cover?: string
  /** 当前榜单名次（1 起），未记录为 undefined */
  rank?: number
  /** 相对上次刷新的动向：up 升 / down 降 / flat 持平 / new 新晋 / out 跌出榜单；旧数据缺省为空 */
  movement?: 'up' | 'down' | 'flat' | 'new' | 'out' | ''
  /** 来源站点 key（qidian / fanqie 等） */
  source?: string
  /** 来源书目 ID，刷新名次时回查用 */
  sourceBookId?: string
  /** 所在榜单 board 标识 */
  board?: string
  /** 代表热度文案（月票 / 推荐票等），导入时快照；旧数据缺省为空 */
  hot?: string
  /**
   * 有人工补录过（首订 / 评分 / 日均 / 章均 / 开篇 / 撞车 / 简介）。
   * 只作展示口径用：这些数不是平台公开数据，旧数据没有这个字段。
   */
  manual?: boolean
}

/**
 * 名次快照（0.9.4 · P-5）：本机表，只留 30 天。
 * 每次「刷新名次」按天记一条 `date + sourceBookId → position`，
 * 专门回答「近 7 天升了还是掉了」。不进 gid / 同步 / 备份：
 * 名次是平台当下的，搬一台机器过去，旧名次只会误导。
 */
export interface BenchmarkSnapshot {
  id?: ID
  projectId: ID
  /** YYYY-MM-DD（本地日期）：同书同日只留最后一回 */
  date: string
  sourceBookId: string
  source?: string
  board?: string
  /** 当天名次（1 起） */
  position: number
  createdAt: number
}

/** 读者画像，一个项目一条 */
export interface ReaderProfile {
  projectId: ID
  malePct: number
  ageRange: string
  scene: string
  payHabit: string
  pitfalls: string[]
  note: string
  updatedAt: number
}

/* ---------------- M5 产能与运营 ---------------- */

/** 章级追读：一章一条，用来画曲线、找断崖 */
export interface RetentionRow extends BaseRow {
  chapterNo: number
  /** 该章 24 小时追读人数 */
  reads: number
  note: string
}

/** 每日更新台账：一天一条，用来算真实产能 */
export interface OpsDailyRow extends BaseRow {
  date: string
  /** 当日更新字数 */
  words: number
  /** 当日 24h 追读（整本书口径） */
  reads: number
  /** 当日新增收藏 */
  favorites: number
  /** 当日收入（元） */
  income: number
  note: string
}

/* ---------------- 正文快照 ---------------- */

/**
 * 正文的后悔药：只留文字本身，不带整章字段。
 * 触发点是「手动保存前」和「删掉一大段前」——真正会丢字的那两个瞬间。
 */
export interface SnapshotRow {
  id?: ID
  /** 全局唯一身份，跨设备同步/协作用；本地自增 id 不出本机 */
  gid?: string
  projectId: ID
  chapterId: ID
  /** 快照那一刻的章号，只用于展示 */
  index: number
  words: number
  content: string
  at: number
  /** 为什么留这一版：手动保存前 / 删掉一大段前 / 恢复前 */
  reason: string
  /** 'body'=正文快照（缺省，老行兼容）/ 'plan'=细纲字段快照 */
  kind?: 'body' | 'plan'
  /** 细纲快照的字段本体；仅 kind='plan' 时有值 */
  plan?: PlanSnapshotFields
}

/** 细纲快照：一次把一章的规划字段留一版，让反复打磨的作者有后悔药 */
export interface PlanSnapshotFields {
  title: string
  goal: string
  conflict: string
  hookType: string
  pleasureType: string
  characterIds: ID[]
  wordTarget: number
  status: ChapterStatus
  storyDay: number | null
  tags?: string[]
  sideLine?: string
  viewpoint?: string
}

export type MaterialKind = '桥段' | '灵感' | '资料'

/** 素材库：攒下来的桥段、灵感、参考资料，挂标签和引用章，写作时翻得到 */
export interface MaterialRow extends BaseRow {
  kind: MaterialKind
  title: string
  content: string
  tags: string[]
  /** 引用到第几章（可空） */
  chapterRef: number | null
  order: number
}

/** 发布排期：手排哪天发哪一章；平台 API 不可得，只做本机排班与逾期提醒 */
export interface PublishPlanRow extends BaseRow {
  /** 计划发布的章号 */
  chapterNo: number
  /** 计划发布日期 YYYY-MM-DD */
  date: string
  /** 备注：预热 / 书单 / 断更说明等 */
  note: string
  /** 已发布（手勾） */
  published: boolean
}

/** 正文内联批注：圈一段正文记一条批注；偏移与锚点原文一起存，便于回跳定位 */
export interface AnnotationRow extends BaseRow {
  /** 批注所在章号 */
  chapterNo: number
  /** 选区起始偏移（含） */
  start: number
  /** 选区结束偏移（不含） */
  end: number
  /** 选区锚点原文，正文改动后用于校验是否还对得上 */
  anchor: string
  /** 批注内容 */
  body: string
  /** 写批注的人（昵称），旧数据没有就显示「本机」 */
  author?: string
  /** 写批注时的身份，用来区分作者自留 vs 编辑意见 */
  role?: MemberRole
  /** 评审状态：默认未处理；点「标记已处理」才 resolved */
  status?: 'open' | 'resolved'
  /** 作者回给评审人的一句话 */
  reply?: string
  replyBy?: string
  replyAt?: number
  resolvedAt?: number
}

/* ---------------- 回收站 ---------------- */

/**
 * 删章不硬删：整章快照搬到这里，原样可恢复。
 * 主键自增，与章号无关——同一章反复删/恢复不会互相顶掉。
 */
export interface TrashRow {
  id?: ID
  /** 全局唯一身份，跨设备同步/协作用；本地自增 id 不出本机 */
  gid?: string
  projectId: ID
  /** 删除时它在章节表里的章号，只用于展示「原第 n 章」 */
  index: number
  chapter: Omit<ChapterRow, 'id'>
  deletedAt: number
}

/* ---------------- 设定回收站 ---------------- */

/** 能进回收站的设定表。加表时这里和 lib/trash.ts 的 TABLE_LABEL 一起改 */
export type SettingTableName =
  | 'worldDims'
  | 'factions'
  | 'goldenFingers'
  | 'terms'
  | 'constraints'
  | 'numericFacts'
  | 'timeline'
  | 'materials'
  | 'foreshadows'
  // 人物关系（B4）：关系误删要能撤回 —— 一条边带着类型、建立章和一句说明，
  // 重填不是「再点一次」，是「重新想一遍」
  | 'relations'

/**
 * 设定条目被删时整行搬到这里，原样可恢复。
 * 与章节回收站分表：章节按 index 恢复有先后关系，设定只要行本身。
 */
export interface SettingTrashRow {
  id?: ID
  gid?: string
  projectId: ID
  /** 来源表名（Dexie 表名，不是界面名字） */
  table: SettingTableName
  /** 原主键：恢复时优先沿用，引用不会断 */
  rowId: ID
  /** 整行快照，不含 id */
  snapshot: Record<string, unknown>
  /** 列表上显示什么：「临江新村 · 地名」这类 */
  label: string
  deletedAt: number
}

/* ---------------- 人物关系（谱系图用） ---------------- */

/**
 * 一条关系 = 两个人 + 关系类型。对称类型（血缘/婚姻/盟友/对立/竞争）存一次即可；师徒、上下级、暗恋有方向，fromId 是主动方。
 * sinceChapter 记「第几章建立/揭开」，用于在谱系图上标时间锚点。
 */
export interface RelationRow extends BaseRow {
  fromId: ID
  toId: ID
  type: string
  sinceChapter: number | null
  note: string
}

/* ---------------- M6 创作方向 ---------------- */

/** 方向改动的一条记录：谁、什么时候、改了哪几项、改前改后 */
export interface DirectionHistoryEntry {
  at: number
  /** 操作者：同步账号名，未登录记「本机」 */
  by: string
  /** 改动字段的中文名，如 [「视角」「基调」] */
  changed: string[]
  /** 只存改动字段的值，不复制整行 */
  before: Record<string, unknown>
  after: Record<string, unknown>
}

/** 创作方向，一个项目一条：把「怎么写」定死，后面的设定/大纲/正文都受它约束 */
export interface DirectionProfile {
  projectId: ID
  /** 叙事视角 */
  pov: string
  /** 结构 */
  structure: string
  /** 情绪基调 */
  tone: string
  /** 文风 */
  style: string
  /** 主线爽点 */
  mainPleasure: string
  /** 章末钩子偏好 */
  mainHook: string
  /** 定位：像什么 */
  likeWhat: string
  /** 定位：哪里不一样 */
  different: string
  /** 一句话定位，留空按公式自动拼 */
  oneLine: string
  /** 写作纪律，最多 3 条 */
  discipline: string[]
  note: string
  updatedAt: number
  /** 锁定时间：有值 = 六维与纪律只读，解锁要二次确认 */
  lockedAt?: number
  lockedBy?: string
  /** 版本号：每发生一次实际改动 +1 */
  version?: number
  /** 最近 20 条改动 */
  history?: DirectionHistoryEntry[]
  /**
   * 每个字段最后一次被本机改动的时间（毫秒）。
   * 上云时翻成 `__at`，让服务端按字段比新旧，而不是拿整行时间戳一刀切。
   * 老数据没有这张表，合并时退回整行 updatedAt。
   */
  fieldAt?: Record<string, number>
  /**
   * 五支柱定调里需要新填的 13 个空位（键见 lib/directionPillars 的 PILLAR_NEW_KEYS）。
   * 另外 4 项（一句话定位 / 作品类型 / 视角 / 哪里不一样）直接派生自本行与项目行，
   * 不在这里重复存一份，避免同一件事两个地方各说各话。
   */
  pillars?: Record<string, string>
}
/** 架空年表：一条 = 一个历史节点。order 决定先后，跟章节号无关。 */
export interface TimelineRow {
  id?: number
  /** 全局唯一身份，跨设备同步/协作用；本地自增 id 不出本机 */
  gid?: string
  projectId: number
  /** 排序用，1 最早 */
  order: number
  /** 事件短名，列表上显示这一个 */
  name: string
  /** 时间锚点：用户自己的写法（「二十年前」「卷零 · 灵气初现」） */
  when: string
  /** 发生了什么 */
  detail: string
  /** 波及到现在什么（谁还记得、留下什么） */
  effect: string
  /** 首次在正文章节交代 */
  chapter: number | null
  createdAt: number
  updatedAt: number
}

/** 待推送队列：本地改一笔就入一条，推成功后按 opId 删（服务端按 opId 去重） */
export interface OutboxRow {
  id?: ID
  projectId: ID
  tbl: string
  gid: string
  op: 'upsert' | 'delete'
  /** 这次改动的时刻，也是 payload.__updatedAt 的来源 */
  at: number
  /** 重试次数，连续失败太多就先搁置，不堵后面 */
  tries: number
}

/** 每台设备对每个项目的同步水位（只在本机有意义，不进备份） */
export interface SyncMetaRow {
  projectId: ID
  /** 已拉到的服务端 rev */
  lastRev: number
  lastPullAt: number
  lastPushAt: number
  /** 本机设备标识，首次同步时生成 */
  deviceId: string
}

/* ---------------- 同步账本 ---------------- */

/** 账本里的一条冲突：字段被云端更晚的值顶掉，local 是本机没赢的那几段（可保留本机） */
export interface LedgerMerge {
  tbl: string
  gid: string
  sections: string[]
  local?: Record<string, unknown>
}

/**
 * 每次「有动作」的 push/pull 记一笔，按时间倒序供作者回看。
 * 本机派生表：不进备份、不进同步，换账号清库时跟着清。
 * 只记产生实际效果的同步（推/拉/冲突/留档/删除/作废/截断任一非 0），
 * 自动同步那些空转轮次不入账，免得账本被每 90 秒一次的空拉刷爆。
 */
export interface SyncLedgerRow {
  id?: ID
  at: number
  projectId: ID
  kind: 'push' | 'pull'
  pushed: number
  pulled: number
  removed: number
  blocked: number
  /** 被远端覆盖前自动留档的正文份数 */
  archived: number
  truncated: boolean
  /** 冲突明细（push 时产生，带 local 值才能「保留本机」） */
  merges: LedgerMerge[]
  /** 批量处置后标记已处理，不再出现在待办里 */
  resolved: boolean
}
/* ---------------- 本机自动快照 ---------------- */

/** 每天一份整库快照，留在本机 IndexedDB，只留最近 7 份。
 *  不进云端同步、不进常规备份清单——它是本机的后悔药，跟着导出包搬家没意义。 */
export interface LocalBackupRow {
  id?: ID
  /** 日期键 YYYY-MM-DD，同一天只留一份 */
  day: string
  createdAt: number
  /** 整库备份包（与导出 JSON 同构） */
  payload: unknown
  bytes: number
}

/* -------------- 工作室台账（v16，本机表，暂不入云端同步） ---------------- */

/** 系列 / 宇宙：多本书共享世界观。挂载关系记在 Project.universeId 上，这里只存宇宙本身 */
export interface UniverseRow {
  id?: ID
  name: string
  /** 共享设定：世界观、力量体系、时间线口径、人物关系，一段话就够 */
  note: string
  createdAt: number
  updatedAt: number
}

export type MemberRole = '作者' | '编辑' | '运营' | '只读'

/** 协作者与权限：本机台账，真实共享仍靠云端项目授权 */
export interface MemberRow {
  id?: ID
  projectId: ID
  name: string
  /** 联系方式只做备注，不参与登录 */
  contact: string
  role: MemberRole
  /** 是否已把这个角色当成本机身份（同一时间只有一个） */
  active?: boolean
  createdAt: number
  updatedAt: number
}

export type ContractMode = '保底' | '买断' | '分成' | '保底+分成'

/** 合同 / 稿费 / 版权：一本书一条，重新签约再开一条 */
export interface ContractRow {
  id?: ID
  projectId: ID
  /** 平台 / 甲方 */
  platform: string
  mode: ContractMode
  /** 保底或买断金额（元）；分成合同填 0 */
  guarantee: number
  /** 千字稿费（元/千字）；没有就填 0 */
  perThousand: number
  /** 分成比例，按百分数存：55 = 55% */
  sharePercent: number
  signedAt: string
  /** 版权 / 授权到期日；空 = 未定期 */
  copyrightUntil: string
  note: string
  createdAt: number
  updatedAt: number
  /** 提前多少天提醒到期；缺省 60 */
  remindDays?: number
  /** 附件登记：只记名字和来源，正文/扫描件本体留在用户本机或云端 */
  attachments?: { name: string; source: 'local' | 'cloud'; note?: string }[]
  /** 稿费流水：每笔到账挂在这条合同下 */
  payments?: { at: string; amount: number; note?: string }[]
}
/* ---------------- 只读分享与批注（D2 / D3） ---------------- */

/**
 * 一条只读分享 = 一份冻结的设定集快照。
 *
 * 为什么存快照而不是「存一个 projectId，打开时现读」：
 * 分享出去的定稿就是定稿。作者第二天改了势力名，编辑手里的链接不该跟着变，
 * 否则「昨天说的那条」永远对不上。要更新就再发一条，老链接作废。
 *
 * token 是主键：链接里只出现它，不带项目 id、不带本地行 id。
 */
export interface ShareRow {
  token: string
  projectId: ID
  projectTitle: string
  /** 分享那一刻的作者署名 */
  by: string
  /** 冻结的文档树（bible.ts 的 BibleDoc，JSON 串；改结构要升 v） */
  doc: string
  /** 快照格式版本：解析时对不上就报「这条链接来自更新的版本」 */
  docVersion: number
  createdAt: number
  /** 作废时间：有值就不再能打开 */
  revokedAt?: number | null
  /** 本机打开次数（跨设备统计要服务端，这里只记这一台） */
  views?: number
}

/**
 * 读者在分享页上留的批注。
 *
 * 锚点用「节 + 条目名」而不是行 id：快照里的条目没有本地 id，
 * 名字改了也不会挂到别人身上（同节同名算同一条，够用且可解释）。
 */
export interface ShareNoteRow {
  id?: ID
  token: string
  /** 节 id（direction / world / factions…），空串 = 整篇 */
  sectionId: string
  /** 条目名；纯节级批注留空 */
  itemTitle: string
  author: string
  text: string
  at: number
  /** 作者处理完勾一下：批注留着，但不再算未读 */
  resolved?: boolean
}

