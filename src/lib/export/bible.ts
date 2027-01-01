import { db } from '../../db/db'
import type {
  CharacterRow,
  ConstraintRow,
  DirectionProfile,
  FactionRow,
  GoldenFingerRow,
  MaterialRow,
  NumericFactRow,
  PowerSystem,
  Project,
  RelationRow,
  TermRow,
  TimelineRow,
  VolumeRow,
  WorldDimRow,
} from '../../db/types'
import { zipStore } from './zip'
import type { BuiltFile } from './types'
import { chapterRange, volumeSortKey, chapterWordsFallback } from '../../lib/volumes'
import { profileOf, tabLabelOf, timelineTitleOf } from '../../lib/genreProfile'

/**
 * 设定集导出（D1）。
 *
 * 为什么单独一条管线，而不是复用正文的 buildExport：
 *   正文导出回答「读起来顺不顺」，设定集回答「查得到、对得上、能给不写小说的人看」。
 *   设定是**条目 + 字段**，不是段落：硬塞进章节模型，字段名就全丢了，
 *   编辑收到一份「正道宗门，剑修一脉」而不知道那是理念还是立场。
 *
 * 三条硬约束：
 * 1) 纯函数产文档树，不碰 DOM、不读时间以外的环境 —— 单测能直接比对文本；
 * 2) 三种格式（md / html / docx）从同一棵树渲染，不允许各写一份内容（必然漂移）；
 * 3) 空字段不输出、不占位：一份写着「理念：」后面空白的设定集，比没有更丢人。
 */

/** 文档树：只有三种块，够表达设定集，又不用写一整套 Markdown AST */
export type BibleBlock =
  | { kind: 'p'; text: string }
  | { kind: 'kv'; rows: [string, string][] }
  | { kind: 'items'; items: BibleItem[] }
  | { kind: 'table'; head: string[]; rows: string[][] }

export interface BibleItem {
  /** 条目标题：「临江新村」「淬体境」 */
  title: string
  /** 标题右侧的小字：「地名 · 卷 2 释放」 */
  meta?: string
  /** 条目正文：字段名 → 值，按设定页顺序 */
  fields: [string, string][]
}

export interface BibleSection {
  /** 目录锚点：ASCII，避免中文锚点在部分软件里崩 */
  id: string
  title: string
  /** 这一节的一句话说明（写给人看的口径，不是给程序看的） */
  intro?: string
  blocks: BibleBlock[]
}

export interface BibleDoc {
  project: string
  /** 封面小字：题材 / 目标字数 / 生成日期 */
  meta: string[]
  /** 概览：条目数一类的硬数字 */
  counts: [string, string][]
  sections: BibleSection[]
  /** 生成时间（毫秒），文件名与页脚都用它 */
  generatedAt: number
}

export interface BibleInput {
  project: Project
  direction?: DirectionProfile
  powerSystem?: PowerSystem
  volumes: VolumeRow[]
  worldDims: WorldDimRow[]
  goldenFingers: GoldenFingerRow[]
  factions: FactionRow[]
  characters: CharacterRow[]
  relations: RelationRow[]
  terms: TermRow[]
  constraints: ConstraintRow[]
  numericFacts: NumericFactRow[]
  timeline: TimelineRow[]
  /** 素材库：可选，老调用方 / 测试不传也能导出 */
  materials?: MaterialRow[]
}

const enc = new TextEncoder()

const clean = (s: unknown): string => String(s ?? '').replace(/\s+/g, ' ').trim()

/** 多行字段保留换行，只去掉行尾空白与连续空行 */
const cleanBlock = (s: unknown): string =>
  String(s ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l, i, arr) => l.length > 0 || (i > 0 && arr[i - 1].length > 0))
    .join('\n')
    .trim()

const volLabel = (v: number | null | undefined): string =>
  v == null ? '未标释放' : v === 0 ? '卷前释放' : `卷 ${v} 释放`

/** 字段表：值为空的不进表 —— 空字段在纸上只是一行噪音 */
const kv = (pairs: [string, unknown][]): [string, string][] =>
  pairs.map(([k, v]) => [k, cleanBlock(v)] as [string, string]).filter(([, v]) => v.length > 0)

const num = (n: number | null | undefined): string => (n == null ? '' : n.toLocaleString('zh-CN'))

