import Dexie, { type Table } from 'dexie'
import { GID_TABLES, newGid, withGids } from './gid'
import type {
  AnnotationRow,
  BenchmarkRow,
  ChapterRow,
  CharacterRow,
  ConstraintRow,
  DirectionProfile,
  DismissedRow,
  FactionRow,
  ForeshadowRow,
  GoldenFingerRow,
  ID,
  LocalBackupRow,
  MaterialRow,
  NumericFactRow,
  OpsDailyRow,
  OutboxRow,
  PowerSystem,
  Project,
  PublishPlanRow,
  ReaderProfile,
  RelationRow,
  RetentionRow,
  SignalRow,
  TermRow,
  SnapshotRow,
  SyncMetaRow,
  TimelineRow,
  TrashRow,
  VolumeRow,
  UniverseRow,
  MemberRow,
  ContractRow,
  WorldDimRow,
  ChapterMetaRow,
} from './types'

export class NovelDB extends Dexie {
  projects!: Table<Project, number>
  worldDims!: Table<WorldDimRow, number>
  goldenFingers!: Table<GoldenFingerRow, number>
  characters!: Table<CharacterRow, number>
  factions!: Table<FactionRow, number>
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
  materials!: Table<MaterialRow, number>
  localBackups!: Table<LocalBackupRow, number>
  publishPlans!: Table<PublishPlanRow, number>
  annotations!: Table<AnnotationRow, number>
  outbox!: Table<OutboxRow, number>
  syncMeta!: Table<SyncMetaRow, number>
  /** v16：工作室台账（本机表，不同步） */
  universes!: Table<UniverseRow, number>
  members!: Table<MemberRow, number>
  contracts!: Table<ContractRow, number>
  /** v17：正文章节投影（本机派生表，不进备份 / 同步），方向统计只读它 */
  chapterMeta!: Table<ChapterMetaRow, number>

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
    /* v10：每行补一个跨设备唯一的 gid，并加同步用的两张表。
       只加字段、不删不改既有字段；老行在 upgrade 里补 gid，重复跑不会换身份（见 db/gid.ts）。
       注意：Dexie 只认最后一次声明的表集合，这里必须把 24 张表一张不落全写出来。 */
    this.version(10)
      .stores({
        projects: '++id, &gid, title, updatedAt',
        worldDims: '++id, &gid, projectId, order',
        goldenFingers: '++id, &gid, projectId',
        characters: '++id, &gid, projectId, role',
        powerSystems: 'projectId, &gid',
        terms: '++id, &gid, projectId, name',
        volumes: '++id, &gid, projectId, index',
        chapters: '++id, &gid, projectId, index',
        foreshadows: '++id, &gid, projectId, planChapter',
        constraints: '++id, &gid, projectId',
        numericFacts: '++id, &gid, projectId',
        dismissed: '++id, &gid, &[projectId+key]',
        benchmarks: '++id, &gid, projectId, firstOrder',
        signals: '++id, &gid, projectId, sampleDate',
        readers: 'projectId, &gid',
        retention: '++id, &gid, projectId, chapterNo',
        opsDaily: '++id, &gid, &[projectId+date]',
        direction: 'projectId, &gid',
        trash: '++id, &gid, projectId, deletedAt',
        relations: '++id, &gid, projectId, fromId, toId',
        timeline: '++id, &gid, projectId, order',
        snapshots: '++id, &gid, projectId, chapterId, at',
        outbox: '++id, projectId, &[tbl+gid], at',
        syncMeta: 'projectId',
      })
      .upgrade(async (tx) => {
        for (const name of GID_TABLES) {
          // 老库还没有这张新表（后续版本才加），取不到就跳过，别在迁移事务里硬取
          let table
          try {
            table = tx.table(name)
          } catch {
            continue
          }
          const rows = (await table.toArray()) as Array<{ gid?: string; id?: number }>
          if (!rows.length) continue
          const { rows: fixed } = withGids(rows)
          const changed = fixed.filter((r, i) => r.gid !== rows[i].gid)
          if (changed.length) await table.bulkPut(changed)
        }
      })

