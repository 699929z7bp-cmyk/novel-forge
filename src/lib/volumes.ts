import type { ChapterRow, ID, VolumeRow } from '../db/types'
import { countWords } from './rules'

/**
 * 卷字量与兜底口径：页面文案、体检规则、建卷估算同源派生，
 * 不再各写一套「20 万 / 15–30 万 / 8–40 万」互相打架的数。
 * 后续要按题材 / 频道给默认区间，只改这一处。
 */
export const VOLUME_WORDS = {
  /** 章均字数填 0 时的兜底值 */
  fallbackChapterWords: 2000,
  /** 全书目标字数填 0 时的兜底值（仅用于建卷数估算，不写进体检结论） */
  fallbackTargetWords: 600000,
  /** 建卷时按每卷多少字估卷数 */
  wordsPerVolume: 200000,
  /** 单卷理想字数下限（页面文案 / 模板参照） */
  idealMin: 150000,
  /** 单卷理想字数上限（页面文案 / 模板参照） */
  idealMax: 300000,
  /** 体检可接受的单卷薄底（字） */
  lintMin: 80000,
  /** 体检可接受的单卷厚顶（字） */
  lintMax: 400000,
  /** 分卷合计偏离目标多少比例以上报黄 */
  totalDeviation: 0.3,
} as const

/** 章均字数兜底：填 0 或负数时按兜底值算；fallback 可被写作偏好覆写 */
export function chapterWordsFallback(chapterWords: number, fallback: number = VOLUME_WORDS.fallbackChapterWords): number {
  return chapterWords > 0 ? chapterWords : fallback
}

/** 单卷规划字数：合法区间章数 × 章均字数（兜底口径）；无合法区间返回 0 */
export function plannedVolumeWords(
  v: Pick<VolumeRow, 'fromChapter' | 'toChapter'>,
  chapterWords: number,
  fallback?: number,
): number {
  const r = chapterRange(v)
  if (!r) return 0
  return (r.to - r.from + 1) * chapterWordsFallback(chapterWords, fallback)
}

/** 卷内已写正文字数：合法区间内各章正文非空白字符合计（与全书看板同口径） */
export function volumeWrittenWords(
  v: Pick<VolumeRow, 'fromChapter' | 'toChapter'>,
  chapters: ChapterRow[],
): number {
  const r = chapterRange(v)
  if (!r) return 0
  return chapters
    .filter((c) => c.index >= r.from && c.index <= r.to)
    .reduce((sum, c) => sum + countWords(c.content), 0)
}

export interface VolumeProgress {
  /** 已写正文字数 */
  written: number
  /** 规划字数（区间章数 × 章均字数，兜底） */
  planned: number
  /** 完成度 0–100；规划为 0 时记 0 */
  pct: number
}

/** 卷级完成度：已写 / 规划；超额不超过 100% 展示 */
export function volumeProgress(
  v: Pick<VolumeRow, 'fromChapter' | 'toChapter'>,
  chapters: ChapterRow[],
  chapterWords: number,
  fallback?: number,
): VolumeProgress {
  const written = volumeWrittenWords(v, chapters)
  const planned = plannedVolumeWords(v, chapterWords, fallback)
  const pct = planned > 0 ? Math.min(100, Math.round((written / planned) * 100)) : 0
  return { written, planned, pct }
}

/**
 * 章号区间归一：只有「从 1 起的整数、起始不晚于结束」才是合法闭区间；
 * 其余（空、负数、0、小数、非数字、反向区间）一律返回 null —— 不认领任何章。
 */
export function chapterRange(
  v: Pick<VolumeRow, 'fromChapter' | 'toChapter'>,
): { from: number; to: number } | null {
  if (v.fromChapter == null || v.toChapter == null) return null
  const from = Number(v.fromChapter)
  const to = Number(v.toChapter)
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null
  if (!Number.isInteger(from) || !Number.isInteger(to)) return null
  if (from < 1 || to < 1 || from > to) return null
  return { from, to }
}

export type VolumeRangeReason = 'empty' | 'partial' | 'bad' | 'reverse' | 'ok'