/** 估算字数：章数 × 章均字数；过万折算成「万字」，和体检口径一致 */
const estWords = (chapters: number, chapWords: number): string => {
  const total = Math.max(0, chapters) * Math.max(0, chapWords)
  return total >= 10000 ? `约 ${Math.round(total / 10000)} 万字` : `约 ${total.toLocaleString('zh-CN')} 字`
}

function stampOf(at: number): string {
  const d = new Date(at)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

const fileStamp = (at: number): string => {
  const d = new Date(at)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
}

const safeName = (s: string): string =>
  s
    .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60) || '未命名作品'

/** 关系在人物条目里的写法：对方名字 + 关系 + 起始章 */
function relationLines(me: CharacterRow, all: CharacterRow[], rels: RelationRow[]): string {
  const byId = new Map(all.filter((c) => c.id != null).map((c) => [c.id as number, c]))
  const mine = rels.filter((r) => r.fromId === me.id || r.toId === me.id)
  const lines = mine
    .map((r) => {
      const otherId = r.fromId === me.id ? r.toId : r.fromId
      const other = byId.get(otherId)
      const nm = clean(other?.name) || '（已删人物）'
      const type = clean(r.type) || '关系'
      const since = r.sinceChapter == null ? '' : `（第 ${r.sinceChapter} 章起）`
      return `${nm} · ${type}${since}`
    })
    .filter(Boolean)
  return lines.join('\n')
}

