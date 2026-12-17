import { db, now } from './db'
import type { BenchmarkRow, ChapterRow, CharacterRow, Project, RelationRow } from './types'

/**
 * 示例数据：一本书的 M1+M2 全链路，用来跑验收。
 * 刻意留了一个「从未出场」的对照组人物，报警页应该有黄色提示。
 */
export async function seedDemo(): Promise<number> {
  const t = now()

  const project: Project = {
    title: '我在规则怪谈里当物业',
    genreGroup: '都市',
    subGenres: ['都市异能', '灵气复苏'],
    tags: ['规则怪谈', '系统', '群像', '无CP'],
    pitch:
      '一个被业主投诉到想辞职的夜班物业，靠一张只能看见未来 24 小时「报修单」的值班表，在整栋楼都变成怪谈的夜里活下去，还要把业主满意度做到 4.9。',
    channel: '男频免费',
    targetWords: 1200000,
    chapterWords: 2000,
    dailyWords: 6000,
    stockWords: 100000,
    startDate: '2026-12-01',
    restDays: 1,
    opening: '系统激活',
    verdict: 'pivot',
    verdictNote: '窗口期还在（90 天跑出 4 本），但前 50 里已经 18 本同题材，纯「物业 + 怪谈」没有差异。改成「物业 + 业主满意度 KPI」才是我能写的那本。',
    alternatives: [
      '把爽点从打脸换成「服务评分」：每救一个业主涨零点一分，掉到 4.5 以下就会被规则清退',
      '把主视角的敌人换成业委会：活人比怪谈更难缠，怪谈只是他们清人的工具',
      '把升级线换成「接管更多楼栋」：从一栋到整个片区，规模本身就是压力',
    ],
    createdAt: t,
    updatedAt: t,
  }
  const projectId = (await db.projects.add(project)) as number

  const base = { projectId, createdAt: t, updatedAt: t }

  await db.worldDims.bulkAdd([
    { ...base, dimension: '地理', content: '望江公寓 7 栋、地下四层停车场、24 小时便利店；小区外是照常运转的城市。', revealVolume: 1, order: 1 },
    { ...base, dimension: '历史', content: '七年前 721 户灭门案，是整栋楼变成怪谈的起点；公司当年封了这份档案。', revealVolume: 2, order: 2 },
    { ...base, dimension: '规则', content: '报修单必应：接单后 24 小时内必须到场处理，否则值守人替代事件受害者。', revealVolume: 1, order: 3 },
    { ...base, dimension: '经济', content: '物业费 2.8 元/平，夜班补贴 300 元一晚；一张「免单券」在黑市能换三个月寿命。', revealVolume: 1, order: 4 },
    { ...base, dimension: '日常质感', content: '夜里十一点交接班、泡面味、监控室的红灯、走廊声控灯。', revealVolume: 1, order: 5 },
  ])

  await db.goldenFingers.add({
    ...base,
    name: '夜班表',
    ability: '每晚 23:00，能在值班表上看到未来 24 小时内本小区会发生的「报修单」，即怪谈事件预告。',
    boundary: '只能看到标题、地点、时间；看不到解法；只能看到与物业管辖范围相关的事件。',
    cost: '每查看一次，本人即被登记为该事件的第一责任人，不可撤销。',
    growthPath: '单条预告 → 同时三条 → 可抹掉一条 → 可改写一条（代价翻倍）。',
    failCondition: '白天（06:00–22:59）使用无效；离开小区边界即全部消失。',
    counter: '对手可以伪造报修单，让主角主动撞进陷阱；也能抢先接单把责任转移。',
    revealVolume: 1,
    awakeningChapter: 1,
  })

  const heroId = (await db.characters.add({
    ...base,
    name: '陈默',
    aliases: ['小陈', '陈师傅'],
    role: '主角',
    want: '干完这个月拿到工资走人，顺便查清姐姐在 721 户失踪的真相。',
    obstacle: '报修单让他没法下班，而且每一单都在把他往 721 户推。',
    relationCurve: '卷一想跑 → 卷二不得不接 → 卷三主动改单',
    firstChapter: 1,
  } as CharacterRow)) as number

  const rivalId = (await db.characters.add({
    ...base,
    name: '陆青',
    aliases: ['陆经理'],
    role: '主要对手',
    want: '把整栋楼的报修单收归自己，用规则做长期生意。',
    obstacle: '主角手里的原始值班表是唯一能改单的东西。',
    relationCurve: '卷一看不起 → 卷二拉拢 → 卷三撕破脸',
    firstChapter: 4,
  } as CharacterRow)) as number

  const mentorId = (await db.characters.add({
    ...base,
    name: '老周',
    aliases: ['周师傅'],
    role: '对照组',
    want: '安稳干到退休，绝不越界。',
    obstacle: '他当年也拿过夜班表，选择了不接单。',
    relationCurve: '神秘前辈 → 反面教材 → 关键证词',
    firstChapter: null,
  } as CharacterRow)) as number

  // 谱系图素材：主角—对手—前辈三条边，够看出关系结构
  await db.relations.bulkAdd([
    {
      ...base,
      fromId: heroId,
      toId: rivalId,
      type: '对立',
      sinceChapter: 4,
      note: '抢同一张夜班表',
    },
    {
      ...base,
      fromId: heroId,
      toId: mentorId,
      type: '师徒',
      sinceChapter: 2,
      note: '老周教过他怎么交接',
    },
    {
      ...base,
      fromId: rivalId,
      toId: mentorId,
      type: '上下级',
      sinceChapter: 4,
      note: '老周归陆青管',
    },
  ] as RelationRow[])

  await db.powerSystems.put({
    projectId,
    tiers: [
      { name: '见习值守', mark: '看得见报修单', condition: '连值 7 个夜班', revealVolume: 1 },
      { name: '值守人', mark: '可主动接单', condition: '独立处理 3 单', revealVolume: 1 },
      { name: '代班人', mark: '可转嫁一单责任', condition: '在事件中保住 10 名业主', revealVolume: 2 },
      { name: '夜班主管', mark: '可改写一单', condition: '揭开 721 户真相', revealVolume: 3 },
    ],
    advance: '处理事件数量 + 业主存活率，不靠打斗',
    jumpRule: '可越级接单，但失败即由本人顶替受害者，无第二次机会',
    ceiling: '夜班主管，全书只有前任主管达到过',
    relation: '夜班表是体系内的加速器：别人靠熬年头，他靠预告抢单',
    updatedAt: t,
  })

  await db.terms.bulkAdd([
    { ...base, name: '报修单', type: '物品', definition: '值班表上自动生成的事件预告，接单即生效' },
    { ...base, name: '721 户', type: '地名', definition: '七年前灭门案现场，现被封存' },
    { ...base, name: '顶替', type: '称谓', definition: '值守人未按时处理事件时，替代受害者进入事件' },
    { ...base, name: '免单券', type: '物品', definition: '可抵消一次接单责任的黑市凭证' },
  ])

  await db.volumes.bulkAdd([
    {
      ...base,
      index: 1,
      order: 1,
      title: '卷一 夜班表',
      goal: '主角从想辞职到不得不接单，摸清报修单规则',
      conflict: '陈默 vs 异常事件 + 陆青的第一次试探',
      climax: '第 10 章拒绝接单，规则反噬到他自己身上',
      hook: '报修单上出现了「721 户 · 陈默」',
    },
    {
      ...base,
      index: 2,
      order: 2,
      title: '卷二 721 户',
      goal: '查清姐姐失踪与七年前灭门案',
      conflict: '陈默 vs 物业公司高层',
      climax: '改写第一张单，代价是失去一个亲人',
      hook: '老周交出当年的原始值班表',
    },
  ])

  const chapters: Array<Omit<ChapterRow, 'id' | 'projectId' | 'createdAt' | 'updatedAt'>> = [
    {
      index: 1,
      title: '报修单上的名字',
      goal: '确立规则与主角处境',
      conflict: '陈默 vs 第一张报修单',
      hookType: '危机',
      pleasureType: '揭秘',
      characterIds: [heroId],
      wordTarget: 2000,
      content:
        '二十三点整，走廊的声控灯一盏一盏亮到尽头。陈默把泡面推到一边，值班表上浮出一行字：721 户，二十三时零一分，水管爆裂。\n小陈这个称呼是业主叫惯的，陈师傅是公司叫的，反正谁喊他都得接单。',
      status: 'draft',
      storyDay: 1,
    },
    {
      index: 2,
      title: '721 户没有人',
      goal: '抛出核心谜团',
      conflict: '陈默 vs 物业经理',
      hookType: '悬念',
      pleasureType: '揭秘',
      characterIds: [heroId],
      wordTarget: 2000,
      content:
        '他记得很清楚，整个小区一共八栋楼，可报修单上的地址写的是 721 户 —— 七号楼从来没有 721 这个门牌。',
      status: 'draft',
      storyDay: 2,
    },
    {
      index: 3,
      title: '电梯停在负四层',
      goal: '第一次靠规则自救',
      conflict: '陈默 vs 电梯',
      hookType: '危机',
      pleasureType: '升级',
      characterIds: [heroId],
      wordTarget: 2000,
      content: '白天他在值班室试过一次，表上什么都没有。天一亮，那些字就像被人擦掉一样。',
      status: 'draft',
      storyDay: 3,
    },
    { index: 4, title: '伪造的单子', goal: '引出主要对手', conflict: '陈默 vs 陆青', hookType: '反转', pleasureType: '打脸', characterIds: [heroId, rivalId], wordTarget: 2000, content: '', status: 'draft', storyDay: 4 },
    { index: 5, title: '二十三点零一分', goal: '金手指代价显形', conflict: '陈默 vs 自己的登记', hookType: '新信息', pleasureType: '获得', characterIds: [heroId, rivalId], wordTarget: 2000, content: '', status: 'draft', storyDay: 6 },
    { index: 6, title: '三号楼的白事', goal: '支线推进，立配角', conflict: '业主 vs 物业', hookType: '悬念', pleasureType: '情感', characterIds: [heroId], wordTarget: 2000, content: '', status: 'draft', storyDay: 5 },
    { index: 7, title: '我们这行没有下班', goal: '展示行业生态', conflict: '陈默 vs 老物业', hookType: '承诺', pleasureType: '经营', characterIds: [heroId, rivalId], wordTarget: 2000, content: '', status: 'draft', storyDay: 7 },
    { index: 8, title: '陆青的第一次试探', goal: '对手升级', conflict: '陈默 vs 陆青', hookType: '反转', pleasureType: '反转', characterIds: [heroId, rivalId], wordTarget: 2000, content: '', status: 'draft', storyDay: 8 },
    { index: 9, title: '报修单写了我的名字', goal: '中期大转折', conflict: '陈默 vs 规则本身', hookType: '危机', pleasureType: '揭秘', characterIds: [heroId, rivalId], wordTarget: 2000, content: '', status: 'draft', storyDay: 9 },
    { index: 10, title: '我不接这单', goal: '卷末高潮：拒绝即违规', conflict: '陈默 vs 夜班表', hookType: '承诺', pleasureType: '打脸', characterIds: [heroId, rivalId], wordTarget: 2000, content: '', status: 'draft', storyDay: 10 },
  ]

  await db.chapters.bulkAdd(chapters.map((c) => ({ ...c, ...base })))

  // 示例数据里刻意埋了 4 处错误，用来验收 M3 的四类校验
  await db.constraints.bulkAdd([
    {
      ...base,
      label: '白天使用无效',
      abilityKeyword: '表|报修单',
      forbidKeyword: '白天|正午',
      note: '来自金手指失效条件：白天（06:00–22:59）使用无效。若是故意破例，标忽略即可。',
      enabled: true,
    },
  ])

  await db.numericFacts.bulkAdd([
    { ...base, name: '小区', value: 7, unit: '栋', unitAliases: ['幢'], tolerance: null, note: '全书固定 7 栋楼' },
    { ...base, name: '物业费', value: 2.8, unit: '元', unitAliases: ['块'], tolerance: 0, note: '2.8 元/平，别写成 2.5' },
  ])

  await db.foreshadows.bulkAdd([
    { ...base, plantChapter: 1, content: '值班表角落的 721 户划痕', planChapter: 9, resolved: false },
    { ...base, plantChapter: 3, content: '负四层停着一辆没挂牌的车', planChapter: 15, resolved: false },
    { ...base, plantChapter: 4, content: '陆青口袋里同款的值班表', planChapter: 8, resolved: true },
  ])

  /* M4：题材信号 / 对标表 / 读者画像 */
  await db.signals.add({
    ...base,
    sampleDate: '2026-11-30',
    sameGenreInTop50: 18,
    topAvgWords: 120,
    newInRank90d: 4,
    note: '前 50 同题材 18 本；90 天内 4 本新书进榜，窗口还在。',
  })

  const benchmarks: Array<Omit<BenchmarkRow, 'id' | 'projectId' | 'createdAt' | 'updatedAt'>> = [
    { title: '夜班保安异闻录', author: '老猫', words: 180, status: '连载', favorites: 420000, firstOrder: 4200, dailyWords: 6000, chapterWords: 2000, rating: 8.6, tags: ['规则怪谈', '系统', '群像'], blurb: '夜班保安靠一本值班日志躲过每晚的怪谈。', opening: '系统激活', pitchClash: true },
    { title: '我在小区当值', author: '三点水', words: 152, status: '连载', favorites: 310000, firstOrder: 3100, dailyWords: 6000, chapterWords: 2100, rating: 8.2, tags: ['规则怪谈', '系统'], blurb: '物业经理每天处理一张不能拒的报修单。', opening: '系统激活', pitchClash: true },
    { title: '七号楼没有四层', author: '南山', words: 96, status: '连载', favorites: 250000, firstOrder: 2400, dailyWords: 5000, chapterWords: 2000, rating: 8.0, tags: ['规则怪谈', '群像'], blurb: '新搬来的租客发现整栋楼少了一层。', opening: '搬家入住', pitchClash: false },
    { title: '监控室的红灯', author: '白夜', words: 210, status: '连载', favorites: 190000, firstOrder: 1800, dailyWords: 6000, chapterWords: 2200, rating: 7.8, tags: ['规则怪谈', '系统', '无CP'], blurb: '监控员能在屏幕里看见十分钟后的自己。', opening: '灵异事件', pitchClash: false },
    { title: '业主名单', author: '陈四', words: 130, status: '连载', favorites: 160000, firstOrder: 1500, dailyWords: 5000, chapterWords: 2000, rating: 7.6, tags: ['规则怪谈'], blurb: '名单上每划掉一个名字，楼里就少一个人。', opening: '灵异事件', pitchClash: false },
    { title: '我在怪谈里送外卖', author: '风起', words: 168, status: '连载', favorites: 140000, firstOrder: 1200, dailyWords: 6000, chapterWords: 2000, rating: 7.9, tags: ['规则怪谈', '系统'], blurb: '外卖员接到的每一单，地址都在不存在的楼层。', opening: '系统激活', pitchClash: false },
    { title: '夜巡', author: '无名', words: 88, status: '连载', favorites: 98000, firstOrder: 900, dailyWords: 4000, chapterWords: 2000, rating: 7.2, tags: ['规则怪谈', '群像'], blurb: '四个夜巡员，每晚只能回来三个。', opening: '队友背刺', pitchClash: false },
    { title: '这栋楼不干净', author: '孙九', words: 76, status: '连载', favorites: 72000, firstOrder: 700, dailyWords: 4000, chapterWords: 1900, rating: 7.0, tags: ['规则怪谈'], blurb: '验房师发现这栋楼的户型图上多了一间。', opening: '搬家入住', pitchClash: false },
    { title: '前台小姐', author: '阿棠', words: 105, status: '连载', favorites: 58000, firstOrder: 520, dailyWords: 4000, chapterWords: 2000, rating: 6.9, tags: ['规则怪谈', '群像'], blurb: '酒店前台记住每一位客人的退房时间。', opening: '灵异事件', pitchClash: false },
    { title: '守夜人手册', author: '老K', words: 64, status: '连载', favorites: 41000, firstOrder: 380, dailyWords: 3000, chapterWords: 1800, rating: 6.5, tags: ['规则怪谈'], blurb: '手册第一页写着：不要相信第二页。', opening: '系统激活', pitchClash: true },
    { title: '物业日记', author: '小满', words: 32, status: '断更', favorites: 12000, firstOrder: 240, dailyWords: 2000, chapterWords: 1800, rating: 6.0, tags: ['规则怪谈'], blurb: '物业日记写到第 41 天停了。', opening: '失业', pitchClash: false },
    { title: '八栋楼', author: '青石', words: 46, status: '断更', favorites: 8000, firstOrder: 0, dailyWords: 0, chapterWords: 0, rating: 5.8, tags: ['规则怪谈', '群像'], blurb: '八栋楼，只有七栋有人住。', opening: '搬家入住', pitchClash: false },
  ]
  await db.benchmarks.bulkAdd(benchmarks.map((b) => ({ ...b, ...base })))

  await db.readers.put({
    projectId,
    malePct: 82,
    ageRange: '22–32 岁',
    scene: '地铁通勤，一次 20 分钟',
    payHabit: '免费站为主，能接受看广告，偶尔按章付费',
    pitfalls: ['主角窝囊超过3章', '感情线抢主线', '反派降智', '金手指无代价'],
    note: '要快节奏打脸，但更吃「规则感」——规则讲清楚比爽点更重要。',
    updatedAt: t,
  })

  /* M5：追读曲线（第 6 章埋了一个断崖）+ 7 天更新台账（12-02 断更） */
  const reads = [1240, 1180, 1130, 1090, 1150, 620, 640, 610, 590, 560]
  await db.retention.bulkAdd(
    reads.map((r, i) => ({
      ...base,
      chapterNo: i + 1,
      reads: r,
      note: i === 5 ? '换到负四层新地图，前一章钩子没接住' : '',
    })),
  )

  const daily = [
    { date: '2026-11-29', words: 6000, reads: 1240, favorites: 66, income: 18.4 },
    { date: '2026-11-30', words: 5800, reads: 1250, favorites: 58, income: 17.9 },
    { date: '2026-12-01', words: 4200, reads: 1180, favorites: 41, income: 15.2 },
    { date: '2026-12-02', words: 0, reads: 1160, favorites: 12, income: 9.6 },
    { date: '2026-12-03', words: 5200, reads: 1210, favorites: 34, income: 14.1 },
    { date: '2026-12-04', words: 5600, reads: 1190, favorites: 39, income: 15.8 },
    { date: '2026-12-05', words: 3800, reads: 1150, favorites: 28, income: 13.3 },
  ]
  await db.opsDaily.bulkAdd(daily.map((d) => ({ ...d, ...base, note: d.words === 0 ? '请假一天' : '' })))

  /* M6：创作方向 */
  await db.direction.put({
    projectId,
    pov: '第三人称限知',
    structure: '单线推进',
    tone: '悬疑压迫',
    style: '白描快节奏',
    mainPleasure: '揭秘',
    mainHook: '危机',
    likeWhat: '规则怪谈流的夜班日常',
    different: '主角靠业主满意度 KPI 活命，不是靠打怪升级',
    oneLine: '',
    discipline: ['不写超过 300 字的规则说明段', '不让主角连续两章被动挨打', '不靠反派降智制造爽点'],
    note: '规则要讲清楚，但每次只讲一条，剩下的让读者自己推。',
    updatedAt: t,
  })

  return projectId
}
