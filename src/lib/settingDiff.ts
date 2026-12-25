/**
 * 设定改动的「哪一处变了」（U-8）。
 *
 * 历史里只记 before/after 两份整行。原来看一版只能靠「字段名 + 自己去面板里对」：
 * 二十版、每版两三个字段，改的是「青云宗」还是「青云门」全凭记忆。
 * 这里把两份整行折成「一行一处改动」，给左旧右新的对照面板吃。
 */

/** 字段 → 中文标签。面板里的 label 有一半是动态的（比如数值的单位别名），所以只收常用的 */
const DIFF_LABEL: Record<string, string> = {
  name: '名字',
  aliases: '别名',
  kind: '类型',
  definition: '定义',
  note: '备注',
  revealVolume: '释放卷',
  type: '类型',
  ideology: '理念',
  stance: '立场',
  allies: '盟友',
  enemies: '敌人',
  faction: '所属阵营',
  ability: '能力',
  boundary: '边界',
  cost: '代价',
  growthPath: '成长路径',
  failCondition: '失效条件',
  counter: '反制',
  firstUseChapter: '首次使用章',
  dimension: '维度',
  content: '内容',
  label: '约束',
  value: '数值',
  unit: '单位',
  unitAliases: '单位同义',
  tolerance: '容差',
  order: '排序',
  lifecycle: '设定状态',
}

export const diffLabel = (key: string): string => DIFF_LABEL[key] ?? key

export interface DiffLine {
  key: string
  label: string
  /** 旧值，已经变成能直接读的短文本 */
  before: string
  /** 新值 */
  after: string
  /** added：这一版新填的；removed：这一版被清空的；changed：改了 */
  kind: 'added' | 'removed' | 'changed'
}

/** 太长的一格会撑破两栏布局，截断成一行（完整值仍在 title 里） */
const MAX_CHARS = 160

const show = (v: unknown): string => {
  if (v == null) return ''
  if (Array.isArray(v)) return v.length ? v.map((x) => String(x)).join('、') : ''
  if (typeof v === 'object') return JSON.stringify(v)
  if (typeof v === 'boolean') return v ? '是' : '否'
  const s = String(v)
  return s.length > MAX_CHARS ? `${s.slice(0, MAX_CHARS)}…` : s
}

const blank = (s: string): boolean => s.trim() === '' || s === '[]' || s === '{}'

/**
 * 只挑出真正变了的字段，顺序按传入的 `fields`（= 历史里记的那几个），
 * 这样面板上的顺序和「改了什么」那句话一致，不会前后跳。
 */
export function diffLines(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fields: readonly string[],
): DiffLine[] {
  const keys = fields.length ? [...fields] : [...new Set([...Object.keys(before), ...Object.keys(after)])]
  const out: DiffLine[] = []
  for (const key of keys) {
    if (key === 'updatedAt' || key === 'createdAt' || key === 'gid' || key === 'id') continue
    const b = show(before[key])
    const a = show(after[key])
    if (b === a) continue
    out.push({
      key,
      label: diffLabel(key),
      before: b,
      after: a,
      kind: blank(b) ? 'added' : blank(a) ? 'removed' : 'changed',
    })
  }
  return out
}

/** 一版改了几处 —— 历史标题上那行「3 处」用它，别写「3 个字段」以外的说法 */
export const diffCount = (lines: readonly DiffLine[]): number => lines.length
