import type { ChapterRow, VolumeRow } from '../db/types'

/**
 * 章属于哪一卷：按卷上填的 [起始章, 结束章] 区间判断，含两端。
 * 没填区间的卷不认领任何章 —— 宁可不分卷，也不猜。
 */
export function chapterVolume(volumes: VolumeRow[], index: number): VolumeRow | undefined {
  return volumes.find(
    (v) => v.fromChapter != null && v.toChapter != null && index >= v.fromChapter && index <= v.toChapter,
  )
}

export interface VolumeGroup {
  /** 未分卷的那组没有 volume */
  volume?: VolumeRow
  chapters: ChapterRow[]
}

/** 按卷分组；区间之外和没标区间的章统一进最后一组「未分卷」 */
export function groupByVolume(chapters: ChapterRow[], volumes: VolumeRow[]): VolumeGroup[] {
  const sorted = [...chapters].sort((a, b) => a.index - b.index)
  const groups: VolumeGroup[] = []
  for (const v of [...volumes].sort((a, b) => a.index - b.index)) {
    if (v.fromChapter == null || v.toChapter == null) continue
    const from = v.fromChapter
    const to = v.toChapter
    groups.push({ volume: v, chapters: sorted.filter((c) => c.index >= from && c.index <= to) })
  }
  const claimed = new Set(groups.flatMap((g) => g.chapters.map((c) => c.id)))
  const rest = sorted.filter((c) => !claimed.has(c.id))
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
  opts: { targetWords: number; chapterWords: number },
): VolumeIssue[] {
  const out: VolumeIssue[] = []
  if (volumes.length === 0) return out

  const ranged = volumes
    .filter((v) => v.fromChapter != null && v.toChapter != null)
    .map((v) => ({ ...v, fromChapter: Number(v.fromChapter), toChapter: Number(v.toChapter) }))
    .sort((a, b) => a.fromChapter - b.fromChapter)

  // 1. 两卷认领同一批章
  for (let i = 1; i < ranged.length; i++) {
    const a = ranged[i - 1]
    const b = ranged[i]
    if (b.fromChapter <= a.toChapter) {
      out.push({
        key: `overlap-${a.index}-${b.index}`,
        level: 'red',
        title: `第 ${a.index} 卷与第 ${b.index} 卷的章范围重叠`,
        detail: `前者到第 ${a.toChapter} 章，后者从第 ${b.fromChapter} 章开始 —— 中间这几章会被两卷同时认领，按卷导出会重复。`,
      })
    }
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

  // 3. 细纲已经写到末卷之外
  if (chapters.length && ranged.length) {
    const maxCh = Math.max(...chapters.map((c) => c.index))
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
  const words = (v: { fromChapter: number; toChapter: number }) =>
    (v.toChapter - v.fromChapter + 1) * (opts.chapterWords > 0 ? opts.chapterWords : 2000)
  const odd = ranged.filter((v) => words(v) < 80000 || words(v) > 400000)
  if (odd.length) {
    out.push({
      key: 'words-odd',
      level: 'yellow',
      title: `${odd.length} 卷的字量离常规区间远（8–40 万字）`,
      detail: `${odd
        .slice(0, 4)
        .map((v) => `第 ${v.index} 卷约 ${wan(words(v))}`)
        .join('、')}。太薄的卷撑不住一次大高潮，太厚的卷中段容易散。`,
    })
  }

  // 6. 分卷合计 vs 目标字数
  if (ranged.length && opts.targetWords > 0) {
    const total = ranged.reduce((s2, v) => s2 + words(v), 0)
    if (Math.abs(total - opts.targetWords) / opts.targetWords > 0.3) {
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