export interface NormalizedVolume {
  volume: VolumeRow
  range: { from: number; to: number } | null
  reason: VolumeRangeReason
}

/**
 * 区间归一分类：页面体检与导出预检共用这一套口径，不各写一份。
 * ok = 合法闭区间；partial = 只填一端；bad = 非整数 / 非有限 / 章号 <1；reverse = 起始晚于结束。
 */
export function normalizeVolumes(volumes: VolumeRow[]): NormalizedVolume[] {
  return volumes.map((volume) => {
    const hasAny = volume.fromChapter != null || volume.toChapter != null
    const both = volume.fromChapter != null && volume.toChapter != null
    if (!hasAny) return { volume, range: null, reason: 'empty' as const }
    if (!both) return { volume, range: null, reason: 'partial' as const }
    const from = Number(volume.fromChapter)
    const to = Number(volume.toChapter)
    const finiteInt =
      Number.isFinite(from) && Number.isFinite(to) && Number.isInteger(from) && Number.isInteger(to)
    if (!finiteInt || from < 1 || to < 1) return { volume, range: null, reason: 'bad' as const }
    if (from > to) return { volume, range: null, reason: 'reverse' as const }
    return { volume, range: { from, to }, reason: 'ok' as const }
  })
}

/** 合法区间两两重叠（首尾相接不算重叠）；返回有重叠的卷对 */
export function overlappingPairs(
  norm: NormalizedVolume[],
): Array<[NormalizedVolume, NormalizedVolume]> {
  const ok = norm.filter(
    (n): n is NormalizedVolume & { range: { from: number; to: number } } => n.range != null,
  )
  const pairs: Array<[NormalizedVolume, NormalizedVolume]> = []
  for (let i = 0; i < ok.length; i++) {
    for (let j = i + 1; j < ok.length; j++) {
      const a = ok[i].range!
      const b = ok[j].range!
      if (a.from <= b.to && b.from <= a.to) pairs.push([ok[i], ok[j]])
    }
  }
  return pairs
}

/** 重复卷号：index 相同的卷，每组 ≥2 */
export function duplicateIndexes(volumes: VolumeRow[]): VolumeRow[][] {
  const by = new Map<number, VolumeRow[]>()
  for (const v of volumes) {
    const arr = by.get(v.index) ?? []
    arr.push(v)
    by.set(v.index, arr)
  }
  return [...by.values()].filter((g) => g.length >= 2)
}

/** 卷号跳号：1..最大卷号之间缺的号 */
export function missingIndexes(volumes: VolumeRow[]): number[] {
  if (!volumes.length) return []
  const present = new Set(volumes.map((v) => v.index))
  const max = Math.max(...volumes.map((v) => v.index))
  const out: number[] = []
  for (let i = 1; i <= max; i++) if (!present.has(i)) out.push(i)
  return out
}

/** 区间悬空：合法区间的结束章超出已建章最大章号（规划跑到细纲前面） */
export function danglingRanges(norm: NormalizedVolume[], maxChapter: number): NormalizedVolume[] {
  return norm.filter((n) => n.range != null && n.range.to > maxChapter)
}

/** 展示序键：优先 order，旧数据缺省回退 index */
export function volumeSortKey(v: Pick<VolumeRow, 'index' | 'order'>): number {
  return typeof v.order === 'number' ? v.order : v.index
}

/** 一键归一：按当前展示序把卷号与展示序重置为 1..n，返回待写库的增量 */
export function renumberVolumes(
  volumes: VolumeRow[],
): Array<{ id: ID; index: number; order: number }> {
  return [...volumes]
    .sort((a, b) => volumeSortKey(a) - volumeSortKey(b))
    .map((v, i) => ({ id: v.id!, index: i + 1, order: i + 1 }))
}

/**
 * 归一前的旧卷号 → 新卷号。只装真变了的那些。
 *
 * 为什么需要它：设定（世界观维度 / 力量体系与层级 / 名词）上的 revealVolume 写的是
 * 「第几卷才揭示」，直接用卷号当身份。归一如果只改 volumes.index，那些「第 4 卷解锁」
 * 就会指向另一卷 —— 作者看到的是「设定突然提前泄露了」。
 */
