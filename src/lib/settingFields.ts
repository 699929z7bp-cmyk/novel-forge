/**
 * 设定表字段级 schema（第 9 批 #12）。
 *
 * 以前字段表写在 SettingPage 里，跟 7 个 builder 混在一起：改一个字段要同时想到
 * 导入（按中文标签认列）、导出（按字段顺序出列）、模板、自检（requiredKeys）、
 * 快筛（哪些算「文字字段」）五处。这份文件把它们收成一份**可单测的数据**：
 *
 *  - `FieldDef` 定义在这里（SettingWorkbench 只负责渲染，不再自己定义）；
 *  - 每栏的字段表是一个函数（势力要候选名、金手指要章数上限、名词表要类型表）；
 *  - `TITLE_KEY` 一栏一个「名字字段」，导入查重、模板、自检共用同一个答案；
 *  - `required` 写在字段上，不再另起一份 `requiredKeys` 数组。
 *
 * 力量体系没有字段表（等级是数组，用专门的行编辑 UI），\`fieldsOf\` 对它返回空数组，
 * 由调用方走自己的分支 —— 这一点写在这里，免得下一个人以为漏了。
 */

import { FACTION_TYPES, WORLD_DIMENSIONS } from './options'
import { lifecycleField } from './settingLifecycle'

export type FieldType = 'text' | 'textarea' | 'tags' | 'select' | 'number' | 'chapter' | 'checkbox'

export interface FieldDef {
  key: string
  label: string
  type: FieldType
  options?: readonly string[]
  placeholder?: string
  /** 占满整行 */
  wide?: boolean
  min?: number
  max?: number
  step?: number
  /** 字段下的一句说明：这一栏的口径、会触发什么校验 */
  hint?: string
  /** tags 字段的候选值：点着选，不是自由填（盟友 / 敌对这类外键） */
  suggest?: readonly string[]
  /** 候选值的来源说明，拼在「从…选」里 */
  suggestFrom?: string
  /** 这一栏必须有值：自检的「缺字段」、导入的必填列都读这一位 */
  required?: boolean
  /**
   * select 允许自由填一个新值（世界观维度用）：
   * 固定五维锁不住架空世界 —— 但也不能把整栏变成自由文本，
   * 所以仍是下拉，只是多一项「＋ 自定义…」。
   */
  custom?: boolean
  /** 「＋ 自定义…」那一项的字面 */
  customLabel?: string
  /** 自定义输入框的占位示例 */
  customPlaceholder?: string
}

/** 设定栏 id（与 settingTabs 的 id 一致，力量体系也有） */
export const SETTING_TITLE_KEY = {
  世界观: 'dimension',
  势力: 'name',
  金手指: 'name',
  力量体系: 'name',
  名词表: 'name',
  约束词典: 'label',
  数值表: 'name',
} as const

export type SettingTabId = keyof typeof SETTING_TITLE_KEY

/** 建字段表要用的运行时上下文（候选值与上限都从库里来） */
export interface FieldContext {
  /** 金手指「首次使用章」的上限 = 现有正文章数 */
  chapterCount?: number
  /** 名词表「类型」下拉：库里已用过的类型在前，内置类型在后 */
  termTypes?: readonly string[]
  /** 势力盟友 / 敌对的候选名 */
  factionNames?: readonly string[]
  /** 世界观维度候选：内置五维 + 本书已经建过的自定义维度（同一维度别建第二条） */
  /** 内置维度的口径：都市没有「历史」这一维，下拉里就不该有它 */
  worldBaseDims?: readonly string[]
  /** 势力类型候选：都市没有「宗门 / 教派」，历史没有「组织」的现代含义 */
  factionTypes?: readonly string[]
  worldDims?: readonly string[]
}

/* ---------------- 世界观 ---------------- */

export const worldFields = (extraDims: readonly string[] = [], baseDims: readonly string[] = WORLD_DIMENSIONS): FieldDef[] => {
  // 内置五维在前，作者自建的维度跟在后面；同名只留一个（老数据可能有手打的同名列）
  const dims: string[] = [...baseDims]
  for (const d of extraDims) {
    const v = (d ?? '').trim()
    if (v && !dims.includes(v)) dims.push(v)
  }
  return [
    {
      key: 'dimension',
      label: '维度',
      type: 'select',
      options: dims,
      required: true,
      // 架空世界的维度不该被五个内置词锁死：选了「＋ 自定义…」才出现输入框
      custom: true,
      customLabel: '＋ 自定义维度…',
      customPlaceholder: '如：灵脉分布 / 货币体系 / 宗门谱系',
      hint: '一维只有一条：同一维度建两条，正文里不知道该按哪条写，体检和 AI 也会拿错那份。自定义维度与内置五维一样参与重复校验。',
    },
    {
      key: 'revealVolume',
      label: '释放卷次（空 = 未释放）',
      type: 'chapter',
      placeholder: '第几卷',
      hint: '第 1 卷起。超过全书卷数会被自检报「标了不存在的卷」。',
    },
    { key: 'content', label: '内容', type: 'textarea', wide: true, required: true },
    lifecycleField('世界观也有「不算数」的维度：推翻的旧设定标备查 / 废弃，就不会一直挂在未标卷里。'),
  ]
}

