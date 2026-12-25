import type {
  CharacterRow,
  ConstraintRow,
  FactionRow,
  GoldenFingerRow,
  NumericFactRow,
  TermRow,
  WorldDimRow,
} from '../db/types'
import type { ID } from '../db/types'
import type { RefSummary } from './settingIndex'
import { isUnmarked } from './revealVolume'
import { hasNumericValue } from './numericValue'
import { factionKey, strayFactionCharacters } from './factionMatch'

/**
 * 设定自检（B3-3 / B3-5 的「库级」那一半）。
 *
 * 和 `lib/checks.ts` 分工：checks 是「正文里哪一段有问题」，必须挂在某一章；
 * 这里是「设定库自己哪里不对」，没有章号。两者都能点回具体条目，
 * 但这一份不需要先写正文才能跑——新建一本书、设定只写了一半时就有用。
 *
 * 只报事实，不判好坏：「没写定义」是事实，「定义写得太空」是编辑判断，不在这里。
 */

export type AuditKind =
  | 'unnamed'
  | 'empty'
  | 'alias'
  | 'dupname'
  | 'dimension'
  | 'unused'
  | 'volume'
  | 'constraint'
  | 'faction'
  | 'factionName'
  | 'ghost'
  | 'unit'
  | 'range'
  | 'late'
  | 'relation'

export type AuditTable =
  | 'terms'
  | 'factions'
  | 'goldenFingers'
  | 'characters'
  | 'numerics'
  | 'world'
  | 'constraints'
  | 'power'

export interface AuditItem {
  /** 稳定 key：同一条问题不会重复计数，也用于「本页忽略」 */
  key: string
  kind: AuditKind
  level: 'red' | 'yellow'
  table: AuditTable
  id: ID
  name: string
  /** 一句话说清哪里不对 */
  detail: string
  /** 点进去落在哪一栏 */
  tab: string
}

export const AUDIT_LABEL: Record<AuditKind, string> = {
  unnamed: '没名字',
  empty: '缺定义',
  alias: '名称冲突',
  dupname: '跨表重名',
  dimension: '维度重复',
  unused: '从未引用',
  volume: '没标释放卷',
  constraint: '约束没生效',
  faction: '势力关系矛盾',
  factionName: '阵营对不上',
  ghost: '关系指向不存在',
  unit: '数值没单位',
  range: '标了不存在的卷',
  late: '出现太晚',
  relation: '体系没接金手指',
}

export const AUDIT_ORDER: AuditKind[] = [
  'unnamed',
  'alias',
  'dupname',
  'dimension',
  'faction',
  'factionName',
  'ghost',
  'empty',
  'late',
  'unused',
  'volume',
  'range',
  'unit',
  'relation',
  'constraint',
]

export interface AuditInput {
  terms: TermRow[]
  factions: FactionRow[]
  goldenFingers: GoldenFingerRow[]
  characters: CharacterRow[]
  numerics: NumericFactRow[]
  world: WorldDimRow[]
  constraints: ConstraintRow[]
  /** 等级表：每一级也可以标「第几卷解锁」，口径和设定一样 */
  tiers?: { name: string; revealVolume?: number | null }[]
  /** 力量体系的「与金手指的关系」 */
  powerRelation?: string
  /** 全书章数（有几章正文），用于判断「金手指出现太晚」；0 / 未传就不判 */
  chapterCount?: number
  /** 各栏的引用概况；没建索引的栏传 null，就不报「从未引用」 */
  refs: {
    terms?: Map<ID, RefSummary> | null
    factions?: Map<ID, RefSummary> | null
    goldenFingers?: Map<ID, RefSummary> | null
    numerics?: Map<ID, RefSummary> | null
  }
  /** 已建的卷数：标了第 9 卷但全书只有 3 卷 = 标了个不存在的卷 */
  volumeCount?: number
}

const trim = (s: string | null | undefined) => (s ?? '').trim()

/** 一条设定在正文里一次都没出现过。索引没建好时返回空，不误报 */
function unusedOf<T extends { id?: ID; name: string }>(rows: T[], map: Map<ID, RefSummary> | null | undefined) {
  if (!map) return []
  return rows.filter((r) => r.id != null && trim(r.name) && !map.has(r.id))
}