/** 把一堆行按「有没有东西」过一遍：全空的条目照样保留名字，只是字段少 */
export function buildBibleDoc(input: BibleInput, now = Date.now()): BibleDoc {
  const { project, direction, powerSystem } = input
  const sections: BibleSection[] = []
  // 同一件事在各题材里叫法不同：言情叫「核心优势」，科幻叫「科技等级」，年表叫「纪年大事表」。
  const gp = profileOf(input.project)
  const gLabel = tabLabelOf(gp, '金手指')
  const wLabel = tabLabelOf(gp, '力量体系')
  const fLabel = tabLabelOf(gp, '势力')
  const tLabel = timelineTitleOf(gp)

  const volCount = input.volumes.length
  const counts: [string, string][] = [
    ['世界观', `${input.worldDims.length} 条`],
    [fLabel, `${input.factions.length} 条`],
    [gLabel, `${input.goldenFingers.length} 条`],
    [wLabel, `${powerSystem?.tiers?.length ?? 0} 级`],
    ['人物', `${input.characters.length} 人`],
    ['名词', `${input.terms.length} 条`],
    ['约束', `${input.constraints.filter((c) => c.enabled).length} 条在用`],
    ['数值', `${input.numericFacts.length} 条`],
    [tLabel, `${input.timeline.length} 个节点`],
    ['素材', `${input.materials?.length ?? 0} 条`],
    ['分卷', `${volCount} 卷`],
  ]

  /* ---------- 1. 创作方向 ---------- */
  if (direction) {
    const d = direction
    const rows = kv([
      ['叙事视角', d.pov],
      ['结构', d.structure],
      ['情绪基调', d.tone],
      ['文风', d.style],
      ['主线爽点', d.mainPleasure],
      ['章末钩子', d.mainHook],
      ['像什么', d.likeWhat],
      ['哪里不一样', d.different],
      ['一句话定位', d.oneLine],
      ['纪律', (d.discipline ?? []).map((x) => `· ${clean(x)}`).join('\n')],
      ['备注', d.note],
    ])
    if (rows.length) {
      sections.push({
        id: 'direction',
        title: '创作方向',
        intro: '这一本「怎么写」定死在这里，后面的设定、大纲、正文都受它约束。',
        blocks: [
          { kind: 'kv', rows },
          ...(d.lockedAt
            ? [{ kind: 'p' as const, text: `已锁定 · ${stampOf(d.lockedAt)}${d.lockedBy ? ` · ${clean(d.lockedBy)}` : ''}` }]
            : []),
        ],
      })
    }
  }

  /* ---------- 1b. 分卷大纲 ---------- */
  if (input.volumes.length) {
    const chapWords = chapterWordsFallback(project.chapterWords)
    sections.push({
      id: 'volumes',
      title: '分卷大纲',
      intro: '每一卷要解决什么、卡在哪、高潮落在哪、卷末钩子是什么。区间与估算字量是规划口径，正文写到哪以实际为准。',
      blocks: [
        {
          kind: 'items',
          items: [...input.volumes]
            .sort((a, b) => volumeSortKey(a) - volumeSortKey(b))
            .map((v) => {
              const r = chapterRange(v)
              const rangeText = r ? `第 ${r.from}–${r.to} 章` : '还没标章范围'
              const estText = r ? estWords(r.to - r.from + 1, chapWords) : ''
              const dayFrom = Number(v.storyDayFrom)
              const dayTo = Number(v.storyDayTo)
              const dayRange =
                Number.isFinite(dayFrom) && Number.isFinite(dayTo) && v.storyDayFrom != null && v.storyDayTo != null
                  ? `故事第 ${Math.min(dayFrom, dayTo)}–${Math.max(dayFrom, dayTo)} 天`
                  : ''
              const tagText = (v.tags ?? []).map(clean).filter(Boolean).join('、')
              return {
                title: `第 ${v.index} 卷${clean(v.title) ? ' · ' + clean(v.title) : ''}`,
                meta: [rangeText, estText, clean(v.status), dayRange].filter(Boolean).join(' · '),
                fields: kv([
                  ['目标', v.goal],
                  ['冲突', v.conflict],
                  ['高潮', v.climax],
                  ['钩子', v.hook],
                  ['副线', v.sideLines],
                  ['标签', tagText],
                  ['故事跨度', dayRange],
                ]),
              }
            }),
        },
      ],
    })
  }

  /* ---------- 2. 世界观 ---------- */
  if (input.worldDims.length) {
    sections.push({
      id: 'world',
      title: '世界观',
      blocks: [
        {
          kind: 'items',
          items: [...input.worldDims]
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
            .map((w) => ({
              title: clean(w.dimension) || '未命名维度',
              meta: volLabel(w.revealVolume),
              fields: kv([['设定', w.content]]),
            })),
        },
      ],
    })
  }

  /* ---------- 3. 金手指 ---------- */
  if (input.goldenFingers.length) {
    sections.push({
      id: 'golden',
      title: gLabel,
      intro: '能力、边界、代价、反制四件事缺一不可：只写「很强」的金手指，写到三十万字必然崩。',
      blocks: [
        {
          kind: 'items',
          items: [...input.goldenFingers]
            .sort((a, b) => (a.revealVolume ?? 99) - (b.revealVolume ?? 99))
            .map((g) => ({
              title: clean(g.name) || '未命名金手指',
              meta: [
                volLabel(g.revealVolume),
                g.awakeningChapter == null ? '未在正文使用' : `第 ${g.awakeningChapter} 章首次使用`,
              ].join(' · '),
              fields: kv([
                ['能力', g.ability],
                ['边界', g.boundary],
                ['代价', g.cost],
                ['成长路径', g.growthPath],
                ['失效条件', g.failCondition],
                ['反制', g.counter],
              ]),
            })),
        },
      ],
    })
  }

  /* ---------- 4. 力量体系 ---------- */
  if (powerSystem && (powerSystem.tiers?.length || clean(powerSystem.ceiling) || clean(powerSystem.advance))) {
    const ps = powerSystem
    const blocks: BibleBlock[] = []
    const head = ['等级', '标记', '晋级条件', '释放卷']
    const tierRows = (ps.tiers ?? []).map((t) => [
      clean(t.name) || '—',
      clean(t.mark),
      clean(t.condition),
      t.revealVolume == null ? '未标' : String(t.revealVolume),
    ])
    if (tierRows.length) blocks.push({ kind: 'table', head, rows: tierRows })
    const rows = kv([
      ['如何晋级', ps.advance],
      ['跳级规则', ps.jumpRule],
      ['天花板', ps.ceiling],
      ['与金手指的关系', ps.relation],
    ])
    if (rows.length) blocks.push({ kind: 'kv', rows })
    sections.push({ id: 'power', title: wLabel, blocks })
  }

  /* ---------- 5. 势力 ---------- */
  if (input.factions.length) {
    sections.push({
      id: 'factions',
      title: fLabel,
      blocks: [
        {
          kind: 'items',
          items: [...input.factions]
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
            .map((f) => ({
              title: clean(f.name) || '未命名势力',
              meta: [clean(f.type), volLabel(f.revealVolume)].filter(Boolean).join(' · '),
              fields: kv([
                ['理念 / 目标', f.ideology],
                ['立场 / 范围', f.stance],
                ['盟友', (f.allies ?? []).map(clean).filter(Boolean).join('、')],
                ['敌对', (f.enemies ?? []).map(clean).filter(Boolean).join('、')],
                ['备注', f.note],
              ]),
            })),
        },
      ],
    })
  }

  /* ---------- 6. 人物 ---------- */
  if (input.characters.length) {
    sections.push({
      id: 'characters',
      title: '人物',
      intro: '人物按「想要什么 / 卡在哪」写，不按外貌写：读者记住的是他非要什么不可。',
      blocks: [
        {
          kind: 'items',
          items: [...input.characters]
            .sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
            .map((c) => ({
              title: clean(c.name) || '未命名人物',
              meta: [
                clean(c.faction),
                clean(c.role),
                c.firstChapter == null ? '未定出场章' : `第 ${c.firstChapter} 章起`,
              ]
                .filter(Boolean)
                .join(' · '),
              fields: kv([
                ['别称', (c.aliases ?? []).map(clean).filter(Boolean).join('、')],
                ['想要', c.want],
                ['阻碍', c.obstacle],
                ['弧光', c.arc],
                ['关系曲线', c.relationCurve],
                ['关系', relationLines(c, input.characters, input.relations)],
                ['性格', c.personality],
                ['外貌', c.appearance],
                ['背景', c.background],
                ['口头禅', c.catchphrase],
                ['信物', c.keepsake],
              ]),
            })),
        },
      ],
    })
  }

  /* ---------- 7. 名词表 ---------- */
  if (input.terms.length) {
    const byType = new Map<string, TermRow[]>()
    for (const t of input.terms) {
      const k = clean(t.type) || '未分类'
      const arr = byType.get(k) ?? []
      arr.push(t)
      byType.set(k, arr)
    }
    const blocks: BibleBlock[] = []
    for (const [type, list] of [...byType.entries()].sort((a, b) => b[1].length - a[1].length)) {
      blocks.push({
        kind: 'items',
        items: list.map((t) => ({
          title: clean(t.name) || '未命名',
          meta: [type, volLabel(t.revealVolume)].filter(Boolean).join(' · '),
          fields: kv([
            ['定义', t.definition],
            ['别称', (t.aliases ?? []).map(clean).filter(Boolean).join('、')],
            ['备注', t.note],
          ]),
        })),
      })
    }
    sections.push({ id: 'terms', title: '名词表', blocks })
  }

  /* ---------- 8. 约束词典 ---------- */
  if (input.constraints.length) {
    const on = input.constraints.filter((c) => c.enabled)
    sections.push({
      id: 'constraints',
      title: '金手指约束',
      intro: `共 ${input.constraints.length} 条，在用 ${on.length} 条。正文同时出现「能力词」和「禁区词」就会被挑出来问一句。`,
      blocks: [
        {
          kind: 'table',
          head: ['说明', '能力词', '禁区词', '状态'],
          rows: input.constraints.map((c) => [
            clean(c.label) || '—',
            clean(c.abilityKeyword),
            clean(c.forbidKeyword),
            c.enabled ? '在用' : '停用',
          ]),
        },
      ],
    })
  }

  /* ---------- 9. 数值表 ---------- */
  if (input.numericFacts.length) {
    sections.push({
      id: 'numbers',
      title: '数值表',
      intro: '正文里这类数字对不上就会被报出来：要么改文，要么改这里。',
      blocks: [
        {
          kind: 'table',
          head: ['名词', '数值', '单位', '允许偏差', '备注'],
          rows: input.numericFacts.map((n) => [
            clean(n.name) || '—',
            String(n.value),
            [clean(n.unit), ...(n.unitAliases ?? []).map(clean).filter(Boolean)].join(' / '),
            n.tolerance == null ? '严格相等' : `± ${n.tolerance}`,
            clean(n.note),
          ]),
        },
      ],
    })
  }

  /* ---------- 10. 年表 ---------- */
  if (input.timeline.length) {
    sections.push({
      id: 'timeline',
      title: tLabel,
      blocks: [
        {
          kind: 'items',
          items: [...input.timeline]
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
            .map((t) => ({
              title: clean(t.name) || '未命名节点',
              meta: [clean(t.when), t.chapter == null ? '未在正文交代' : `第 ${t.chapter} 章交代`]
                .filter(Boolean)
                .join(' · '),
              fields: kv([
                ['经过', t.detail],
                ['余波', t.effect],
              ]),
            })),
        },
      ],
    })
  }

  /* ---------- 11. 素材库 ---------- */
  if (input.materials?.length) {
    // 按类型分组：桥段 / 灵感 / 资料各成一段，跟界面筛选口径一致
    const byKind = new Map<string, MaterialRow[]>()
    for (const m of input.materials) {
      const key = clean(m.kind) || '未分类'
      if (!byKind.has(key)) byKind.set(key, [])
      byKind.get(key)!.push(m)
    }
    const blocks = [...byKind.entries()].map(([kind, list]) => ({
      kind: 'items' as const,
      items: [...list]
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map((m) => ({
          title: clean(m.title) || '未命名素材',
          meta: [
            kind,
            m.chapterRef == null ? null : `第 ${m.chapterRef} 章引用`,
            (m.tags ?? []).map(clean).filter(Boolean).length
              ? (m.tags ?? []).map(clean).filter(Boolean).join(' · ')
              : null,
          ]
            .filter(Boolean)
            .join(' · '),
          fields: kv([['内容 / 用法', m.content]]),
        })),
    }))
    sections.push({
      id: 'materials',
      title: '素材库',
      blocks,
    })
  }

  const title = clean(project.title) || '未命名作品'
  const meta = [
    [clean(project.genreGroup), (project.subGenres ?? []).map(clean).filter(Boolean).join(' / ')]
      .filter(Boolean)
      .join(' · '),
    clean(project.channel),
    project.targetWords ? `目标 ${num(project.targetWords)} 字` : '',
    `生成于 ${stampOf(now)}`,
  ].filter(Boolean)

  return { project: title, meta, counts, sections, generatedAt: now }
}