export function renumberMap(volumes: VolumeRow[]): Map<number, number> {
  const map = new Map<number, number>()
  ;[...volumes]
    .sort((a, b) => volumeSortKey(a) - volumeSortKey(b))
    .forEach((v, i) => {
      const from = Number(v.index)
      if (Number.isFinite(from) && from > 0 && from !== i + 1) map.set(from, i + 1)
    })
  return map
}

/** 按映射表改一个卷号引用：null / undefined 原样返回，不在表里的也原样返回 */
export function remapVolumeRef(
  n: number | null | undefined,
  map: Map<number, number>,
): number | null | undefined {
  if (n == null) return n
  return map.get(Number(n)) ?? n
}

/**
 * 章属于哪一卷：按卷上填的 [起始章, 结束章] 区间判断，含两端。
 * 没填区间、或区间不合法的卷不认领任何章 —— 宁可不分卷，也不猜。
 */
export function chapterVolume(volumes: VolumeRow[], index: number): VolumeRow | undefined {
  return volumes.find((v) => {
    const r = chapterRange(v)
    return r != null && index >= r.from && index <= r.to
  })
}

export interface VolumeGroup<T = ChapterRow> {
  /** 未分卷的那组没有 volume */
  volume?: VolumeRow
  chapters: T[]
}

/** 行标识：正文行是 id，目录投影行是 chapterId（正文页目录走投影，不读正文） */
const chapterKeyOf = (c: { id?: number; chapterId?: number }): number | undefined => c.id ?? c.chapterId

/** 按卷分组；区间之外和没标区间的章统一进最后一组「未分卷」 */
export function groupByVolume<T extends { index: number; id?: number; chapterId?: number }>(
  chapters: T[],
  volumes: VolumeRow[],
): VolumeGroup<T>[] {
  const sorted = [...chapters].sort((a, b) => a.index - b.index)
  const groups: VolumeGroup<T>[] = []
  for (const v of [...volumes].sort((a, b) => volumeSortKey(a) - volumeSortKey(b))) {
    const r = chapterRange(v)
    if (!r) continue
    groups.push({ volume: v, chapters: sorted.filter((c) => c.index >= r.from && c.index <= r.to) })
  }
  const claimed = new Set(groups.flatMap((g) => g.chapters.map((c) => chapterKeyOf(c))))
  const rest = sorted.filter((c) => !claimed.has(chapterKeyOf(c)))
  if (rest.length) groups.push({ chapters: rest })
  return groups
}

export function volumeLabel(v: VolumeRow): string {
  return `第 ${v.index} 卷${v.title ? ' · ' + v.title : ''}`
}

/** 「第 1–30 章」/「还没标章范围」 */
export function volumeRange(v: VolumeRow): string {
  return v.fromChapter != null && v.toChapter != null ? `第 ${v.fromChapter}–${v.toChapter} 章` : '还没标章范围'
}

const safeStr = (v: unknown): string => (typeof v === 'string' ? v : '')
const safeInt = (v: unknown): number | null => {
  const n = Number(v)
  return Number.isFinite(n) && Number.isInteger(n) ? n : null
}
/** 故事天这类「从 1 起的整数」：负数 / 0 / 小数在读取侧一并归 null */
const safePositiveInt = (v: unknown): number | null => {
  const n = safeInt(v)
  return n != null && n >= 1 ? n : null
}
const safeIdList = (v: unknown): ID[] =>
  Array.isArray(v) ? v.map((x) => Number(x)).filter((x) => Number.isFinite(x)) : []
const safeStrList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []

/**
 * 旧库 / 坏记录兜底：把任意一条卷记录补成字段类型安全的 VolumeRow。
 * 缺字段回默认、类型异常回空/null，避免读取时 `.map`、取区间直接崩。
 * 不改正文合法记录；读取路径与导入落库前都可过这一道。
 */
