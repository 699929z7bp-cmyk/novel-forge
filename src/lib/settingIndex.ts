import { db, clearRefsDirty, refsDirtyState } from '../db/db'
import type { ID, SettingRefRow } from '../db/types'

/**
 * 设定 → 正文的引用索引（B3-1 / B3-2）。
 *
 * 为什么不是「一章一章地查字符串」：
 * 一本 100 万字、300 章的书，名词 60 条 + 人物 30 个 + 势力 12 个 + 数值 20 条，
 * 朴素做法是 122 个词 × 300 章 = 3.6 万次整章 includes，每次都要走完几万字。
 * 这里用 Aho–Corasick 把 122 个词编成一个自动机，全文只扫一遍，
 * 命中结果按「来源 + 章」聚合成一行，写进 settingRefs。
 *
 * 增量策略（B3-2 / U-3）：
 *   - 改正文 → 脏标记里记下章 id，读的时候只重算那几章（≤ 50 章）
 *   - 改设定（改名 / 删条目 / 别名）→ 影响全书每一章，标记记成「不知道是哪几章」，整本重建
 *   - 整本重建每 20 章让一次主线程：三百万字的书不能在打开设定页那一下把窗口冻住
 * 单飞（inflight）保证同一时刻只跑一次。
 */

export type RefSourceTable = 'terms' | 'factions' | 'goldenFingers' | 'characters' | 'numericFacts'

export interface RefPattern {
  /** `${table}:${id}` */
  key: string
  table: RefSourceTable
  id: ID
  name: string
  /** 正名 + 别名（去空、去重、去重名内部的短词） */
  words: string[]
}

export interface RefSummary {
  /** 被几章引用 */
  chapters: number
  /** 全书出现次数 */
  total: number
  /** 第一次出现的章号（从 1 起），没有就是 null */
  firstIndex: number | null
  hits: { chapterId: ID; chapterIndex: number; count: number }[]
}

/* ---------------- Aho–Corasick ---------------- */

interface Node {
  next: Map<string, number>
  fail: number
  /** 这个节点结束的 pattern：key + 词长（词长用来判「被更长的词盖住」） */
  out: { key: string; len: number }[]
}

export function buildAutomaton(patterns: { key: string; word: string }[]) {
  const nodes: Node[] = [{ next: new Map(), fail: 0, out: [] }]
  for (const p of patterns) {
    if (!p.word) continue
    // 按码点算长度：一个汉字算 1，和后面 countMatches 的 pos 口径一致
    const len = [...p.word].length
    let cur = 0
    for (const ch of p.word) {
      let nx = nodes[cur].next.get(ch)
      if (nx == null) {
        nodes.push({ next: new Map(), fail: 0, out: [] })
        nx = nodes.length - 1
        nodes[cur].next.set(ch, nx)
      }
      cur = nx
    }
    if (!nodes[cur].out.some((o) => o.key === p.key && o.len === len)) nodes[cur].out.push({ key: p.key, len })
  }
  // BFS 建失败指针：走到死路时沿 fail 链回退，不再从头开始
  const queue: number[] = []
  for (const child of nodes[0].next.values()) {
    nodes[child].fail = 0
    queue.push(child)
  }
  while (queue.length) {
    const cur = queue.shift()!
    for (const [ch, child] of nodes[cur].next) {
      let f = nodes[cur].fail
      while (f !== 0 && !nodes[f].next.has(ch)) f = nodes[f].fail
      const cand = nodes[f].next.get(ch)
      nodes[child].fail = cand != null && cand !== child ? cand : 0
      const inherit = nodes[nodes[child].fail].out
      if (inherit.length)
        nodes[child].out.push(
          ...inherit.filter((o) => !nodes[child].out.some((x) => x.key === o.key && x.len === o.len)),
        )
      queue.push(child)
    }
  }
  return nodes
}

/**
 * 扫一遍文本，返回 key → 次数。
 *
 * 同一个词出现两次就是两次；但「被更长的词整段盖住」的命中不算 ——
 * 名词表里有「青云」、人物谱系里有「青云宗」时，正文写「青云宗」不能让「青云」白得一次引用，
 * 否则「未引用」会漏报、「引 N」会虚高，AI 上下文也会以为「青云」已经登场过。
 *
 * 做法：先收全部命中（带起止位置），按起点升序、同起点先长后短扫一遍，
 * 维护「已计命中能覆盖到的最右端」；候选的结尾落在覆盖范围内，说明它整段都在某个更长的词里，跳过。
 */