/* ---------------- 渲染：Markdown ---------------- */

export function bibleToMd(doc: BibleDoc): string {
  const out: string[] = [`# ${doc.project} · 设定集`, '']
  if (doc.meta.length) out.push(`> ${doc.meta.join(' · ')}`, '')

  if (doc.counts.length) {
    out.push('## 一页概览', '', '| 项目 | 数量 |', '| --- | --- |')
    for (const [k, v] of doc.counts) out.push(`| ${k} | ${v} |`)
    out.push('')
  }

  if (doc.sections.length) {
    out.push('## 目录', '')
    doc.sections.forEach((s, i) => out.push(`${i + 1}. ${s.title}`))
    out.push('')
  }

  doc.sections.forEach((s, i) => {
    out.push(`## ${i + 1}. ${s.title}`, '')
    if (s.intro) out.push(`_${s.intro}_`, '')
    for (const b of s.blocks) {
      if (b.kind === 'p') out.push(b.text, '')
      else if (b.kind === 'kv') {
        for (const [k, v] of b.rows) {
          out.push(`- **${k}**：${v.includes('\n') ? '\n' + v.split('\n').map((l) => '  ' + l).join('\n') : v}`)
        }
        out.push('')
      } else if (b.kind === 'items') {
        for (const it of b.items) {
          out.push(`### ${it.title}${it.meta ? `　*${it.meta}*` : ''}`, '')
          for (const [k, v] of it.fields) {
            out.push(`- **${k}**：${v.includes('\n') ? '\n' + v.split('\n').map((l) => '  ' + l).join('\n') : v}`)
          }
          out.push('')
        }
      } else {
        out.push(`| ${b.head.join(' | ')} |`, `| ${b.head.map(() => '---').join(' | ')} |`)
        for (const r of b.rows) out.push(`| ${r.map((c) => c.replace(/\|/g, '\\|')).join(' | ')} |`)
        out.push('')
      }
    }
  })

  out.push('---', `本设定集由《墨稿》导出 · ${stampOf(doc.generatedAt)} · 共 ${doc.sections.length} 节`)
  return out.join('\n')
}

