import { GID_TABLES } from '../db/gid'

/**
 * 表名 → 作者看得懂的叫法。同步冲突卡、待推列表都靠它。
 * 必须覆盖 GID_TABLES 全集：漏一张表，冲突里就会冒出 `retention` 这种英文表名。
 * tests/tableNames.test.ts 会盯着这条约束。
 */
export const TABLE_CN: Record<string, string> = {
  projects: '项目',
  volumes: '卷',
  chapters: '章节',
  characters: '人物',
  factions: '势力',
  foreshadows: '伏笔',
  terms: '名词',
  worldDims: '世界维度',
  relations: '人物关系',
  timeline: '年表',
  snapshots: '正文快照',
  settings: '设定',
  direction: '创作方向',
  powerSystems: '力量体系',
  readers: '读者画像',
  goldenFingers: '金手指',
  constraints: '设定约束',
  numericFacts: '数值事实',
  dismissed: '已忽略提示',
  benchmarks: '对标作品',
  signals: '榜单信号',
  retention: '追读留存',
  opsDaily: '运营日报',
  trash: '回收站',
  settingTrash: '设定回收站',
  materials: '素材',
  publishPlans: '发布计划',
  annotations: '批注',
}

/** 没列到的就用原名，不硬造词 */
export const tableCn = (tbl: string): string => TABLE_CN[tbl] ?? tbl

/** 给测试用：这些表必须有中文名 */
export const NEED_NAME_TABLES: readonly string[] = GID_TABLES