    /* v11：素材库（桥段 / 灵感 / 资料）。整份重写——加表只追加，绝不少写。 */
    this.version(11).stores({
      projects: '++id, &gid, title, updatedAt',
      worldDims: '++id, &gid, projectId, order',
      goldenFingers: '++id, &gid, projectId',
      characters: '++id, &gid, projectId, role',
      powerSystems: 'projectId, &gid',
      terms: '++id, &gid, projectId, name',
      volumes: '++id, &gid, projectId, index',
      chapters: '++id, &gid, projectId, index',
      foreshadows: '++id, &gid, projectId, planChapter',
      constraints: '++id, &gid, projectId',
      numericFacts: '++id, &gid, projectId',
      dismissed: '++id, &gid, &[projectId+key]',
      benchmarks: '++id, &gid, projectId, firstOrder',
      signals: '++id, &gid, projectId, sampleDate',
      readers: 'projectId, &gid',
      retention: '++id, &gid, projectId, chapterNo',
      opsDaily: '++id, &gid, &[projectId+date]',
      direction: 'projectId, &gid',
      trash: '++id, &gid, projectId, deletedAt',
      relations: '++id, &gid, projectId, fromId, toId',
      timeline: '++id, &gid, projectId, order',
      snapshots: '++id, &gid, projectId, chapterId, at',
      materials: '++id, &gid, projectId, order',
      outbox: '++id, projectId, &[tbl+gid], at',
      syncMeta: 'projectId',
    })

    /* v12：本机每日自动快照表。整份重写——加表只追加，绝不少写。 */
    this.version(12).stores({
      projects: '++id, &gid, title, updatedAt',
      worldDims: '++id, &gid, projectId, order',
      goldenFingers: '++id, &gid, projectId',
      characters: '++id, &gid, projectId, role',
      powerSystems: 'projectId, &gid',
      terms: '++id, &gid, projectId, name',
      volumes: '++id, &gid, projectId, index',
      chapters: '++id, &gid, projectId, index',
      foreshadows: '++id, &gid, projectId, planChapter',
      constraints: '++id, &gid, projectId',
      numericFacts: '++id, &gid, projectId',
      dismissed: '++id, &gid, &[projectId+key]',
      benchmarks: '++id, &gid, projectId, firstOrder',
      signals: '++id, &gid, projectId, sampleDate',
      readers: 'projectId, &gid',
      retention: '++id, &gid, projectId, chapterNo',
      opsDaily: '++id, &gid, &[projectId+date]',
      direction: 'projectId, &gid',
      trash: '++id, &gid, projectId, deletedAt',
      relations: '++id, &gid, projectId, fromId, toId',
      timeline: '++id, &gid, projectId, order',
      snapshots: '++id, &gid, projectId, chapterId, at',
      materials: '++id, &gid, projectId, order',
      localBackups: '++id, createdAt, day',
      outbox: '++id, projectId, &[tbl+gid], at',
      syncMeta: 'projectId',
    })

    /* v13：发布排期表。整份重写——加表只追加，绝不少写。 */
    this.version(13).stores({
      projects: '++id, &gid, title, updatedAt',
      worldDims: '++id, &gid, projectId, order',
      goldenFingers: '++id, &gid, projectId',
      characters: '++id, &gid, projectId, role',
      powerSystems: 'projectId, &gid',
      terms: '++id, &gid, projectId, name',
      volumes: '++id, &gid, projectId, index',
      chapters: '++id, &gid, projectId, index',
      foreshadows: '++id, &gid, projectId, planChapter',
      constraints: '++id, &gid, projectId',
      numericFacts: '++id, &gid, projectId',
      dismissed: '++id, &gid, &[projectId+key]',
      benchmarks: '++id, &gid, projectId, firstOrder',
      signals: '++id, &gid, projectId, sampleDate',
      readers: 'projectId, &gid',
      retention: '++id, &gid, projectId, chapterNo',
      opsDaily: '++id, &gid, &[projectId+date]',
      direction: 'projectId, &gid',
      trash: '++id, &gid, projectId, deletedAt',
      relations: '++id, &gid, projectId, fromId, toId',
      timeline: '++id, &gid, projectId, order',
      snapshots: '++id, &gid, projectId, chapterId, at',
      materials: '++id, &gid, projectId, order',
      localBackups: '++id, createdAt, day',
      publishPlans: '++id, &gid, projectId, chapterNo, date',
      outbox: '++id, projectId, &[tbl+gid], at',
      syncMeta: 'projectId',
    })