/* ---------------- 渲染：HTML ---------------- */

const escapeHtml = (s: string): string =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const paraHtml = (v: string): string =>
  v
    .split('\n')
    .map((l) => `<p>${escapeHtml(l)}</p>`)
    .join('')

export function bibleToHtml(doc: BibleDoc): string {
  const toc = doc.sections
    .map((s, i) => `      <li><a href="#${s.id}">${i + 1}. ${escapeHtml(s.title)}</a></li>`)
    .join('\n')

  const counts = doc.counts.length
    ? `<table class="counts"><tbody>${doc.counts
        .map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(v)}</td></tr>`)
        .join('')}</tbody></table>`
    : ''

  const body = doc.sections
    .map((s, i) => {
      const parts: string[] = [`    <section id="${s.id}">`, `      <h2>${i + 1}. ${escapeHtml(s.title)}</h2>`]
      if (s.intro) parts.push(`      <p class="intro">${escapeHtml(s.intro)}</p>`)
      for (const b of s.blocks) {
        if (b.kind === 'p') parts.push(`      <p class="note">${escapeHtml(b.text)}</p>`)
        else if (b.kind === 'kv') {
          parts.push('      <dl>')
          for (const [k, v] of b.rows) parts.push(`        <dt>${escapeHtml(k)}</dt><dd>${paraHtml(v)}</dd>`)
          parts.push('      </dl>')
        } else if (b.kind === 'items') {
          for (const it of b.items) {
            parts.push(`      <article class="item">`)
            parts.push(
              `        <h3>${escapeHtml(it.title)}${it.meta ? `<span class="meta">${escapeHtml(it.meta)}</span>` : ''}</h3>`,
            )
            if (it.fields.length) {
              parts.push('        <dl>')
              for (const [k, v] of it.fields) parts.push(`          <dt>${escapeHtml(k)}</dt><dd>${paraHtml(v)}</dd>`)
              parts.push('        </dl>')
            }
            parts.push('      </article>')
          }
        } else {
          parts.push('      <table class="grid"><thead><tr>')
          for (const h of b.head) parts.push(`        <th>${escapeHtml(h)}</th>`)
          parts.push('      </tr></thead><tbody>')
          for (const r of b.rows) {
            parts.push(`        <tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`)
          }
          parts.push('      </tbody></table>')
        }
      }
      parts.push(`      <p class="back"><a href="#toc">↑ 目录</a></p>`, '    </section>')
      return parts.join('\n')
    })
    .join('\n\n')

  const css = [
    ':root{color-scheme:light dark}',
    '*{box-sizing:border-box}',
    'body{margin:0;background:#faf8f4;color:#1f1d1a;font-family:"Songti SC","Noto Serif SC",Georgia,serif;line-height:1.8;-webkit-text-size-adjust:100%}',
    'main{max-width:46rem;margin:0 auto;padding:3rem 1.25rem 6rem}',
    'header{border-bottom:1px solid #e3ddd2;padding-bottom:1.5rem;margin-bottom:2rem}',
    'h1{font-size:clamp(1.5rem,4.5vw,2rem);margin:0 0 .5rem;letter-spacing:.02em}',
    '.meta{font-size:.8rem;color:#6b655c}',
    'nav ol{list-style:none;padding:0;margin:0;columns:2;column-gap:2rem}',
    'nav li{margin:.3rem 0;break-inside:avoid}',
    'nav a{color:#0f6b62;text-decoration:none;font-size:.95rem}',
    'nav a:hover{text-decoration:underline}',
    'table.counts{border-collapse:collapse;font-size:.9rem;margin:0 0 2rem}',
    'table.counts th{text-align:left;font-weight:500;color:#6b655c;padding:.15rem 1.5rem .15rem 0}',
    'table.counts td{padding:.15rem 0;font-variant-numeric:tabular-nums}',
    'section{margin-top:3rem}',
    'h2{font-size:1.18rem;margin:0 0 1rem;padding-bottom:.5rem;border-bottom:1px solid #e3ddd2}',
    'h3{font-size:1rem;margin:1.75rem 0 .5rem}',
    'h3 .meta{font-weight:400;margin-left:.6rem}',
    'p.intro{color:#6b655c;font-size:.9rem;margin:0 0 1.25rem}',
    'p.note{font-size:.85rem;color:#6b655c}',
    'dl{display:grid;grid-template-columns:6.5rem 1fr;gap:.25rem .9rem;margin:0 0 1rem}',
    'dt{color:#6b655c;font-size:.85rem}',
    'dd{margin:0}',
    'dd p{margin:0 0 .35rem}',
    'table.grid{width:100%;border-collapse:collapse;font-size:.9rem;margin:.5rem 0 1.5rem}',
    'table.grid th,table.grid td{border:1px solid #e3ddd2;padding:.4rem .55rem;text-align:left;vertical-align:top}',
    'table.grid th{background:#f2eee6;font-weight:500}',
    'p.back{text-align:right;font-size:.75rem;margin-top:1.5rem}',
    'p.back a{color:#6b655c;text-decoration:none}',
    'footer{border-top:1px solid #e3ddd2;margin-top:4rem;padding-top:1rem;font-size:.75rem;color:#6b655c}',
    '@media (prefers-color-scheme:dark){body{background:#14120e;color:#e8e2d5}header,h2,footer{border-color:#312d26}.meta,dt,p.intro,p.note,p.back a{color:#a09889}nav a{color:#4cb8a8}table.grid th,table.grid td{border-color:#312d26}table.grid th{background:#1d1a15}}',
    '@media print{body{background:#fff;color:#000}nav{display:none}section{break-before:page}p.back{display:none}}',
  ].join('')

  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(doc.project)} · 设定集</title>`,
    `<style>${css}</style>`,
    '</head>',
    '<body>',
    '<main>',
    '<header>',
    `<h1>${escapeHtml(doc.project)} · 设定集</h1>`,
    `<div class="meta">${doc.meta.map(escapeHtml).join(' · ')}</div>`,
    '</header>',
    counts,
    '<nav id="toc"><ol>',
    toc,
    '</ol></nav>',
    body,
    `<footer>本设定集由《墨稿》导出 · ${stampOf(doc.generatedAt)} · 共 ${doc.sections.length} 节 ${doc.counts
      .map(([k, v]) => `${k} ${v}`)
      .join(' · ')}</footer>`,
    '</main>',
    '</body>',
    '</html>',
  ].join('\n')
}