export function countMatches(nodes: Node[], text: string): Map<string, number> {
  const out = new Map<string, number>()
  const hits: { key: string; start: number; end: number }[] = []
  let cur = 0
  let pos = 0
  for (const ch of text) {
    pos++
    while (cur !== 0 && !nodes[cur].next.has(ch)) cur = nodes[cur].fail
    cur = nodes[cur].next.get(ch) ?? 0
    for (const o of nodes[cur].out) hits.push({ key: o.key, start: pos - o.len, end: pos })
  }
  if (!hits.length) return out
  hits.sort((a, b) => a.start - b.start || b.end - a.end)
  let reach = -1
  for (const h of hits) {
    const covered = reach >= h.end
    if (h.end > reach) reach = h.end
    if (covered) continue
    out.set(h.key, (out.get(h.key) ?? 0) + 1)
  }
  return out
}

/* ---------------- 建 pattern ---------------- */

const strip = (s: string | null | undefined) => (s ?? '').trim()

/**
 * 一个实体的「正名 + 别名」。短词保护：
 * 别名是正名的一部分（「青云」之于「青云宗」）就只留长的那个，
 * 否则一次出现会被算成两次。
 */
export function wordsOf(name: string, aliases?: string[] | null): string[] {
  const all = [strip(name), ...(aliases ?? []).map(strip)].filter(Boolean)
  const uniq = [...new Set(all)]
  return uniq.filter((w) => !uniq.some((o) => o !== w && o.length > w.length && o.includes(w)))
}

export function patternsFrom(rows: {
  terms?: { id?: ID; name: string; aliases?: string[] }[]
  factions?: { id?: ID; name: string; aliases?: string[] }[]
  goldenFingers?: { id?: ID; name: string }[]
  characters?: { id?: ID; name: string; aliases?: string[] }[]
  numericFacts?: { id?: ID; name: string }[]
}): RefPattern[] {
  const out: RefPattern[] = []
  const push = (table: RefSourceTable, list: { id?: ID; name: string; aliases?: string[] }[] = []) => {
    for (const r of list) {
      if (r.id == null) continue
      const words = wordsOf(r.name, r.aliases)
      if (!words.length) continue
      out.push({ key: `${table}:${r.id}`, table, id: r.id, name: strip(r.name), words })
    }
  }
  push('terms', rows.terms)
  push('factions', rows.factions)
  push('characters', rows.characters)
  // 金手指只认正名：能力名常是短语，别名一多误报也跟着涨
  push('goldenFingers', (rows.goldenFingers ?? []).map((g) => ({ id: g.id, name: g.name })))
  push('numericFacts', (rows.numericFacts ?? []).map((g) => ({ id: g.id, name: g.name })))
  return out
}

/* ---------------- 重建 ---------------- */

let inflight: { projectId: ID; p: Promise<void> } | null = null

/** 建索引要三样东西：词表、key → 名字、自动机。整本重建要它，单章重算也要它 */
interface RefContext {
  nameOf: Map<string, string>
  nodes: Node[]
}

async function loadRefContext(projectId: ID): Promise<RefContext> {
  const [terms, factions, goldenFingers, characters, numericFacts] = await Promise.all([
    db.terms.where('projectId').equals(projectId).toArray(),
    db.factions.where('projectId').equals(projectId).toArray(),
    db.goldenFingers.where('projectId').equals(projectId).toArray(),
    db.characters.where('projectId').equals(projectId).toArray(),
    db.numericFacts.where('projectId').equals(projectId).toArray(),
  ])
  const patterns = patternsFrom({ terms, factions, goldenFingers, characters, numericFacts })
  const nameOf = new Map(patterns.map((p) => [p.key, p.name]))
  // 一个词一个 pattern key，多个词命中同一个 key 要合并次数
  const flat = patterns.flatMap((p) => p.words.map((w) => ({ key: p.key, word: w })))
  return { nameOf, nodes: buildAutomaton(flat) }
}

/** 一章扫出来的行（不写库） */
function refRowsOf(
  ctx: RefContext,
  ch: { id?: ID; index: number; content?: string | null },
  projectId: ID,
  t: number,
): SettingRefRow[] {
  const out: SettingRefRow[] = []
  if (ch.id == null) return out
  const text = ch.content ?? ''
  if (!text) return out
  const hits = countMatches(ctx.nodes, text)
  for (const [key, count] of hits) {
    const [table, idStr] = key.split(':')
    out.push({
      projectId,
      sourceTable: table,
      sourceId: Number(idStr),
      sourceName: ctx.nameOf.get(key) ?? '',
      chapterId: ch.id,
      chapterIndex: ch.index,
      count,
      createdAt: t,
      updatedAt: t,
    })
  }
  return out
}

/** 让出主线程：三百万字整本扫下来不能一口气跑完，否则窗口直接假死 */
const yieldToUi = () => new Promise<void>((r) => setTimeout(r, 0))

/**
 * 整本重建。返回写入的行数。
 * 只读 chapters 的 id/index/content 三个字段——其它字段不参与匹配。
 * U-3：每 CHUNK 章让一次主线程；三个结果（设定表、词表、自动机）一次读齐，扫完一次性换掉旧行。
 */