    /* v14：正文内联批注表。整份重写——加表只追加，绝不少写。 */
    this.version(14).stores({
      projects: '++id, &gid, title, updatedAt',
      worldDims: '++id, &gid, projectId, order',
      goldenFingers: '++id, &gid, projectId',
      characters: '++id, &gid, projectId, role',
      powerSystems: 'projectId, &gid',
      terms: '++id, &gid, projectId, name',
      volumes: '++id, &gid, projectId, index',
      chapters: '++id, &gid, projectId, index',
      foreshadows: '++id, &gid, projectId, planChapter',
      constraints: '++id, &gid, projectId',
      numericFacts: '++id, &gid, projectId',
      dismissed: '++id, &gid, &[projectId+key]',
      benchmarks: '++id, &gid, projectId, firstOrder',
      signals: '++id, &gid, projectId, sampleDate',
      readers: 'projectId, &gid',
      retention: '++id, &gid, projectId, chapterNo',
      opsDaily: '++id, &gid, &[projectId+date]',
      direction: 'projectId, &gid',
      trash: '++id, &gid, projectId, deletedAt',
      relations: '++id, &gid, projectId, fromId, toId',
      timeline: '++id, &gid, projectId, order',
      snapshots: '++id, &gid, projectId, chapterId, at',
      materials: '++id, &gid, projectId, order',
      localBackups: '++id, createdAt, day',
      publishPlans: '++id, &gid, projectId, chapterNo, date',
      annotations: '++id, &gid, projectId, chapterNo',
      outbox: '++id, projectId, &[tbl+gid], at',
      syncMeta: 'projectId',
    })

    /* v15：势力 / 组织表。整份重写——加表只追加，绝不少写。 */
    this.version(15).stores({
      projects: '++id, &gid, title, updatedAt',
      worldDims: '++id, &gid, projectId, order',
      goldenFingers: '++id, &gid, projectId',
      characters: '++id, &gid, projectId, role',
      factions: '++id, &gid, projectId, type',
      powerSystems: 'projectId, &gid',
      terms: '++id, &gid, projectId, name',
      volumes: '++id, &gid, projectId, index',
      chapters: '++id, &gid, projectId, index',
      foreshadows: '++id, &gid, projectId, planChapter',
      constraints: '++id, &gid, projectId',
      numericFacts: '++id, &gid, projectId',
      dismissed: '++id, &gid, &[projectId+key]',
      benchmarks: '++id, &gid, projectId, firstOrder',
      signals: '++id, &gid, projectId, sampleDate',
      readers: 'projectId, &gid',
      retention: '++id, &gid, projectId, chapterNo',
      opsDaily: '++id, &gid, &[projectId+date]',
      direction: 'projectId, &gid',
      trash: '++id, &gid, projectId, deletedAt',
      relations: '++id, &gid, projectId, fromId, toId',
      timeline: '++id, &gid, projectId, order',
      snapshots: '++id, &gid, projectId, chapterId, at',
      materials: '++id, &gid, projectId, order',
      localBackups: '++id, createdAt, day',
      publishPlans: '++id, &gid, projectId, chapterNo, date',
      annotations: '++id, &gid, projectId, chapterNo',
      outbox: '++id, projectId, &[tbl+gid], at',
      syncMeta: 'projectId',
    })
    /* v16：工作室台账三张表（宇宙 / 协作者 / 合同）。
       它们先只存本机：挂载关系走 projects.universeId，不参与云端同步，
       也不进 outbox —— 没有服务端表结构就不同步，免得推上去被 merge 丢掉。 */
    this.version(16).stores({
      projects: '++id, &gid, title, updatedAt, universeId',
      worldDims: '++id, &gid, projectId, order',
      goldenFingers: '++id, &gid, projectId',
      characters: '++id, &gid, projectId, role',
      factions: '++id, &gid, projectId, type',
      powerSystems: 'projectId, &gid',
      terms: '++id, &gid, projectId, name',
      volumes: '++id, &gid, projectId, index',
      chapters: '++id, &gid, projectId, index',
      foreshadows: '++id, &gid, projectId, planChapter',
      constraints: '++id, &gid, projectId',
      numericFacts: '++id, &gid, projectId',
      dismissed: '++id, &gid, &[projectId+key]',
      benchmarks: '++id, &gid, projectId, firstOrder',
      signals: '++id, &gid, projectId, sampleDate',
      readers: 'projectId, &gid',
      retention: '++id, &gid, projectId, chapterNo',
      opsDaily: '++id, &gid, &[projectId+date]',
      direction: 'projectId, &gid',
      trash: '++id, &gid, projectId, deletedAt',
      relations: '++id, &gid, projectId, fromId, toId',
      timeline: '++id, &gid, projectId, order',
      snapshots: '++id, &gid, projectId, chapterId, at',
      materials: '++id, &gid, projectId, order',
      localBackups: '++id, createdAt, day',
      publishPlans: '++id, &gid, projectId, chapterNo, date',
      annotations: '++id, &gid, projectId, chapterNo',
      outbox: '++id, projectId, &[tbl+gid], at',
      syncMeta: 'projectId',
      universes: '++id, name',
      members: '++id, projectId, role',
      contracts: '++id, projectId',
    })