/* ---------------- 渲染：DOCX ---------------- */

const XESC = escapeHtml
const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

const wRun = (text: string, rpr = ''): string =>
  `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${XESC(text)}</w:t></w:r>`

/** 一个段落；bold 用于「字段名：」，紧跟正文 */
const wPara = (runs: string, ppr = ''): string => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${runs}</w:p>`

const wField = (label: string, value: string): string => {
  const out: string[] = []
  const lines = value.split('\n').filter((l) => l.trim().length > 0)
  lines.forEach((line, i) => {
    // 首行带字段名，续行只缩进不留白：Word 里「/」比一堆空 run 干净
    const runs = (i === 0 ? wRun(`${label}：`, '<w:b/><w:sz w:val="22"/>') : wRun('')) + wRun(line, '<w:sz w:val="22"/>')
    out.push(wPara(runs, '<w:spacing w:line="320" w:lineRule="auto"/>'))
  })
  return out.join('')
}

function bibleDocxXml(doc: BibleDoc): string {
  const paras: string[] = []
  // 封面
  paras.push(wPara(wRun(doc.project + ' · 设定集', '<w:b/><w:sz w:val="52"/>'), '<w:jc w:val="center"/>'))
  if (doc.meta.length)
    paras.push(wPara(wRun(doc.meta.join(' · '), '<w:sz w:val="20"/>'), '<w:jc w:val="center"/>'))

  if (doc.counts.length) {
    paras.push(wPara(wRun('一页概览', '<w:b/><w:sz w:val="30"/>'), '<w:spacing w:before="360" w:after="120"/>'))
    for (const [k, v] of doc.counts) paras.push(wField(k, v))
  }

  doc.sections.forEach((s, i) => {
    paras.push(
      wPara(
        wRun(`${i + 1}. ${s.title}`, '<w:b/><w:sz w:val="30"/>'),
        '<w:pageBreakBefore/><w:spacing w:before="240" w:after="120"/>',
      ),
    )
    if (s.intro) paras.push(wPara(wRun(s.intro, '<w:i/><w:sz w:val="20"/>')))
    for (const b of s.blocks) {
      if (b.kind === 'p') paras.push(wPara(wRun(b.text, '<w:sz w:val="20"/>')))
      else if (b.kind === 'kv') for (const [k, v] of b.rows) paras.push(wField(k, v))
      else if (b.kind === 'items') {
        for (const it of b.items) {
          paras.push(
            wPara(
              wRun(it.title, '<w:b/><w:sz w:val="24"/>') + (it.meta ? wRun('　' + it.meta, '<w:sz w:val="18"/>') : ''),
              '<w:spacing w:before="200" w:after="60"/>',
            ),
          )
          for (const [k, v] of it.fields) paras.push(wField(k, v))
        }
      } else {
        // 表格在 DOCX 里要 tcPr/gridCol，这里退化成「表头：值 · 值」的行，保证任何 Word 都打得开
        paras.push(wPara(wRun(b.head.join(' · '), '<w:b/><w:sz w:val="20"/>'), '<w:spacing w:before="120"/>'))
        for (const r of b.rows) paras.push(wField(r[0] || '—', r.slice(1).filter(Boolean).join(' · ')))
      }
    }
  })

  paras.push(wPara(wRun(`本设定集由《墨稿》导出 · ${stampOf(doc.generatedAt)}`, '<w:sz w:val="18"/>')))
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W_NS}"><w:body>${paras.join(
    '',
  )}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1418" w:bottom="1440" w:left="1418" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr></w:body></w:document>`
}