export function sanitizeVolumeRow(raw: unknown): VolumeRow {
  const r = (raw ?? {}) as Record<string, unknown>
  const from = safeInt(r.fromChapter)
  const to = safeInt(r.toChapter)
  return {
    id: typeof r.id === 'number' ? r.id : undefined,
    gid: typeof r.gid === 'string' && r.gid ? r.gid : undefined,
    projectId: typeof r.projectId === 'number' ? r.projectId : 0,
    index: safeInt(r.index) ?? 1,
    order: safeInt(r.order) ?? undefined,
    title: safeStr(r.title),
    goal: safeStr(r.goal),
    conflict: safeStr(r.conflict),
    climax: safeStr(r.climax),
    hook: safeStr(r.hook),
    fromChapter: from == null ? null : from,
    toChapter: to == null ? null : to,
    characterIds: safeIdList(r.characterIds),
    sideLines: safeStr(r.sideLines),
    status: safeStr(r.status) || '规划中',
    tags: safeStrList(r.tags),
    note: safeStr(r.note),
    storyDayFrom: safePositiveInt(r.storyDayFrom),
    storyDayTo: safePositiveInt(r.storyDayTo),
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Date.now(),
  }
}

export interface VolumeIssue {
  key: string
  level: 'red' | 'yellow'
  title: string
  detail: string
}

const wan = (n: number) => (n >= 10000 ? `${Math.round(n / 10000)} 万` : `${Math.round(n)}`)

/**
 * 分卷体检：只查数得出来的事 —— 章范围重叠/空档、细纲超出末卷、
 * 四件事没写全、单卷和合计的字量与常规差得远。
 * 「这一卷好不好看」不在这里判断。
 */