    /* v17：方向页的章节投影表。
       正文只在这里被读一次，之后方向统计读 6 个数字；chapterMeta 是本机派生表，
       不进备份、不进 outbox，书删了跟着删。整份重写——前面的一张都不能少。 */
    this.version(17).stores({
      projects: '++id, &gid, title, updatedAt, universeId',
      worldDims: '++id, &gid, projectId, order',
      goldenFingers: '++id, &gid, projectId',
      characters: '++id, &gid, projectId, role',
      factions: '++id, &gid, projectId, type',
      powerSystems: 'projectId, &gid',
      terms: '++id, &gid, projectId, name',
      volumes: '++id, &gid, projectId, index',
      chapters: '++id, &gid, projectId, index',
      foreshadows: '++id, &gid, projectId, planChapter',
      constraints: '++id, &gid, projectId',
      numericFacts: '++id, &gid, projectId',
      dismissed: '++id, &gid, &[projectId+key]',
      benchmarks: '++id, &gid, projectId, firstOrder',
      signals: '++id, &gid, projectId, sampleDate',
      readers: 'projectId, &gid',
      retention: '++id, &gid, projectId, chapterNo',
      opsDaily: '++id, &gid, &[projectId+date]',
      direction: 'projectId, &gid',
      trash: '++id, &gid, projectId, deletedAt',
      relations: '++id, &gid, projectId, fromId, toId',
      timeline: '++id, &gid, projectId, order',
      snapshots: '++id, &gid, projectId, chapterId, at',
      materials: '++id, &gid, projectId, order',
      localBackups: '++id, createdAt, day',
      publishPlans: '++id, &gid, projectId, chapterNo, date',
      annotations: '++id, &gid, projectId, chapterNo',
      outbox: '++id, projectId, &[tbl+gid], at',
      syncMeta: 'projectId',
      universes: '++id, name',
      members: '++id, projectId, role',
      contracts: '++id, projectId',
      chapterMeta: '++id, &[projectId+chapterId], projectId, index',
    })

    /* 新建行自动打 gid：24 张表的写入口太多，逐个改调用点既啰嗦又容易漏，
       统一在 Dexie 的 creating 钩子上兜住。已有 gid 的不动。 */
    for (const name of GID_TABLES) {
      this.table(name).hook('creating', (_pk, obj) => {
        const row = obj as { gid?: string }
        if (!row.gid) row.gid = newGid()
      })
    }

    /* 章节一变就把投影标脏：这里只写 localStorage，不碰 IndexedDB，
       避免在 chapters 的写事务里再开一个 chapterMeta 事务。
       读方向统计前若发现脏标记，chapterMetaOf 会整本重建一次。 */
    this.table('chapters').hook('creating', (_pk, obj) => {
      markChapterMetaDirty((obj as { projectId?: ID }).projectId)
    })
    this.table('chapters').hook('updating', (mods, _pk, obj) => {
      const pid = (mods as { projectId?: ID }).projectId ?? (obj as { projectId?: ID }).projectId
      markChapterMetaDirty(pid)
    })
    this.table('chapters').hook('deleting', (_pk, obj) => {
      markChapterMetaDirty((obj as { projectId?: ID }).projectId)
    })
  }
}

export const db = new NovelDB()

export const now = () => Date.now()

/* 投影脏标记：localStorage 里只放一个「有改动」的 1，不存版本号。
   重建开始时记下当前值，重建结束若值没变才清掉；期间又写了章，
   标记还在，下次查询会再重建一次，不会把新章漏掉。 */
const CM_DIRTY = 'nf:cm-dirty:'
export function markChapterMetaDirty(projectId: ID | undefined): void {
  if (projectId == null) return
  try {
    localStorage.setItem(CM_DIRTY + projectId, '1')
  } catch {
    /* 隐私模式写不了：缓存可能是旧的，chapterMetaOf 会退化成每次重建 */
  }
}
export function chapterMetaDirtyToken(projectId: ID): string | null {
  try {
    return localStorage.getItem(CM_DIRTY + projectId)
  } catch {
    return '1'
  }
}
export function clearChapterMetaDirty(projectId: ID, token: string | null): void {
  try {
    if (chapterMetaDirtyToken(projectId) === token) localStorage.removeItem(CM_DIRTY + projectId)
  } catch {
    /* 清不掉就保留脏标记，最多多重建一次 */
  }
}

/**
 * 换账号时把本机这份缓存清干净：书、正文、同步元数据、待推队列一起清。
 * 设置项（账号令牌、AI 配置、检查规则）不在 IndexedDB 里，不受影响。
 */
export async function clearLibrary(): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) await table.clear()
  })
  try {
    localStorage.removeItem('nf:linked-gids')
  } catch {
    /* 无所谓，下次同步会重新登记 */
  }
}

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