function stylesXml(): string {
  const font = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体"/>'
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="${W_NS}"><w:docDefaults><w:rPrDefault><w:rPr>${font}<w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`
}

export function bibleToDocx(doc: BibleDoc): Uint8Array {
  const CT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`
  const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`
  const DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`
  return zipStore([
    { name: '[Content_Types].xml', data: enc.encode(CT) },
    { name: '_rels/.rels', data: enc.encode(RELS) },
    { name: 'word/document.xml', data: enc.encode(bibleDocxXml(doc)) },
    { name: 'word/styles.xml', data: enc.encode(stylesXml()) },
    { name: 'word/_rels/document.xml.rels', data: enc.encode(DOC_RELS) },
  ])
}

/* ---------------- 组装 / 读库 / 下载 ---------------- */

export type BibleFormat = 'md' | 'html' | 'docx'

export const BIBLE_FORMAT_LABEL: Record<BibleFormat, string> = {
  md: 'Markdown（.md）',
  html: 'HTML 单页（.html）',
  docx: 'Word（.docx）',
}

export function buildBibleFile(doc: BibleDoc, format: BibleFormat): BuiltFile {
  const base = `${safeName(doc.project)}-设定集-${fileStamp(doc.generatedAt)}`
  switch (format) {
    case 'md':
      return { name: base + '.md', bytes: enc.encode(bibleToMd(doc)), mime: 'text/markdown;charset=utf-8' }
    case 'html':
      return { name: base + '.html', bytes: enc.encode(bibleToHtml(doc)), mime: 'text/html;charset=utf-8' }
    case 'docx':
      return {
        name: base + '.docx',
        bytes: bibleToDocx(doc),
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }
  }
}