export async function rebuildSettingRefs(projectId: ID, token?: string | null): Promise<number> {
  const ctx = await loadRefContext(projectId)
  const chapters = await db.chapters.where('projectId').equals(projectId).toArray()
  const t = Date.now()
  const rows: SettingRefRow[] = []
  const CHUNK = 20
  for (let i = 0; i < chapters.length; i++) {
    rows.push(...refRowsOf(ctx, chapters[i], projectId, t))
    if (i > 0 && i % CHUNK === 0) await yieldToUi()
  }

  await db.transaction('rw', db.settingRefs, async () => {
    await db.settingRefs.where('projectId').equals(projectId).delete()
    if (rows.length) await db.settingRefs.bulkAdd(rows)
  })
  clearRefsDirty(projectId, token ?? undefined)
  return rows.length
}

/**
 * 只重算被改过的那几章（U-3）。
 *
 * 为什么安全：正文改动只影响「这一章提到了哪些设定」，别的章的命中不会因为这一章变了而不成立。
 * 改名 / 删条目这种影响全书的改动不走这里 —— 调用方会把脏标记记成 ids = null，退整本重建。
 */
export async function refreshChapterRefs(projectId: ID, chapterIds: ID[]): Promise<number> {
  const ids = chapterIds.filter((x) => Number.isFinite(Number(x)))
  if (!ids.length) return 0
  const ctx = await loadRefContext(projectId)
  const chapters = await db.chapters.bulkGet(ids as number[])
  const t = Date.now()
  const rows: SettingRefRow[] = []
  for (const ch of chapters) {
    if (!ch) continue
    rows.push(...refRowsOf(ctx, ch, projectId, t))
  }
  await db.transaction('rw', db.settingRefs, async () => {
    const keys = await db.settingRefs.where('chapterId').anyOf(ids as number[]).primaryKeys()
    if (keys.length) await db.settingRefs.bulkDelete(keys)
    if (rows.length) await db.settingRefs.bulkAdd(rows)
  })
  return rows.length
}

/** 打开设定页 / 细纲弹层时调一次：脏了才重建，能增量就增量。并发调用共用同一个 promise */
export async function ensureSettingRefs(projectId: ID): Promise<void> {
  if (inflight && inflight.projectId === projectId) return inflight.p
  const p: Promise<void> = (async () => {
    const state = refsDirtyState(projectId)
    const built = await db.settingRefs.where('projectId').equals(projectId).count()
    // 从没建过：不管脏不脏都要建一遍，否则「什么都没提」是假话
    if (built === 0) {
      await rebuildSettingRefs(projectId, state?.token)
      return
    }
    if (!state) return
    const ids = state.ids
    // 改的是正文、且只有少数几章：单章重算，不再整本重扫
    if (ids && ids.length && ids.length <= INCREMENT_LIMIT) {
      await refreshChapterRefs(projectId, ids)
      clearRefsDirty(projectId, state.token)
      return
    }
    await rebuildSettingRefs(projectId, state.token)
  })()
  inflight = { projectId, p }
  try {
    await p
  } finally {
    if (inflight && inflight.p === p) inflight = null
  }
}

/**
 * 超过这个章数就别逐章算了：重建一遍反而更快，也不会留一堆小事务。
 * 50 章的正文重扫 ≈ 一本 15 万字，日常最多就是这个量级。
 */
const INCREMENT_LIMIT = 50

/** 测试用：清掉单飞状态，避免用例之间互相等 */
export function resetRefsInflight(): void {
  inflight = null
}



/* ---------------- 读 ---------------- */

export function summarize(rows: SettingRefRow[]): RefSummary {
  const hits = rows
    .map((r) => ({ chapterId: r.chapterId, chapterIndex: r.chapterIndex, count: r.count }))
    .sort((a, b) => a.chapterIndex - b.chapterIndex)
  return {
    chapters: hits.length,
    total: hits.reduce((n, h) => n + h.count, 0),
    firstIndex: hits[0]?.chapterIndex ?? null,
    hits,
  }
}

/** 某一条设定被哪些章引用 */
export async function refsOf(projectId: ID, table: RefSourceTable, id: ID): Promise<RefSummary> {
  const rows = await db.settingRefs
    .where('[projectId+sourceTable+sourceId]')
    .equals([projectId, table, id])
    .toArray()
  return summarize(rows)
}

/** 整栏的引用概况：给「未引用」快筛和列表里的 `引N` 用 */
export async function refsMapOf(projectId: ID, table: RefSourceTable): Promise<Map<ID, RefSummary>> {
  const rows = await db.settingRefs.where('[projectId+sourceTable]').equals([projectId, table]).toArray()
  const byId = new Map<ID, SettingRefRow[]>()
  for (const r of rows) {
    const list = byId.get(r.sourceId)
    if (list) list.push(r)
    else byId.set(r.sourceId, [r])
  }
  const out = new Map<ID, RefSummary>()
  for (const [id, list] of byId) out.set(id, summarize(list))
  return out
}
