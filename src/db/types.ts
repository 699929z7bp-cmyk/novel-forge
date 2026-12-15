export type ID = number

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
  /** 频道，决定指标与节奏 */
  channel: string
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
}

/** 势力 / 组织：宗门、家族、官府、帮派、教派等，与名词表里的「势力」条目互补 */
export interface FactionRow extends BaseRow {
  name: string
  type: string
  /** 理念 / 目标 */
  ideology: string
  /** 立场 / 势力范围 */
  stance: string
  /** 盟友 */
  allies: string[]
  /** 敌对 */
  enemies: string[]
  /** 成员（文字罗列；需要精确挂人物时在人物档案里填所属阵营） */
  members: string
  note: string
  /** 第几卷揭露，null = 未释放 */
  revealVolume: number | null
  order: number
}

export interface CharacterRow extends BaseRow {
  name: string
  aliases: string[]
  /** 功能位 */
  role: string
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
  /** 所属阵营 / 势力（可选） */
  faction?: string
  /** 人物弧光：起点 → 终点的变化（可选） */
  arc?: string
}

export interface PowerTier {
  name: string
  mark: string
  condition: string
}

export interface PowerSystem {
  projectId: ID
  tiers: PowerTier[]
  advance: string
  jumpRule: string
  ceiling: string
  relation: string
  updatedAt: number
}

export interface TermRow extends BaseRow {
  name: string
  type: string
  definition: string
  firstChapter: number | null
  /** 别称 / 别名 */
  aliases?: string[]
  /** 关联人物 / 势力 */
  related?: string
  /** 状态：未登场 / 已登场 / 已退场 */
  status?: string
  /** 备注 */
  note?: string
}

export interface VolumeRow extends BaseRow {
  index: number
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
  status: 'draft' | 'done'
  /** 最后一次真正写正文的时间。改细纲、改状态都不动它，总览的「上次动笔」只认这个 */
  writtenAt?: number
  /** 故事内第几天，用于时间线校验；null / 未填 = 未标时间 */
  storyDay?: number | null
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
}

/** 数值登记表：正文里出现这个名词 + 单位，数字对不上就报 */
export interface NumericFactRow extends BaseRow {
  name: string
  value: number
  unit: string
  note: string
}

/** 已忽略的问题（按稳定 key 记录，换版本也不会重复报） */
export interface DismissedRow {
  id?: ID
  /** 全局唯一身份，跨设备同步/协作用；本地自增 id 不出本机 */
  gid?: string
  projectId: ID
  key: string
  createdAt: number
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

/* ---------------- 人物关系（谱系图用） ---------------- */

/**
 * 一条关系 = 两个人 + 关系类型。无向边：存一次即可，画图时按无向处理。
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
}