/** 读库组装入参。只读，不改任何表 */
export async function loadBibleInput(projectId: number): Promise<BibleInput | null> {
  const project = await db.projects.get(projectId)
  if (!project) return null
  const [direction, powerSystem, volumes, worldDims, goldenFingers, factions, characters, relations, terms, constraints, numericFacts, timeline, materials] =
    await Promise.all([
      db.direction.get(projectId),
      db.powerSystems.get(projectId),
      db.volumes.where('projectId').equals(projectId).toArray(),
      db.worldDims.where('projectId').equals(projectId).toArray(),
      db.goldenFingers.where('projectId').equals(projectId).toArray(),
      db.factions.where('projectId').equals(projectId).toArray(),
      db.characters.where('projectId').equals(projectId).toArray(),
      db.relations.where('projectId').equals(projectId).toArray(),
      db.terms.where('projectId').equals(projectId).toArray(),
      db.constraints.where('projectId').equals(projectId).toArray(),
      db.numericFacts.where('projectId').equals(projectId).toArray(),
      db.timeline.where('projectId').equals(projectId).toArray(),
      db.materials.where('projectId').equals(projectId).toArray(),
    ])
  return {
    project,
    direction,
    powerSystem,
    volumes,
    worldDims,
    goldenFingers,
    factions,
    characters,
    relations,
    terms,
    constraints,
    numericFacts,
    timeline,
    materials,
  }
}