export function auditSettings(input: AuditInput): AuditItem[] {
  const {
    terms,
    factions,
    goldenFingers,
    characters,
    numerics,
    world,
    constraints,
    refs,
    volumeCount,
    tiers,
    powerRelation,
    chapterCount,
  } = input
  const out: AuditItem[] = []

  /* 1. 没名字：先修这个，别的检查都依赖名字 */
  const unnamed: [AuditTable, string, { id?: ID; name: string }[]][] = [
    ['terms', '名词表', terms],
    ['factions', '势力', factions],
    ['goldenFingers', '金手指', goldenFingers],
    ['numerics', '数值表', numerics],
  ]
  for (const [table, tab, rows] of unnamed) {
    for (const r of rows) {
      if (r.id == null || trim(r.name)) continue
      out.push({
        key: `unnamed|${table}|${r.id}`,
        kind: 'unnamed',
        level: 'red',
        table,
        id: r.id,
        name: '（未命名）',
        detail: `这一条在${tab}里没有名字，正文里永远对不上它`,
        tab,
      })
    }
  }

  /* 2. 缺定义：名词有名字没解释，写到一半还得现编 */
  for (const r of terms) {
    if (r.id == null || !trim(r.name) || trim(r.definition)) continue
    out.push({
      key: `empty|terms|${r.id}`,
      kind: 'empty',
      level: 'yellow',
      table: 'terms',
      id: r.id,
      name: r.name,
      detail: '有名字、没定义。读者第一次见它时，你也没有答案',
      tab: '名词表',
    })
  }

  /* 2b. 金手指缺「会崩的两问」：边界、代价。
        只写了「能力是什么」的金手指，写到三十章就不得不越写越强 —— 编辑退稿的第一条
        通常就是「主角没有约束」。六问全不全由体检卡算百分比，这里只点出最致命的两问：
        两问都空着，说明这不是「还没写完」，是根本没设计约束。 */
  for (const r of goldenFingers) {
    if (r.id == null || !trim(r.name)) continue
    const missing: string[] = []
    if (!trim(r.boundary)) missing.push('② 边界')
    if (!trim(r.cost)) missing.push('③ 代价')
    if (missing.length < 2) continue
    out.push({
      key: `empty|goldenFingers|${r.id}`,
      kind: 'empty',
      level: 'yellow',
      table: 'goldenFingers',
      id: r.id,
      name: r.name,
      detail: `没写${missing.join('、')}。没有约束的能力，后面只能靠不停加设定撑住`,
      tab: '金手指',
    })
  }

  /* 3. 名称 / 别名冲突：两个东西共用一个词，正文里出现时谁都认领不了。
     正名也进表 —— 「甲的正名」和「乙的别名」撞了，同样是分不清，只收别名会漏掉一半。 */
  type OwnerRec = { table: AuditTable; tab: string; id: ID; name: string; isName: boolean }
  const owner = new Map<string, OwnerRec[]>()
  const addWord = (word: string, rec: OwnerRec) => {
    const w = trim(word)
    if (!w) return
    const list = owner.get(w)
    if (list) list.push(rec)
    else owner.set(w, [rec])
  }
  // 势力没有别名栏（靠阵营关系认，不靠绰号），只收正名；金手指同理，只收能力名
  for (const r of terms) {
    if (r.id == null) continue
    const rec = { table: 'terms' as const, tab: '名词表', id: r.id, name: r.name }
    addWord(r.name, { ...rec, isName: true })
    for (const a of r.aliases ?? []) addWord(a, { ...rec, isName: false })
  }
  for (const r of characters) {
    if (r.id == null) continue
    const rec = { table: 'characters' as const, tab: '人物谱系', id: r.id, name: r.name }
    addWord(r.name, { ...rec, isName: true })
    for (const a of r.aliases ?? []) addWord(a, { ...rec, isName: false })
  }
  for (const r of factions) {
    if (r.id == null) continue
    addWord(r.name, { table: 'factions', tab: '势力', id: r.id, name: r.name, isName: true })
  }
  for (const g of goldenFingers) {
    if (g.id == null) continue
    addWord(g.name, { table: 'goldenFingers', tab: '金手指', id: g.id, name: g.name, isName: true })
  }
  const uniqOwners = (list: OwnerRec[]) =>
    list.filter((x, i) => list.findIndex((y) => y.table === x.table && y.id === x.id) === i)
  for (const [word, list] of owner) {
    // 同一个条目的同一别名只算它自己，不算冲突
    const uniq = uniqOwners(list)
    if (uniq.length < 2) continue
    // 「跨表 + 两边都是正名」交给下面的 dupname 报，这里不重复计数
    const allNames = uniq.every((x) => x.isName)
    const allCross = new Set(uniq.map((x) => x.table)).size === uniq.length
    if (allNames && allCross) continue
    for (const x of uniq) {
      const others = uniq.filter((y) => !(y.table === x.table && y.id === x.id)).map((y) => `${y.name}（${y.tab}）`)
      out.push({
        key: `alias|${x.table}|${x.id}|${word}`,
        kind: 'alias',
        level: 'yellow',
        table: x.table,
        id: x.id,
        name: x.name,
        detail: `「${word}」同时是 ${others.join('、')} 的名字或别名，正文里出现这个词时分不清指谁`,
        tab: x.tab,
      })
    }
  }

  /* 3b. 跨表重名：名词表和人物谱系里各有一条「李剑」。
     正文里出现这个名字时，引用索引两边各记一次、校验各比一遍、AI 上下文各拿一份 ——
     谁都不算错，谁都不对。要么合并成一条，要么改名。 */
  const nameOwner = new Map<string, OwnerRec[]>()
  const addName = (word: string, rec: Omit<OwnerRec, 'isName'>) => {
    const w = trim(word)
    if (!w) return
    const item: OwnerRec = { ...rec, isName: true }
    const list = nameOwner.get(w)
    if (list) list.push(item)
    else nameOwner.set(w, [item])
  }
  for (const r of terms) if (r.id != null) addName(r.name, { table: 'terms', tab: '名词表', id: r.id, name: r.name })
  for (const r of factions) if (r.id != null) addName(r.name, { table: 'factions', tab: '势力', id: r.id, name: r.name })
  for (const r of characters)
    if (r.id != null) addName(r.name, { table: 'characters', tab: '人物谱系', id: r.id, name: r.name })
  for (const g of goldenFingers)
    if (g.id != null) addName(g.name, { table: 'goldenFingers', tab: '金手指', id: g.id, name: g.name })
  for (const [word, list] of nameOwner) {
    const uniq = uniqOwners(list)
    if (uniq.length < 2) continue
    if (new Set(uniq.map((x) => x.table)).size < 2) continue
    for (const x of uniq) {
      const others = uniq.filter((y) => !(y.table === x.table && y.id === x.id)).map((y) => `${y.name}（${y.tab}）`)
      out.push({
        key: `dupname|${x.table}|${x.id}`,
        kind: 'dupname',
        level: 'yellow',
        table: x.table,
        id: x.id,
        name: x.name,
        detail: `「${word}」在 ${others.join('、')} 里也是这个名字。同一个词指两家，正文里分不清，引用索引也会两边各记一次`,
        tab: x.tab,
      })
    }
  }

  /* 4. 维度重复：一维两条，等于同一件事写了两份，体检和 AI 都会拿错那份 */
  const dimSeen = new Map<string, number[]>()
  for (const w of world) {
    if (w.id == null) continue
    const k = trim(w.dimension)
    if (!k) continue
    const list = dimSeen.get(k)
    if (list) list.push(w.id)
    else dimSeen.set(k, [w.id])
  }
  for (const [dim, ids] of dimSeen) {
    if (ids.length < 2) continue
    for (const id of ids) {
      out.push({
        key: `dimension|world|${id}`,
        kind: 'dimension',
        level: 'red',
        table: 'world',
        id,
        name: dim,
        detail: `「${dim}」这一维有 ${ids.length} 条，正文里该按哪一条写？合成一条，多的那条内容并进去`,
        tab: '世界观',
      })
    }
  }

  /* 5. 金手指出现太晚：写到第 N 章才第一次用，前面就是一本没有钩子的书 */
  if (chapterCount && chapterCount > 0) {
    const tooLate = Math.max(3, Math.ceil(chapterCount * 0.15))
    for (const g of goldenFingers) {
      if (g.id == null || !trim(g.name)) continue
      const at = g.awakeningChapter ?? null
      if (at == null) {
        out.push({
          key: `late|goldenFingers|${g.id}|none`,
          kind: 'late',
          level: 'yellow',
          table: 'goldenFingers',
          id: g.id,
          name: g.name,
          detail: `已经有 ${chapterCount} 章正文了，但没标「第一次用它」在第几章 —— 前几章靠什么留人？`,
          tab: '金手指',
        })
        continue
      }
      if (at > chapterCount) {
        out.push({
          key: `late|goldenFingers|${g.id}|over`,
          kind: 'late',
          level: 'red',
          table: 'goldenFingers',
          id: g.id,
          name: g.name,
          detail: `标了「第 ${at} 章第一次用」，可全书只有 ${chapterCount} 章 —— 这个章号不存在，等于没标`,
          tab: '金手指',
        })
        continue
      }
      if (at <= tooLate) continue
      out.push({
        key: `late|goldenFingers|${g.id}|${at}`,
        kind: 'late',
        level: 'yellow',
        table: 'goldenFingers',
        id: g.id,
        name: g.name,
        detail: `第 ${at} 章才第一次用，前 ${at - 1} 章没有任何金手指兑现。要么提前，要么前面全靠别的钩子（那就在备注里写清）`,
        tab: '金手指',
      })
    }
  }

  /* 5b. 阵营对不上：人物档案写了阵营名，势力表里没有这一条 —— 势力页反查成员会漏人。
     0.1.55 起阵营是选择器，新数据不会再错；这条专门盯旧书的历史自由文本。 */
  for (const s of strayFactionCharacters(characters, factions)) {
    out.push({
      key: `factionName|characters|${s.id}|${factionKey(s.faction)}`,
      kind: 'factionName',
      level: 'yellow',
      table: 'characters',
      id: s.id,
      name: s.name || '未命名',
      detail: `阵营写的是「${s.faction}」，势力表里没有这个名字 —— 势力页反查成员时看不到他。去人物卡「阵营」下拉里重选一次`,
      tab: '人物谱系',
    })
  }

  /* 6. 从未引用：建了设定但一次都没写进正文 */
  const unusedSpots: [AuditTable, string, { id?: ID; name: string }[], Map<ID, RefSummary> | null | undefined][] = [
    ['terms', '名词表', terms, refs.terms],
    ['factions', '势力', factions, refs.factions],
    ['goldenFingers', '金手指', goldenFingers, refs.goldenFingers],
    // 数值表**不**进「从未引用」：引用索引按「名词」匹配，正文写「七栋」不会命中登记名「楼栋」，
    // 于是每条数字都会永远挂在未引用里（实测 100% 误报），清单立刻失去可信度。
    // 数值是否跟正文对得上，交给「正文对不上」的数值冲突扫描（它按 值 + 单位 比对，才是对的口径）。
  ]
  for (const [table, tab, rows, map] of unusedSpots) {
    for (const r of unusedOf(rows, map)) {
      out.push({
        key: `unused|${table}|${r.id}`,
        kind: 'unused',
        level: 'yellow',
        table,
        id: r.id!,
        name: r.name,
        detail: '登记了，但正文里一次都没出现。要么用它，要么删掉——留着只会让设定表越来越不像自己的书',
        tab,
      })
    }
  }

  /* 7. 没标释放卷：设定量和释放量对不上，是后期崩盘的头号原因 */
  const tierRows = (tiers ?? []).map((t, i) => ({
    id: i + 1,
    name: trim(t.name) || `第 ${i + 1} 级`,
    revealVolume: t.revealVolume ?? null,
  }))
  const volSpots: [AuditTable, string, { id?: ID; name: string; revealVolume?: number | null }[]][] = [
    ['terms', '名词表', terms],
    ['factions', '势力', factions],
    ['goldenFingers', '金手指', goldenFingers],
    ['world', '世界观', world.map((w) => ({ id: w.id, name: w.dimension, revealVolume: w.revealVolume }))],
    ['power', '力量体系', tierRows],
  ]
  for (const [table, tab, rows] of volSpots) {
    for (const r of rows) {
      if (r.id == null || !isUnmarked(r)) continue
      out.push({
        key: `volume|${table}|${r.id}`,
        kind: 'volume',
        level: 'yellow',
        table,
        id: r.id,
        name: r.name || '（未命名）',
        detail: '没标第几卷释放。第 40 章才想起来的设定，前面 39 章都没埋伏笔',
        tab,
      })
    }
  }

  /* 8. 约束没生效：写了规则但关键词不全，校验时会跳过它 */
  for (const r of constraints) {
    if (r.id == null || !r.enabled) continue
    if (trim(r.abilityKeyword) && trim(r.forbidKeyword)) continue
    out.push({
      key: `constraint|${r.id}`,
      kind: 'constraint',
      level: 'yellow',
      table: 'constraints',
      id: r.id,
      name: r.label || '（未命名约束）',
      detail: '能力词或禁区词缺一个，这条规则不会参与校验，等于没写',
      tab: '约束词典',
    })
  }

  /* 9. 势力关系矛盾：同一个势力既写在盟友里又写在敌对里 */
  for (const f of factions) {
    if (f.id == null) continue
    const allies = (f.allies ?? []).map(trim).filter(Boolean)
    const enemies = (f.enemies ?? []).map(trim).filter(Boolean)
    const both = [...new Set(allies.filter((a) => enemies.includes(a)))]
    if (!both.length) continue
    out.push({
      key: `faction|${f.id}`,
      kind: 'faction',
      level: 'red',
      table: 'factions',
      id: f.id,
      name: f.name || '（未命名）',
      detail: `「${both.join('、')}」同时写在盟友和敌对里。要么是「表面盟友、暗中敌对」（那该写进备注），要么是填错了`,
      tab: '势力',
    })
  }

  /* 9b. 关系里写了不存在的势力：改过名 / 手输过之后最常见的一处空洞 */
  const factionNames = new Set(factions.map((f) => trim(f.name)).filter(Boolean))
  for (const f of factions) {
    if (f.id == null) continue
    const self = trim(f.name)
    const ghosts = [
      ...new Set(
        [...(f.allies ?? []), ...(f.enemies ?? [])]
          .map(trim)
          .filter((x) => x && x !== self && !factionNames.has(x)),
      ),
    ]
    if (!ghosts.length) continue
    out.push({
      key: `ghost|${f.id}`,
      kind: 'ghost',
      level: 'yellow',
      table: 'factions',
      id: f.id,
      name: f.name || '（未命名）',
      detail: `关系里写了「${ghosts.join('、')}」，势力表里没有这一条 —— 要么补上这条势力，要么把名字改对。关系图不会画这一条`,
      tab: '势力',
    })
  }

  /* 10. 数值没单位：只比数字不比单位，正文里的「十」和「十万」会互相误报 */
  for (const n of numerics) {
    if (n.id == null || !trim(n.name)) continue
    if (trim(n.unit)) continue
    out.push({
      key: `unit|numerics|${n.id}`,
      kind: 'unit',
      level: 'yellow',
      table: 'numerics',
      id: n.id,
      name: n.name,
      detail: '没写单位。校验只比数字不比单位，正文里的「十」和「十万」会互相误报',
      tab: '数值表',
    })
  }

  /* 11. 标了不存在的卷：第 9 卷释放，可全书只建了 3 卷。
     一卷都没建时不判 —— 那是「还没分卷」，不是「标错了卷」，逐条报只会淹掉真问题。 */
  if (volumeCount != null && volumeCount > 0) {
    const volRows: [AuditTable, string, { id?: ID; name: string; revealVolume?: number | null }[]][] = [
      ['terms', '名词表', terms],
      ['factions', '势力', factions],
      ['goldenFingers', '金手指', goldenFingers],
      ['world', '世界观', world.map((w) => ({ id: w.id, name: w.dimension, revealVolume: w.revealVolume }))],
      ['power', '力量体系', tierRows],
    ]
    for (const [table, tab, rows] of volRows) {
      for (const r of rows) {
        const v = r.revealVolume
        if (r.id == null || v == null) continue
        if (v >= 1 && v <= volumeCount) continue
        out.push({
          key: `range|${table}|${r.id}`,
          kind: 'range',
          level: 'yellow',
          table,
          id: r.id,
          name: r.name || '（未命名）',
          detail: `标了「第 ${v} 卷释放」，但全书只有 ${volumeCount} 卷 —— 要么补卷，要么改成实际会出现的卷`,
          tab,
        })
      }
    }
  }

  /* 12. 体系没接金手指：有等级表，但「与金手指的关系」空着 —— 两套力量各自为政 */
  if ((tiers?.length ?? 0) > 0 && !trim(powerRelation)) {
    out.push({
      key: 'relation|powerSystems',
      kind: 'relation',
      level: 'yellow',
      table: 'power',
      id: 0,
      name: '力量体系',
      detail: '等级表有了，但没写「与金手指的关系」：是在体系内加速，还是体系外的规则漏洞？不写清，后段升级会和金手指打架',
      tab: '力量体系',
    })
  }

  return out
}

/** 按类型计数，给体检卡上的小标签用 */
export function auditCounts(items: AuditItem[]): Record<AuditKind, number> {
  const out = {
    unnamed: 0,
    empty: 0,
    alias: 0,
    dupname: 0,
    dimension: 0,
    unused: 0,
    volume: 0,
    constraint: 0,
    faction: 0,
    ghost: 0,
    unit: 0,
    range: 0,
    late: 0,
    relation: 0,
  } as Record<AuditKind, number>
  for (const it of items) out[it.kind]++
  return out
}

/** 数值表里「有名无值」也能用同一套口径数出来，顺手给个体检卡用 */
export function numericMissingValue(rows: NumericFactRow[]): number {
  return rows.filter((r) => trim(r.name) && !hasNumericValue(r.value)).length
}