export function volumeLint(
  volumes: VolumeRow[],
  chapters: ChapterRow[],
  opts: { targetWords: number; chapterWords: number; volMin?: number; volMax?: number },
): VolumeIssue[] {
  const out: VolumeIssue[] = []
  if (volumes.length === 0) return out
  const volMin = opts.volMin ?? VOLUME_WORDS.lintMin
  const volMax = opts.volMax ?? VOLUME_WORDS.lintMax

  // 先把填了区间的卷按统一口径归一：合法区间进后续计算，非法 / 反向单独报红；
  // 未填、只填一端的卷不进重叠 / 空档 / 字量计算，避免脏区间把配比算崩。
  const norm = normalizeVolumes(volumes)
  const ranged: Array<VolumeRow & { fromChapter: number; toChapter: number }> = []
  for (const n of norm) {
    const v = n.volume
    if (n.reason === 'bad') {
      out.push({
        key: `bad-range-${v.index}`,
        level: 'red',
        title: `第 ${v.index} 卷的章区间不合法`,
        detail: `起始章 / 结束章应是从 1 起的整数章号（当前填的是「${v.fromChapter}–${v.toChapter}」）。改成正整数，或清空重填。`,
      })
      continue
    }
    if (n.reason === 'reverse') {
      const from = Number(v.fromChapter)
      const to = Number(v.toChapter)
      out.push({
        key: `reverse-${v.index}`,
        level: 'red',
        title: `第 ${v.index} 卷起始章晚于结束章`,
        detail: `起始第 ${from} 章、结束第 ${to} 章 —— 区间反了。把结束章改到起始章之后。`,
      })
      continue
    }
    if (n.reason !== 'ok' || !n.range) continue // empty / partial
    ranged.push({ ...v, fromChapter: n.range.from, toChapter: n.range.to })
  }
  ranged.sort((a, b) => a.fromChapter - b.fromChapter)

  // 0a. 只填一端的区间：不进重叠 / 字量计算，但不能一声不吭当成已经处理过
  for (const n of norm) {
    if (n.reason !== 'partial') continue
    const v = n.volume
    out.push({
      key: `partial-${v.index}`,
      level: 'yellow',
      title: `第 ${v.index} 卷只填了${v.fromChapter != null ? '起始章' : '结束章'}`,
      detail: '另一端还空着，区间检查暂时用不上这一卷；把起始章 / 结束章都填上，或都清空。',
    })
  }

  // 0. 卷号重复：两卷共用同一个卷号，导出分组 / 正文导航会撞
  for (const group of duplicateIndexes(volumes)) {
    const idx = group[0].index
    out.push({
      key: `dup-index-${idx}`,
      level: 'red',
      title: `第 ${idx} 卷号被 ${group.length} 卷共用`,
      detail: '卷号重复，按卷导出与正文导航会把这几卷混在一起。给其中一卷改到空缺的卷号。',
    })
  }

  // 0b. 卷号跳号：1..最大卷号中间缺号（黄，不影响正文）
  const missIdx = missingIndexes(volumes)
  if (missIdx.length) {
    out.push({
      key: 'index-gap',
      level: 'yellow',
      title: `卷号不连续，缺第 ${missIdx.slice(0, 5).join('、')} 卷`,
      detail: '跳号不影响正文，但目录、导出文件名和细纲分组会对不上；需要时按当前顺序一键归一。',
    })
  }

  // 1. 两卷认领同一批章
  for (const [a, b] of overlappingPairs(norm)) {
    out.push({
      key: `overlap-${a.volume.index}-${b.volume.index}`,
      level: 'red',
      title: `第 ${a.volume.index} 卷与第 ${b.volume.index} 卷的章范围重叠`,
      detail: `前者到第 ${a.range!.to} 章，后者从第 ${b.range!.from} 章开始 —— 中间这几章会被两卷同时认领，按卷导出会重复。`,
    })
  }

  // 2. 中间空档
  for (let i = 1; i < ranged.length; i++) {
    const a = ranged[i - 1]
    const b = ranged[i]
    const gap = b.fromChapter - a.toChapter - 1
    if (gap > 0) {
      out.push({
        key: `gap-${a.toChapter}-${b.fromChapter}`,
        level: 'yellow',
        title: `第 ${a.toChapter + 1}–${b.fromChapter - 1} 章（${gap} 章）不属于任何卷`,
        detail: '这些章导出时会落进「未分卷」。要么并进前卷，要么补一卷接上。',
      })
    }
  }

  // 3. 细纲已经写到末卷之外；以及卷区间悬空到还没建的章
  if (chapters.length) {
    const maxCh = Math.max(...chapters.map((c) => c.index))
    if (ranged.length) {
      const last = ranged[ranged.length - 1]
      if (maxCh > last.toChapter) {
        out.push({
          key: 'tail-gap',
          level: 'yellow',
          title: `细纲已经到第 ${maxCh} 章，最后一卷只到第 ${last.toChapter} 章`,
          detail: `后面 ${maxCh - last.toChapter} 章没有卷接着，按卷导出会落进「未分卷」。`,
        })
      }
    }
    for (const n of danglingRanges(norm, maxCh)) {
      out.push({
        key: `dangling-${n.volume.index}`,
        level: 'yellow',
        title: `第 ${n.volume.index} 卷区间到第 ${n.range!.to} 章，还没有对应细纲章`,
        detail: `区间尾超出当前已建章（最大第 ${maxCh} 章）。先把细纲章补上，或把区间收回到已有章内。`,
      })
    }
  } else if (ranged.length) {
    out.push({
      key: 'no-chapters',
      level: 'yellow',
      title: '还没拆章，章区间暂时校验不了',
      detail: '卷上填了区间但细纲表还是空的；等前 10 章排出来，这里会自动检查空档与悬空。',
    })
  }

  // 3b. 卷故事时间跨度 vs 区间内已标时间的章（未标 storyDay 的章不参与比对）
  for (const v of volumes) {
    const from = Number(v.storyDayFrom)
    const to = Number(v.storyDayTo)
    const hasFrom = v.storyDayFrom != null && Number.isFinite(from)
    const hasTo = v.storyDayTo != null && Number.isFinite(to)
    if (!hasFrom || !hasTo) continue
    // 旧库 / 绕过输入框的脏值：故事天从 1 起；非法值单独报，不拿去做区间比对
    if (from < 1 || to < 1) {
      out.push({
        key: `story-day-invalid-${v.index}`,
        level: 'yellow',
        title: `第 ${v.index} 卷故事天不是从 1 起的正整数`,
        detail: `当前填的是第 ${from}–${to} 天；故事天应是正整数，非法值已被忽略。`,
      })
      continue
    }
    if (from > to) {
      out.push({
        key: `story-reverse-${v.index}`,
        level: 'yellow',
        title: `第 ${v.index} 卷故事起止写反了`,
        detail: `故事第 ${from} 天晚于第 ${to} 天。把起止时间调正，或清空重填。`,
      })
      continue
    }
    const r = chapterRange(v)
    if (!r) continue
    const outCh = chapters
      .filter((c) => c.index >= r.from && c.index <= r.to && c.storyDay != null && Number.isFinite(Number(c.storyDay)))
      .map((c) => ({ idx: c.index, day: Number(c.storyDay) }))
      .filter((x) => x.day < from || x.day > to)
    if (outCh.length) {
      out.push({
        key: `story-day-${v.index}`,
        level: 'yellow',
        title: `第 ${v.index} 卷章节时间超出故事跨度`,
        detail: `区间内第 ${outCh
          .slice(0, 5)
          .map((x) => `${x.idx} 章（第 ${x.day} 天）`)
          .join('、')} 落在第 ${from}–${to} 天之外。核对卷的时间跨度或章节时间。`,
      })
    }
  }

  // 4. 四件事没写全
  const fourOf = (v: VolumeRow) => [v.goal, v.conflict, v.climax, v.hook].filter((x) => (x ?? '').trim()).length
  const thin = volumes.filter((v) => fourOf(v) < 4)
  if (thin.length) {
    const missOf = (v: VolumeRow) =>
      [
        ['目标', v.goal],
        ['冲突', v.conflict],
        ['高潮', v.climax],
        ['钩子', v.hook],
      ]
        .filter(([, x]) => !(x ?? '').trim())
        .map(([k]) => k)
        .join('/')
    const groups = new Map<string, number[]>()
    thin.forEach((v) => {
      const k = missOf(v)
      groups.set(k, [...(groups.get(k) ?? []), v.index])
    })
    const parts = [...groups.entries()]
      .sort((x, y) => y[1].length - x[1].length)
      .slice(0, 3)
      .map(([miss, idx]) => `第 ${idx.join('、')} 卷缺${miss}`)
    const more = groups.size > 3 ? `；另有 ${groups.size - 3} 种缺法` : ''
    out.push({
      key: 'four-thin',
      level: 'yellow',
      title: `${thin.length} 卷的四件事没写全（目标 / 冲突 / 高潮 / 钩子）`,
      detail: `${parts.join('；')}${more}。卷末没有高潮的那一卷，读者会在中途走。`,
    })
  }

  // 5. 单卷字量
  const words = (v: { fromChapter: number; toChapter: number }) => plannedVolumeWords(v, opts.chapterWords)
  const odd = ranged.filter((v) => words(v) < volMin || words(v) > volMax)
  if (odd.length) {
    out.push({
      key: 'words-odd',
      level: 'yellow',
      title: `${odd.length} 卷的字量离常规区间远（${wan(volMin)}–${wan(volMax)} 万字）`,
      detail: `${odd
        .slice(0, 4)
        .map((v) => `第 ${v.index} 卷约 ${wan(words(v))}`)
        .join('、')}。太薄的卷撑不住一次大高潮，太厚的卷中段容易散。`,
    })
  }

  // 6. 分卷合计 vs 目标字数
  if (ranged.length && opts.targetWords > 0) {
    const total = ranged.reduce((s2, v) => s2 + words(v), 0)
    if (Math.abs(total - opts.targetWords) / opts.targetWords > VOLUME_WORDS.totalDeviation) {
      out.push({
        key: 'total-off',
        level: 'yellow',
        title: `已分卷合计约 ${wan(total)}字，目标 ${wan(opts.targetWords)}字`,
        detail:
          total < opts.targetWords
            ? '分卷加起来装不满目标。要么把后面几卷的章范围放宽，要么把目标字数降下来 —— 写在选题页的那个数，读者和平台都会当真。'
            : '分卷加起来超过了目标。多出来的部分，是你打算写，还是没算清？',
      })
    }
  }

  return out
}