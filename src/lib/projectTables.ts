/**
 * 一本书在「单本交接包」里应该带上的全部表。
 *
 * 分成两类，是因为主键不同：
 * - INDEX 表挂 projectId 索引，一本多行；
 * - KEYED 表主键就是 projectId，一本一行。
 *
 * 工作室台账（members / contracts）虽然暂不上云，但交给别人或换机器时
 * 属于这本书的一部分，必须一起走，否则接手的人看不到协作者和合同。
 */
export const PROJECT_INDEX_TABLES = [
  'chapters',
  'worldDims',
  'goldenFingers',
  'characters',
  'factions',
  'terms',
  'volumes',
  'foreshadows',
  'constraints',
  'numericFacts',
  'dismissed',
  'benchmarks',
  'signals',
  'retention',
  'opsDaily',
  'trash',
  'relations',
  'timeline',
  'snapshots',
  'materials',
  'publishPlans',
  'annotations',
  'members',
  'contracts',
] as const

export const PROJECT_KEYED_TABLES = ['powerSystems', 'readers', 'direction'] as const

export const PROJECT_BUNDLE_TABLES = [...PROJECT_INDEX_TABLES, ...PROJECT_KEYED_TABLES] as const

export type ProjectTable = (typeof PROJECT_BUNDLE_TABLES)[number]

/**
 * 导入顺序：被引用的表先落库，引用它们的表后落库，
 * 这样人物 id、章节 id 的新旧映射在写关系 / 快照时已经齐了。
 */
export const PROJECT_IMPORT_ORDER: readonly ProjectTable[] = [
  'characters',
  'factions',
  'terms',
  'worldDims',
  'goldenFingers',
  'powerSystems',
  'readers',
  'volumes',
  'chapters',
  'foreshadows',
  'constraints',
  'numericFacts',
  'dismissed',
  'benchmarks',
  'signals',
  'retention',
  'opsDaily',
  'relations',
  'timeline',
  'snapshots',
  'materials',
  'publishPlans',
  'annotations',
  'trash',
  'members',
  'contracts',
  'direction',
]