/* ---------------- 金手指 ---------------- */

/** 章号上限 = 现有正文章数：标一个不存在的章，等于没标 */
export const gfFields = (chapterCount = 0): FieldDef[] => [
  { key: 'name', label: '能力名称', type: 'text', placeholder: '如：夜班表', required: true },
  { key: 'revealVolume', label: '释放卷次', type: 'chapter', placeholder: '第几卷' },
  {
    key: 'awakeningChapter',
    label: '首次使用章（空 = 还没用上）',
    type: 'chapter',
    placeholder: '第几章第一次用',
    max: chapterCount > 0 ? chapterCount : undefined,
    hint:
      chapterCount > 0
        ? `全书目前 ${chapterCount} 章，最大就填 ${chapterCount}。写太晚（前 15%）会被自检指出来，超出章数会报红。`
        : '写到十几章才第一次兑现金手指，前面就得靠别的钩子留人；这个数字会让自检把「太晚」指出来。',
  },
  { key: 'ability', label: '① 能力是什么（一句话）', type: 'textarea', wide: true },
  { key: 'boundary', label: '② 边界：能做到什么，明确不能做什么', type: 'textarea', wide: true },
  { key: 'cost', label: '③ 代价：使用要付出什么', type: 'textarea', wide: true },
  {
    key: 'growthPath',
    label: '④ 成长路径：怎么变强，几个阶段',
    type: 'textarea',
    wide: true,
    hint: '成长路径的级数要跟「力量体系 · 等级表」对得上（详情下方会列出等级名）。',
  },
  { key: 'failCondition', label: '⑤ 限制：什么情况下失效', type: 'textarea', wide: true },
  { key: 'counter', label: '⑥ 反制：敌人怎么针对它', type: 'textarea', wide: true },
  lifecycleField('一个金手指被推翻（换能力、加限制）时标备查，别直接删：旧章里还写着它。'),
]

/* ---------------- 名词表 ---------------- */

/**
 * 名词表字段（v21）。
 *
 * 删了三个：`related`（自由文本，没解析也没反向，引用索引已经能反查）、
 * `status`（谁也没读）、`firstChapter`（跟正文索引重复）。
 * 状态与首现章改成「详情里由索引算出来给你看」，不再让人手填第二份。
 */
export const termFields = (types: readonly string[]): FieldDef[] => [
  { key: 'name', label: '名词', type: 'text', required: true },
  { key: 'type', label: '类型', type: 'select', options: types },
  { key: 'aliases', label: '别称 / 别名', type: 'tags', wide: true, hint: '别名会一起进正文随查与引用索引：写「阿剑」也算用到「李剑」。' },
  { key: 'definition', label: '定义', type: 'textarea', wide: true },
  {
    key: 'revealVolume',
    label: '释放卷次（空 = 未释放）',
    type: 'chapter',
    placeholder: '第几卷',
    hint: '体检按这个口径算「未标释放卷」，所以它对名词也要填。',
  },
  { key: 'note', label: '备注', type: 'textarea', wide: true },
  lifecycleField(),
]

/* ---------------- 势力 ---------------- */

/**
 * 势力字段（v21）。
 *
 * - `members` 删了：成员在人物档案里填「所属阵营」，这里反查就行，两处都填必然对不上。
 * - 盟友 / 敌对改成从势力表里选：自由填的名字拼不出关系图，也查不出「盟友同时敌对」。
 */
export const factionFields = (names: readonly string[], types: readonly string[] = FACTION_TYPES): FieldDef[] => [
  { key: 'name', label: '势力名称', type: 'text', required: true },
  {
    key: 'type',
    label: '类型',
    type: 'select',
    options: types,
    hint: '组织只在这里建一条：名词表不再收「组织」，同一个宗门别处不要再登记一遍。',
  },
  { key: 'ideology', label: '理念 / 目标', type: 'textarea', wide: true },
  { key: 'stance', label: '立场 / 势力范围', type: 'textarea', wide: true },
  { key: 'allies', label: '盟友', type: 'tags', suggest: names, suggestFrom: '势力表' },
  { key: 'enemies', label: '敌对', type: 'tags', suggest: names, suggestFrom: '势力表' },
  { key: 'note', label: '备注', type: 'textarea', wide: true },
  { key: 'revealVolume', label: '释放卷次', type: 'chapter', placeholder: '第几卷' },
  lifecycleField('势力被吞并 / 改名后，旧条目标废弃：关系图与自检都不再拿它当活着的势力。'),
]

/* ---------------- 约束词典 ---------------- */

