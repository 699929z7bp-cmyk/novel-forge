import Dexie, { type Table } from 'dexie'
import { GID_TABLES, newGid, withGids } from './gid'
import { planWorldDimMerge } from '../lib/migrateSetting'
import type { TopicBoard } from '../lib/topicBoard'
import type {
  AnnotationRow,
  BenchmarkRow,
  BenchmarkSnapshot,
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
  SettingTrashRow,
  VolumeRow,
  UniverseRow,
  MemberRow,
  ContractRow,
  WorldDimRow,
  ChapterMetaRow,
  SettingRefRow,
  SettingHistoryRow,
  ShareRow,
  ShareNoteRow,
  SyncLedgerRow,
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
  /** v29：名次快照（本机表，只留 30 天），趋势只读它 */
  benchmarkSnapshots!: Table<BenchmarkSnapshot, number>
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
  /** v18：设定回收站。删设定不再硬删，整行快照可恢复 */
  settingTrash!: Table<SettingTrashRow, number>
  /** v20：设定 → 正文引用索引（本机派生表，整本重建） */
  settingRefs!: Table<SettingRefRow, number>
  /** v20：设定改动历史（本机表，保留最近 20 版，可回滚） */
  settingHistory!: Table<SettingHistoryRow, number>
  /** v23：只读分享快照（本机表，token 主键） */
  shares!: Table<ShareRow, string>
  /** v23：读者在分享页上的批注（本机表） */
  shareNotes!: Table<ShareNoteRow, number>
  /** v27：同步账本（本机派生表，不进备份 / 同步），按时间回看每次 push/pull */
  syncLedger!: Table<SyncLedgerRow, number>
  /** v28：选题四环 / 扫榜 / 避雷。按 projectId 一条，不进 gid 与同步体系（纯本机台账） */
  topicBoards!: Table<TopicBoard, number>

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

    /* v18：设定回收站（B1-2）。
       删设定以前是 table.delete 硬删，误删一条名词就没了；这一版单独开一张表存整行快照。
       整份重写——加表只追加，前面的一张都不能少。 */
    this.version(18).stores({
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
      settingTrash: '++id, &gid, projectId, deletedAt',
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

    /* v19：世界观「势力」维度并入势力库（B2-2）。
       同一实体以前能同时在两处维护，写久了必然对不上；这一版把维度行搬走，
       同名并进 stance，没有同名就建一条草稿。迁移是纯函数，单测里先钉死四种情况。
       整份重写——加表只追加，前面的一张都不能少。 */
    this.version(19)
      .stores({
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
        settingTrash: '++id, &gid, projectId, deletedAt',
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
      .upgrade(async (tx) => {
        const dims = (await tx.table('worldDims').toArray()) as {
          id?: number
          projectId: number
          dimension: string
          content: string
          revealVolume?: number | null
          order?: number
          createdAt?: number
        }[]
        if (!dims.some((d) => d.dimension === '势力')) return
        const facs = (await tx.table('factions').toArray()) as {
          id?: number
          projectId: number
          name: string
          stance?: string
          ideology?: string
          order?: number
        }[]
        const plan = planWorldDimMerge(dims, facs)
        for (const u of plan.updates) {
          await tx.table('factions').update(u.id, { stance: u.stance, updatedAt: Date.now() })
        }
        for (const c of plan.creates) {
          // 事务里的这张表不是 db.table() 的同一个实例，creating 钩子不保证跑到，
          // gid 在这里自己补，别把唯一索引留给运气
          await tx.table('factions').add({ ...c, gid: newGid() })
        }
        for (const id of plan.deletes) await tx.table('worldDims').delete(id)
      })

    /* v20：设定 → 正文引用索引 + 设定改动历史（B3-1 / B3-8）。
       索引是派生表：章节或设定一变就整本标脏、下次打开设定页重建，
       所以这里不需要 upgrade 迁移函数，建空表即可。
       历史表跟着设定行存快照，保留最近 20 版，回滚就是拿 before 写回去。 */
    this.version(20)
      .stores({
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
        settingTrash: '++id, &gid, projectId, deletedAt',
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
        settingRefs: '++id, projectId, [projectId+sourceTable], [projectId+sourceTable+sourceId], chapterId',
        settingHistory: '++id, projectId, [projectId+table+rowId], at',
      })

    /* v21：逐栏字段处置（处理清单第 7 节）。
       - terms 删 related / status / firstChapter：关联靠引用索引反查，状态与首现章由正文算。
         旧值不扔，拼进 note —— 作者填过的东西，升级后还看得见。
       - factions 删 members：成员从人物档案的「所属阵营」反查，两处都填必然对不上。
       - 新增可选字段（awakeningChapter / unitAliases / tolerance / tiers[].revealVolume）：
         老数据留 null，不写 upgrade 也不会坏，这里补成显式 null，省得各处判 undefined。 */
    this.version(21)
      .stores({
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
        settingTrash: '++id, &gid, projectId, deletedAt',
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
        settingRefs: '++id, projectId, [projectId+sourceTable], [projectId+sourceTable+sourceId], chapterId',
        settingHistory: '++id, projectId, [projectId+table+rowId], at',
      })
      .upgrade(async (tx) => {
        /* 名词表：三个字段的旧值搬进备注，再删字段 */
        await tx
          .table('terms')
          .toCollection()
          .modify((row: Record<string, unknown>) => {
            const legacy: string[] = []
            const related = String(row.related ?? '').trim()
            if (related) legacy.push(`关联（旧字段「关联人物 / 势力」）：${related}`)
            const status = String(row.status ?? '').trim()
            if (status) legacy.push(`状态（旧字段）：${status}；现在由正文引用自动判断`)
            const first = row.firstChapter
            if (typeof first === 'number') legacy.push(`首现章（旧字段）：第 ${first} 章；现在由正文索引算`)
            if (legacy.length) {
              const note = String(row.note ?? '').trim()
              row.note = [note, ...legacy].filter(Boolean).join('\n')
            }
            delete row.related
            delete row.status
            delete row.firstChapter
            if (row.revealVolume === undefined) row.revealVolume = null
          })

        /* 势力：成员文字搬进备注，成员名单改由人物档案反查 */
        await tx
          .table('factions')
          .toCollection()
          .modify((row: Record<string, unknown>) => {
            const members = String(row.members ?? '').trim()
            if (members) {
              const note = String(row.note ?? '').trim()
              row.note = [note, `成员（旧字段「成员」）：${members}`].filter(Boolean).join('\n')
            }
            delete row.members
          })

        /* 新字段补成显式 null / 空数组：读的地方不必再分 undefined 和 null */
        await tx
          .table('goldenFingers')
          .toCollection()
          .modify((row: Record<string, unknown>) => {
            if (row.awakeningChapter === undefined) row.awakeningChapter = null
          })
        await tx
          .table('numericFacts')
          .toCollection()
          .modify((row: Record<string, unknown>) => {
            if (!Array.isArray(row.unitAliases)) row.unitAliases = []
            if (row.tolerance === undefined) row.tolerance = null
          })
        await tx
          .table('powerSystems')
          .toCollection()
          .modify((row: Record<string, unknown>) => {
            const tiers = Array.isArray(row.tiers) ? (row.tiers as Record<string, unknown>[]) : []
            row.tiers = tiers.map((t) => ({ ...t, revealVolume: t.revealVolume ?? null }))
          })
      })


    /* v22：世界观不再有「势力」这个维度 —— 势力有自己的库和自己的关系图，
       同一件事在两栏各写一份，正文里就不知道该听谁。
       老库里那一条不直接删：作者可能在里面写了整段设定，先搬进回收站（7 天可恢复），
       让他能看见「这条去哪了」，而不是第二天发现少了一段。 */
    this.version(22)
      .stores({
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
        settingTrash: '++id, &gid, projectId, deletedAt',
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
        settingRefs: '++id, projectId, [projectId+sourceTable], [projectId+sourceTable+sourceId], chapterId',
        settingHistory: '++id, projectId, [projectId+table+rowId], at',
      })
      .upgrade(async (tx) => {
        const dead = (await tx.table('worldDims').toArray()) as Record<string, unknown>[]
        for (const row of dead) {
          if (String(row.dimension ?? '').trim() !== '势力') continue
          const id = row.id as number
          const snapshot = { ...row }
          delete snapshot.id
          await tx.table('settingTrash').add({
            projectId: row.projectId,
            table: 'worldDims',
            rowId: id,
            snapshot,
            label: '势力 · 世界观旧维度',
            deletedAt: Date.now(),
          })
          await tx.table('worldDims').delete(id)
        }
      })

    /* v23：只读分享（D2）与批注（D3）。
       两张表都是本机产物：分享快照是「某一刻的定稿」，批注是读者留在快照上的话。
       不进备份、不进同步 —— 复制到另一台机器，token 与服务端都不在那儿，链接是死的。 */
    this.version(23)
      .stores({
        shares: 'token, projectId, createdAt',
        shareNotes: '++id, token, [token+sectionId], at',
      })
      .upgrade(async () => {
        /* 纯新增表，没有要搬的数据 */
      })

    /* v24：卷加展示序 order，与对外卷号 index 解耦。
       老库行没有 order，upgrade 按 index 回填；读侧统一回退 index，不写 upgrade 也不会坏。
       整份重写——前面的一张都不能少。 */
    this.version(24)
      .stores({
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
        settingTrash: '++id, &gid, projectId, deletedAt',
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
        settingRefs: '++id, projectId, [projectId+sourceTable], [projectId+sourceTable+sourceId], chapterId',
        settingHistory: '++id, projectId, [projectId+table+rowId], at',
        shares: 'token, projectId, createdAt',
        shareNotes: '++id, token, [token+sectionId], at',
      })
      .upgrade(async (tx) => {
        let vols
        try {
          vols = tx.table('volumes')
        } catch {
          return
        }
        await vols
          .toCollection()
          .modify((row: Record<string, unknown>) => {
            if (typeof row.order !== 'number') {
              row.order = typeof row.index === 'number' ? row.index : 1
            }
          })
      })

    /* v25：卷扩展字段（出场人物 / 副线 / 状态 / 标签 / 备注 / 故事时间跨度）。
       新字段都不建索引；老库行在 upgrade 里补默认，读侧再用 ?? 兜底。
       stores 与 v24 逐表一致，一张都不能少。 */
    this.version(25)
      .stores({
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
        settingTrash: '++id, &gid, projectId, deletedAt',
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
        settingRefs: '++id, projectId, [projectId+sourceTable], [projectId+sourceTable+sourceId], chapterId',
        settingHistory: '++id, projectId, [projectId+table+rowId], at',
        shares: 'token, projectId, createdAt',
        shareNotes: '++id, token, [token+sectionId], at',
      })
      .upgrade(async (tx) => {
        let vols
        try {
          vols = tx.table('volumes')
        } catch {
          return
        }
        await vols
          .toCollection()
          .modify((row: Record<string, unknown>) => {
            if (!Array.isArray(row.characterIds)) row.characterIds = []
            if (typeof row.sideLines !== 'string') row.sideLines = ''
            if (typeof row.status !== 'string' || !row.status) row.status = '规划中'
            if (!Array.isArray(row.tags)) row.tags = []
            if (typeof row.note !== 'string') row.note = ''
            if (row.storyDayFrom == null) row.storyDayFrom = null
            if (row.storyDayTo == null) row.storyDayTo = null
          })
      })

    /* v26：章节扩展字段（标签 tags / 支线 sideLine / 视角 viewpoint）。
       新字段都不建索引；老库章行在 upgrade 里补默认，读侧再用 ?? 兜底。
       stores 与 v25 逐表一致，一张都不能少。 */
    this.version(26)
      .stores({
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
        settingTrash: '++id, &gid, projectId, deletedAt',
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
        settingRefs: '++id, projectId, [projectId+sourceTable], [projectId+sourceTable+sourceId], chapterId',
        settingHistory: '++id, projectId, [projectId+table+rowId], at',
        shares: 'token, projectId, createdAt',
        shareNotes: '++id, token, [token+sectionId], at',
      })
      .upgrade(async (tx) => {
        let chapters
        try {
          chapters = tx.table('chapters')
        } catch {
          return
        }
        await chapters
          .toCollection()
          .modify((row: Record<string, unknown>) => {
            if (!Array.isArray(row.tags)) row.tags = []
            if (typeof row.sideLine !== 'string') row.sideLine = ''
            if (typeof row.viewpoint !== 'string') row.viewpoint = ''
          })
      })

    /* v27：同步账本。纯新增一张本机表，不进备份 / 同步 / gid 体系；
       stores 与 v26 逐表一致，一张都不能少，末尾加 syncLedger。 */
    this.version(27)
      .stores({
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
        settingTrash: '++id, &gid, projectId, deletedAt',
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
        settingRefs: '++id, projectId, [projectId+sourceTable], [projectId+sourceTable+sourceId], chapterId',
        settingHistory: '++id, projectId, [projectId+table+rowId], at',
        shares: 'token, projectId, createdAt',
        shareNotes: '++id, token, [token+sectionId], at',
        syncLedger: '++id, at, projectId, kind',
      })
      .upgrade(async () => {
        /* 纯新增表，没有要搬的数据 */
      })
    /* v28：选题四环 / 扫榜 / 避雷。纯新增一张本机表，不进 gid 与同步体系；
       stores 与 v27 逐表一致，一张都不能少，末尾加 topicBoards。 */
    this.version(28)
      .stores({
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
        settingTrash: '++id, &gid, projectId, deletedAt',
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
        settingRefs: '++id, projectId, [projectId+sourceTable], [projectId+sourceTable+sourceId], chapterId',
        settingHistory: '++id, projectId, [projectId+table+rowId], at',
        shares: 'token, projectId, createdAt',
        shareNotes: '++id, token, [token+sectionId], at',
        syncLedger: '++id, at, projectId, kind',
        topicBoards: 'projectId, updatedAt',
      })
      .upgrade(async () => {
        /* 纯新增表，没有要搬的数据 */
      })

    /* v29：名次快照。纯新增一张本机表（不进 gid / 同步 / 备份）；
       stores 与 v28 逐表一致，一张都不能少，末尾加 benchmarkSnapshots。 */
    this.version(29)
      .stores({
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
        settingTrash: '++id, &gid, projectId, deletedAt',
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
        settingRefs: '++id, projectId, [projectId+sourceTable], [projectId+sourceTable+sourceId], chapterId',
        settingHistory: '++id, projectId, [projectId+table+rowId], at',
        shares: 'token, projectId, createdAt',
        shareNotes: '++id, token, [token+sectionId], at',
        syncLedger: '++id, at, projectId, kind',
        topicBoards: 'projectId, updatedAt',
        benchmarkSnapshots: '++id, projectId, date, [projectId+sourceBookId+date]',
      })
      .upgrade(async () => {
        /* 纯新增表，没有要搬的数据 */
      })

    /* 新建行自动打 gid：24 张表的写入口太多，逐个改调用点既啰嗦又容易漏，
       统一在 Dexie 的 creating 钩子上兜住。已有 gid 的不动。 */
    for (const name of GID_TABLES) {
      this.table(name).hook('creating', (_pk, obj) => {
        const row = obj as { gid?: string }
        if (!row.gid) row.gid = newGid()
      })
    }

    /* 章节一变就把投影标脏：只写 localStorage 的 stamp + 内存里的章 id，不碰 IndexedDB，
       避免在 chapters 的写事务里再开一个 chapterMeta 事务。
       带上 chapterId 之后，脏时只需重算被改的那几章，不再整本重扫（百万字库的关键）。 */
    this.table('chapters').hook('creating', (pk, obj) => {
      markChapterMetaDirty((obj as { projectId?: ID }).projectId, Number(pk))
    })
    this.table('chapters').hook('updating', (mods, pk, obj) => {
      const pid = (mods as { projectId?: ID }).projectId ?? (obj as { projectId?: ID }).projectId
      markChapterMetaDirty(pid, Number(pk))
    })
    this.table('chapters').hook('deleting', (pk, obj) => {
      markChapterMetaDirty((obj as { projectId?: ID }).projectId, Number(pk))
    })

    /* 引用索引跟着一起标脏：章节改了、设定改名了，索引都过期。
       读取方（设定页）看到标记就整本重建，不在这里同步跑扫描。 */
    /* 章节：带上章 id，脏时只重算被改的那几章（百万字级整本重扫会把主线程冻住）。
       设定表：改名/删除影响全书每一章，只能整本重建，所以不传章 id。 */
    const markChapterSide = this.table('chapters')
    markChapterSide.hook('creating', (pk, obj) => {
      markRefsDirty((obj as { projectId?: ID }).projectId, Number(pk))
    })
    markChapterSide.hook('updating', (mods, pk, obj) => {
      const pid = (mods as { projectId?: ID }).projectId ?? (obj as { projectId?: ID }).projectId
      markRefsDirty(pid, Number(pk))
    })
    markChapterSide.hook('deleting', (pk, obj) => {
      markRefsDirty((obj as { projectId?: ID }).projectId, Number(pk))
    })

    for (const t of ['terms', 'factions', 'goldenFingers', 'characters', 'numericFacts']) {
      const table = this.table(t)
      table.hook('creating', (_pk, obj) => {
        markRefsDirty((obj as { projectId?: ID }).projectId)
      })
      table.hook('updating', (mods, _pk, obj) => {
        const pid = (mods as { projectId?: ID }).projectId ?? (obj as { projectId?: ID }).projectId
        markRefsDirty(pid)
      })
      table.hook('deleting', (_pk, obj) => {
        markRefsDirty((obj as { projectId?: ID }).projectId)
      })
    }
  }
}

export const db = new NovelDB()

export const now = () => Date.now()

/* 投影脏标记：localStorage 里放一个「版本 stamp」，内存里记「哪几章被改过」。
   - 同一窗口连续打字：只 bulkGet 改动的那一两章重算，不再把全书正文读一遍；
   - 别的窗口改的 / 刷新后残留的标记：拿不到具体 id，退回全量重建（一次）。
   重建开始时记下 stamp，结束时 stamp 没变才清掉；期间又写了章，标记还在，下次查询会再算。 */
const CM_DIRTY = 'nf:cm-dirty:'

export type ChapterMetaDirtyState = { token: string; ids: number[] | null }

const cmDirtyMem = new Map<string, { token: string; ids: Set<number> | null }>()

/** 目录投影的变更订阅：liveQuery 只看 chapterMeta，正文改了它感知不到，用这里补一刀 */
type CmDirtyListener = (projectId: number) => void
const cmListeners = new Set<CmDirtyListener>()

export function onChapterMetaDirty(fn: CmDirtyListener): () => void {
  cmListeners.add(fn)
  return () => {
    cmListeners.delete(fn)
  }
}

const newStamp = () => `${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 7)}`

export function markChapterMetaDirty(projectId: ID | undefined, chapterId?: number): void {
  if (projectId == null) return
  const k = String(projectId)
  const token = newStamp()
  const id = Number(chapterId)
  const cur = cmDirtyMem.get(k)
  let ids: Set<number> | null
  if (!Number.isFinite(id) || id <= 0) ids = null
  else if (cur && cur.ids === null) ids = null
  else {
    ids = cur?.ids ? new Set(cur.ids) : new Set<number>()
    ids.add(id)
  }
  cmDirtyMem.set(k, { token, ids })
  try {
    localStorage.setItem(CM_DIRTY + projectId, token)
  } catch {
    /* 隐私模式写不了 localStorage：内存里还有 ids，本窗口仍能走增量 */
  }
  const pid = Number(projectId)
  for (const fn of cmListeners) {
    try {
      fn(pid)
    } catch {
      /* 订阅方出错不能影响落库 */
    }
  }
}

/** 读当前脏状态（不清）：null = 干净；ids === null = 有改动但不知道是哪几章 */
export function chapterMetaDirtyState(projectId: ID): ChapterMetaDirtyState | null {
  const k = String(projectId)
  let token: string | null = null
  try {
    token = localStorage.getItem(CM_DIRTY + projectId)
  } catch {
    token = cmDirtyMem.has(k) ? 'mem' : null
  }
  if (token === null) {
    cmDirtyMem.delete(k)
    return null
  }
  const mem = cmDirtyMem.get(k)
  if (mem && mem.token === token) return { token, ids: mem.ids === null ? null : [...mem.ids] }
  return { token, ids: null }
}

/** 兼容旧调用：只问「有没有脏」 */
export function chapterMetaDirtyToken(projectId: ID): string | null {
  return chapterMetaDirtyState(projectId)?.token ?? null
}

export function clearChapterMetaDirty(projectId: ID, token: string | null): void {
  if (!token) return
  try {
    if (localStorage.getItem(CM_DIRTY + projectId) === token) {
      localStorage.removeItem(CM_DIRTY + projectId)
      cmDirtyMem.delete(String(projectId))
    }
  } catch {
    /* 清不掉就保留脏标记，最多多重建一次 */
  }
}

/* 引用索引的脏标记：和 chapterMeta 同一套「读时重建 + token 守卫」，只是键分开。
   - 改正文：记下章 id → 只重算那几章
   - 改设定（改名/删除/新增）：影响全书每一章 → ids 记 null，整本重建
   隐私模式写不了 localStorage 时退回内存，退路是「每次打开设定页重建一次」。 */
const REF_DIRTY = 'nf:refs-dirty:'

export type RefsDirtyState = { token: string; ids: number[] | null }

const refDirtyMem = new Map<string, { token: string; ids: Set<number> | null }>()

export function markRefsDirty(projectId: ID | undefined, chapterId?: number): void {
  if (projectId == null) return
  const k = String(projectId)
  const token = newStamp()
  const id = Number(chapterId)
  const cur = refDirtyMem.get(k)
  let ids: Set<number> | null
  if (!Number.isFinite(id) || id <= 0) ids = null
  else if (cur && cur.ids === null) ids = null
  else {
    ids = cur?.ids ? new Set(cur.ids) : new Set<number>()
    ids.add(id)
  }
  refDirtyMem.set(k, { token, ids })
  try {
    localStorage.setItem(REF_DIRTY + projectId, token)
  } catch {
    /* 隐私模式：内存里还有 ids，本窗口仍能走增量 */
  }
}

/** 读当前脏状态（不清）：null = 干净；ids === null = 有改动但不知道是哪几章 */
export function refsDirtyState(projectId: ID): RefsDirtyState | null {
  const k = String(projectId)
  let token: string | null = null
  try {
    token = localStorage.getItem(REF_DIRTY + projectId)
  } catch {
    token = refDirtyMem.has(k) ? 'mem' : null
  }
  if (token === null) {
    refDirtyMem.delete(k)
    return null
  }
  const mem = refDirtyMem.get(k)
  if (mem && mem.token === token) return { token, ids: mem.ids === null ? null : [...mem.ids] }
  // 别的窗口写的 / 刷新后残留：拿不到具体章 id，只能整本
  return { token, ids: null }
}

export function refsDirty(projectId: ID): boolean {
  return refsDirtyState(projectId) !== null
}

/** 清脏标记：带 token 时只清「自己这一版」，期间又写了章就留着下次再算 */
export function clearRefsDirty(projectId: ID, token?: string): void {
  const k = String(projectId)
  if (token) {
    try {
      if (localStorage.getItem(REF_DIRTY + projectId) !== token) return
    } catch {
      const mem = refDirtyMem.get(k)
      if (!mem || mem.token !== token) return
    }
  }
  try {
    localStorage.removeItem(REF_DIRTY + projectId)
  } catch {
    /* 清不掉就保留脏标记，最多多重建一次 */
  }
  refDirtyMem.delete(k)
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



