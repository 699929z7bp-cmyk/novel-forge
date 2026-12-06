import Dexie, { type Table } from 'dexie'
import type {
  BenchmarkRow,
  ChapterRow,
  CharacterRow,
  ConstraintRow,
  DirectionProfile,
  DismissedRow,
  ForeshadowRow,
  GoldenFingerRow,
  ID,
  NumericFactRow,
  OpsDailyRow,
  PowerSystem,
  Project,
  ReaderProfile,
  RelationRow,
  RetentionRow,
  SignalRow,
  TermRow,
  SnapshotRow,
  TimelineRow,
  TrashRow,
  VolumeRow,
  WorldDimRow,
} from './types'

export class NovelDB extends Dexie {
  projects!: Table<Project, number>
  worldDims!: Table<WorldDimRow, number>
  goldenFingers!: Table<GoldenFingerRow, number>
  characters!: Table<CharacterRow, number>
  powerSystems!: Table<PowerSystem, number>
  terms!: Table<TermRow, number>
  volumes!: Table<VolumeRow, number>
  chapters!: Table<ChapterRow, number>
  foreshadows!: Table<ForeshadowRow, number>
  constraints!: Table<ConstraintRow, number>
  numericFacts!: Table<NumericFactRow, number>
  dismissed!: Table<DismissedRow, number>
  benchmarks!: Table<BenchmarkRow, number>
  signals!: Table<SignalRow, number>
  readers!: Table<ReaderProfile, number>
  retention!: Table<RetentionRow, number>
  opsDaily!: Table<OpsDailyRow, number>
  direction!: Table<DirectionProfile, number>
  trash!: Table<TrashRow, number>
  relations!: Table<RelationRow, number>
  timeline!: Table<TimelineRow, number>
  snapshots!: Table<SnapshotRow, number>

  constructor() {
    super('novel-forge')
    this.version(1).stores({
      projects: '++id, title, updatedAt',
      worldDims: '++id, projectId, order',
      goldenFingers: '++id, projectId',
      characters: '++id, projectId, role',
      powerSystems: 'projectId',
      terms: '++id, projectId, name',
      volumes: '++id, projectId, index',
      chapters: '++id, projectId, index',
      foreshadows: '++id, projectId, planChapter',
    })
    // v2：M3 一致性校验新增三张表；老表不改结构，数据原地保留
    this.version(2).stores({
      constraints: '++id, projectId',
      numericFacts: '++id, projectId',
      dismissed: '++id, &[projectId+key]',
    })
    // v3：M4 选题验证
    this.version(3).stores({
      benchmarks: '++id, projectId, firstOrder',
      signals: '++id, projectId, sampleDate',
      readers: 'projectId',
    })
    // v4：M5 产能与运营
    this.version(4).stores({
      retention: '++id, projectId, chapterNo',
      opsDaily: '++id, &[projectId+date]',
    })
    // v5：M6 创作方向
    this.version(5).stores({
      direction: 'projectId',
    })
    /* v6：删章改软删。
       ⚠️ Dexie 只认「最后一次声明的表集合」，这一版把前面所有表整份重写，
       漏写一张 = 声明删除它。加新表只能在末尾追加。 */
    this.version(6).stores({
      projects: '++id, title, updatedAt',
      worldDims: '++id, projectId, order',
      goldenFingers: '++id, projectId',
      characters: '++id, projectId, role',
      powerSystems: 'projectId',
      terms: '++id, projectId, name',
      volumes: '++id, projectId, index',
      chapters: '++id, projectId, index',
      foreshadows: '++id, projectId, planChapter',
      constraints: '++id, projectId',
      numericFacts: '++id, projectId',
      dismissed: '++id, &[projectId+key]',
      benchmarks: '++id, projectId, firstOrder',
      signals: '++id, projectId, sampleDate',
      readers: 'projectId',
      retention: '++id, projectId, chapterNo',
      opsDaily: '++id, &[projectId+date]',
      direction: 'projectId',
      trash: '++id, projectId, deletedAt',
    })
    /* v7：人物关系表（谱系图）。
       同样整份重写——加表只追加，绝不少写。 */
    this.version(7).stores({
      projects: '++id, title, updatedAt',
      worldDims: '++id, projectId, order',
      goldenFingers: '++id, projectId',
      characters: '++id, projectId, role',
      powerSystems: 'projectId',
      terms: '++id, projectId, name',
      volumes: '++id, projectId, index',
      chapters: '++id, projectId, index',
      foreshadows: '++id, projectId, planChapter',
      constraints: '++id, projectId',
      numericFacts: '++id, projectId',
      dismissed: '++id, &[projectId+key]',
      benchmarks: '++id, projectId, firstOrder',
      signals: '++id, projectId, sampleDate',
      readers: 'projectId',
      retention: '++id, projectId, chapterNo',
      opsDaily: '++id, &[projectId+date]',
      direction: 'projectId',
      trash: '++id, projectId, deletedAt',
      relations: '++id, projectId, fromId, toId',
    })
    /* v8：架空年表。加表只追加，前面的一张都不能少。 */
    this.version(8).stores({
      projects: '++id, title, updatedAt',
      worldDims: '++id, projectId, order',
      goldenFingers: '++id, projectId',
      characters: '++id, projectId, role',
      powerSystems: 'projectId',
      terms: '++id, projectId, name',
      volumes: '++id, projectId, index',
      chapters: '++id, projectId, index',
      foreshadows: '++id, projectId, planChapter',
      constraints: '++id, projectId',
      numericFacts: '++id, projectId',
      dismissed: '++id, &[projectId+key]',
      benchmarks: '++id, projectId, firstOrder',
      signals: '++id, projectId, sampleDate',
      readers: 'projectId',
      retention: '++id, projectId, chapterNo',
      opsDaily: '++id, &[projectId+date]',
      direction: 'projectId',
      trash: '++id, projectId, deletedAt',
      relations: '++id, projectId, fromId, toId',
      timeline: '++id, projectId, order',
    })
    /* v9：正文快照。加表只追加，前面的一张都不能少。 */
    this.version(9).stores({
      projects: '++id, title, updatedAt',
      worldDims: '++id, projectId, order',
      goldenFingers: '++id, projectId',
      characters: '++id, projectId, role',
      powerSystems: 'projectId',
      terms: '++id, projectId, name',
      volumes: '++id, projectId, index',
      chapters: '++id, projectId, index',
      foreshadows: '++id, projectId, planChapter',
      constraints: '++id, projectId',
      numericFacts: '++id, projectId',
      dismissed: '++id, &[projectId+key]',
      benchmarks: '++id, projectId, firstOrder',
      signals: '++id, projectId, sampleDate',
      readers: 'projectId',
      retention: '++id, projectId, chapterNo',
      opsDaily: '++id, &[projectId+date]',
      direction: 'projectId',
      trash: '++id, projectId, deletedAt',
      relations: '++id, projectId, fromId, toId',
      timeline: '++id, projectId, order',
      snapshots: '++id, projectId, chapterId, at',
    })
  }
}

export const db = new NovelDB()

export const now = () => Date.now()

export function baseRow(projectId: ID) {
  return { projectId, createdAt: now(), updatedAt: now() }
}

export function emptyPowerSystem(projectId: ID): PowerSystem {
  return {
    projectId,
    tiers: [],
    advance: '',
    jumpRule: '',
    ceiling: '',
    relation: '',
    updatedAt: now(),
  }
}