export const constraintFields: FieldDef[] = [
  { key: 'label', label: '约束名称', type: 'text', placeholder: '如：白天使用无效', required: true },
  {
    key: 'abilityKeyword',
    label: '能力词',
    type: 'text',
    placeholder: '报修单|看',
    hint: '多个词用 | 分隔（也认｜、顿号、空格）。能力词与禁区词同一段里都出现，就算一次候选。',
  },
  { key: 'forbidKeyword', label: '禁区词', type: 'text', placeholder: '白天|正午' },
  { key: 'note', label: '说明（会显示在问题详情里）', type: 'textarea', wide: true },
  { key: 'enabled', label: '参与校验', type: 'checkbox', placeholder: '启用' },
  lifecycleField('规则改了（比如禁区从「白天」缩到「正午」）时，旧约束标废弃，别再让它报越界。'),
]

/* ---------------- 数值表 ---------------- */

export const numericFields: FieldDef[] = [
  { key: 'name', label: '名词', type: 'text', placeholder: '楼栋 / 物业费', required: true },
  { key: 'value', label: '登记值', type: 'number' },
  { key: 'unit', label: '单位', type: 'text', placeholder: '栋 / 元' },
  {
    key: 'unitAliases',
    label: '单位同义写法',
    type: 'tags',
    hint: '「七栋」和「七幢」不该算冲突。栋/幢、元/块这些内置同义已自动认，特殊量词写这里。',
  },
  {
    key: 'tolerance',
    label: '允许偏差（空 / 0 = 严格相等）',
    type: 'number',
    min: 0,
    hint: '登记 300 人、允许 ±20，正文写「约三百人」「三百一十人」就不会误报。',
  },
  { key: 'note', label: '备注', type: 'textarea', wide: true },
  lifecycleField(),
]

/* ---------------- 取表 ---------------- */

/** 某一栏的字段表。力量体系走自己的等级行编辑，没有字段表（返回空数组）。 */
export function fieldsOf(tab: SettingTabId, ctx: FieldContext = {}): FieldDef[] {
  switch (tab) {
    case '世界观':
      return worldFields(ctx.worldDims ?? [], ctx.worldBaseDims)
    case '势力':
      return factionFields(ctx.factionNames ?? [], ctx.factionTypes)
    case '金手指':
      return gfFields(ctx.chapterCount ?? 0)
    case '名词表':
      return termFields(ctx.termTypes ?? [])
    case '约束词典':
      return constraintFields
    case '数值表':
      return numericFields
    case '力量体系':
      return []
  }
}

/** 这一栏的名字字段（导入查重 / 模板 / 自检共用） */
export function titleKeyOf(tab: SettingTabId): string {
  return SETTING_TITLE_KEY[tab]
}

/** 必填字段的 key：自检的「缺字段」和导入的必填列都读这里，不再另存一份数组 */
export function requiredKeysOf(tab: SettingTabId, ctx: FieldContext = {}): string[] {
  return fieldsOf(tab, ctx)
    .filter((f) => f.required)
    .map((f) => f.key)
}

/**
 * schema 自检：把「字段表本身写错了」这类问题变成一条可单测的返回值，
 * 而不是等到导入报错、导出少列、自检漏项才发现。
 *
 * 只在测试和开发自检里调，不参与渲染路径。
 */
export function schemaIssues(ctx: FieldContext = {}): string[] {
  const out: string[] = []
  const tabs = Object.keys(SETTING_TITLE_KEY) as SettingTabId[]
  for (const tab of tabs) {
    const fields = fieldsOf(tab, ctx)
    // 力量体系用等级行编辑，没有字段表；有反而是错的
    if (tab === '力量体系') {
      if (fields.length) out.push(`力量体系：不该有字段表，实际 ${fields.length} 个`)
      continue
    }
    if (!fields.length) {
      out.push(`${tab}：没有字段表`)
      continue
    }
    const keys = fields.map((x) => x.key)
    const labels = fields.map((x) => x.label)
    keys.forEach((k, i) => {
      if (keys.indexOf(k) !== i) out.push(`${tab}：字段 key 重复「${k}」`)
    })
    labels.forEach((l, i) => {
      if (labels.indexOf(l) !== i) out.push(`${tab}：字段标题重复「${l}」—— 导入按标题认列，会串`)
    })
    if (!keys.includes(SETTING_TITLE_KEY[tab])) {
      out.push(`${tab}：名字字段「${SETTING_TITLE_KEY[tab]}」不在字段表里`)
    }
    if (!fields.some((x) => x.required)) out.push(`${tab}：一个必填字段都没有`)
    for (const x of fields) {
      if (x.type === 'select' && (!x.options || x.options.length === 0)) {
        out.push(`${tab} · ${x.label}：select 没有 options`)
      }
      if (x.type === 'checkbox' && x.required) out.push(`${tab} · ${x.label}：勾选框不该必填`)
      if (x.suggest && x.type !== 'tags') out.push(`${tab} · ${x.label}：suggest 只对 tags 有效`)
      if (x.min != null && x.max != null && x.min > x.max) out.push(`${tab} · ${x.label}：min 大于 max`)
      if (!x.label.trim()) out.push(`${tab}：有字段没有标题（${x.key}）`)
    }
  }
  return out
}
