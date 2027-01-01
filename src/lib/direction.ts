import type { ChapterMeta, CharacterRow, DirectionProfile, Project } from '../db/types'
import { styleOf, type ManuscriptStyle } from './textSignals'
import { chapterWordsFallback } from './volumes'
import { CHANNELS } from './options'

export interface DirIssue {
  key: string
  level: 'red' | 'yellow' | 'info'
  title: string
  detail: string
  to?: string
  /** 这条结论从哪来：样本量、章号、字段，方便用户反驳 */
  evidence?: string
}

export type OneLineReason = 'empty' | 'like-only' | 'diff-only' | 'too-short' | 'auto-short' | 'manual' | 'auto'

export interface OneLineState {
  text: string
  complete: boolean
  reason: OneLineReason
}

/**  掉空白、书名号、标点后还剩多少字；用来挡住“好”“《诡秘》”这种假定位 */
function bodyLength(text: string): number {
  return text.replace(/[\s\p{P}\p{S}]/gu, '').length
}

/** 一句话定位：像什么 + 哪里不一样。complete 才是真的完成，text 只负责显示。 */
export function composeOneLineState(dir: Pick<DirectionProfile, 'likeWhat' | 'different' | 'oneLine'>): OneLineState {
  /* 老库里的 direction 行可能缺字段（v26 之前只存了部分维度）：
     这里必须空串兜底，否则正文页一进就白屏 —— 一个缺字段不该让人打不开稿子。 */
  const manual = (dir.oneLine ?? '').trim()
  if (manual) {
    const complete = bodyLength(manual) >= 12
    return { text: manual, complete, reason: complete ? 'manual' : 'too-short' }
  }
  const like = (dir.likeWhat ?? '').trim().replace(/^像[：:，,]?/, '')
  const diff = (dir.different ?? '').trim()
  if (like && diff) {
    const text = `像${like}，但${diff}`
    const complete = bodyLength(like) >= 2 && bodyLength(diff) >= 2 && bodyLength(text) >= 8
    return { text, complete, reason: complete ? 'auto' : 'auto-short' }
  }
  if (like) return { text: `像${like}`, complete: false, reason: 'like-only' }
  if (diff) return { text: diff, complete: false, reason: 'diff-only' }
  return { text: '', complete: false, reason: 'empty' }
}

/** 兼容旧调用：只要显示文本 */
export function composeOneLine(dir: Pick<DirectionProfile, 'likeWhat' | 'different' | 'oneLine'>): string {
  return composeOneLineState(dir).text
}

export interface DirectionGap {
  key: string
  label: string
  section: string
  ok: boolean
}

/** 纪律默认 3 格；分母永远是「实际槽位数」，不写死 10。 */
export const DISCIPLINE_SLOTS = 3

/**
 * 纪律槽位数：默认 3。旧数据/导入如果已经带了 4–5 条且真的写了东西，按实际条数算槽位，
 * 页面也照样渲染出这么多行——能看见、能改，分母跟着涨。
 * 末尾的空行不算槽位：用户把多出来的清空，槽位就自动收回 3 格。
 */
export function disciplineSlots(dir: DirectionProfile | undefined): number {
  const list = dir?.discipline ?? []
  let len = list.length
  while (len > DISCIPLINE_SLOTS && !(list[len - 1] ?? '').trim()) len -= 1
  return Math.max(DISCIPLINE_SLOTS, len)
}

/**
 * 方向完成度的唯一口径：6 个维度 + 1 句定位 + N 个纪律槽（N = 实际槽位数，默认 3）。
 * 页面进度、右栏体检、底部 NextStepBar、侧栏、总览、项目卡都从这里取，别再各算一套。
 */
export function directionGaps(dir: DirectionProfile | undefined): DirectionGap[] {
  const list: DirectionGap[] = [
    { key: 'pov', label: '叙事视角', section: 'sec-pov', ok: !!dir?.pov },
    { key: 'structure', label: '结构', section: 'sec-pov', ok: !!dir?.structure },
    { key: 'tone', label: '情绪基调', section: 'sec-tone', ok: !!dir?.tone },
    { key: 'style', label: '文风', section: 'sec-tone', ok: !!dir?.style },
    { key: 'pleasure', label: '主线爽点', section: 'sec-pleasure', ok: !!dir?.mainPleasure },
    { key: 'hook', label: '钩子偏好', section: 'sec-pleasure', ok: !!dir?.mainHook },
    { key: 'oneLine', label: '一句话定位', section: 'sec-formula', ok: !!dir && composeOneLineState(dir).complete },
  ]
  const slots = disciplineSlots(dir)
  for (let i = 0; i < slots; i++) {
    list.push({
      key: `discipline-${i + 1}`,
      label: `写作纪律 ${i + 1}`,
      section: 'sec-disc',
      ok: !!dir?.discipline?.[i]?.trim(),
    })
  }
  return list
}

function ratio(chapters: ChapterMeta[], pick: (c: ChapterMeta) => string, value: string): { hit: number; total: number } {
  const total = chapters.length
  const hit = chapters.filter((c) => pick(c) === value).length
  return { hit, total }
}

/** 规则拿到的一切：方向、书、细纲、人物。规则只读，不改任何字段。 */
export interface DirectionContext {
  dir: DirectionProfile
  project: Project
  chapters: ChapterMeta[]
  characters: CharacterRow[]
  /** 正文取样：句长 / 的密度 / 第一、第三人称章号；没写正文时为空 */
  manuscript?: ManuscriptStyle
}

/**
 * 一条规则 = 一个 id + 一个触发条件 + 一段带依据的结论。
 * 以前是 11 个 if 串在一个函数里，加一条就要动全函数；现在只往 DIRECTION_RULES 里追加。
 */
export interface DirectionRule {
  id: string
  when: (ctx: DirectionContext) => boolean
  issue: (ctx: DirectionContext) => DirIssue
}

const MIN_SAMPLE = 5
const MIN_LABELED = 0.8

function labeledOf(chapters: ChapterMeta[], pick: (c: ChapterMeta) => string): number {
  return chapters.filter((c) => pick(c)?.trim()).length
}

/** 样本不够时不下结论：少于 5 章、或标注率不到 80%，只给 info。 */
function sampleEnough(chapters: ChapterMeta[], pick: (c: ChapterMeta) => string): boolean {
  const total = chapters.length
  return total >= MIN_SAMPLE && labeledOf(chapters, pick) / total >= MIN_LABELED
}

function countBy(chapters: ChapterMeta[], pick: (c: ChapterMeta) => string): Map<string, number> {
  const m = new Map<string, number>()
  for (const c of chapters) {
    const v = pick(c)?.trim()
    if (v) m.set(v, (m.get(v) ?? 0) + 1)
  }
  return m
}

function topCount(chapters: ChapterMeta[], pick: (c: ChapterMeta) => string): { value: string; count: number; share: number } | null {
  const labeled = labeledOf(chapters, pick)
  if (!labeled) return null
  const m = countBy(chapters, pick)
  let best: { value: string; count: number } | null = null
  for (const [value, count] of m) {
    if (!best || count > best.count) best = { value, count }
  }
  return best ? { ...best, share: best.count / labeled } : null
}

const tagsOf = (project: Project): string[] => (project.tags ?? []).filter((x) => typeof x === 'string')
const tagHas = (project: Project, word: string): string | undefined =>
  tagsOf(project).find((t) => t.replace(/\s/g, '').toUpperCase().includes(word.toUpperCase()))

const PLEASURE_PICK = (c: ChapterMeta) => c.pleasureType ?? ''
const HOOK_PICK = (c: ChapterMeta) => c.hookType ?? ''

const chapterList = (arr: number[], limit = 5): string => {
  const shown = arr.slice(0, limit).join('、')
  return arr.length > limit ? `第 ${shown} 章等 ${arr.length} 章` : `第 ${shown} 章`
}

/**
 * 规则表。
 *
 * 三条硬约束：
 * 1. 每条都带 evidence：说清是哪几章、哪个标签、哪个字段，用户能反驳。
 * 2. 每条都给 to：告诉人下一步 哪一页。
 * 3. 能算错的宁可降级：样本不足给 info，语义不清的（如反派降智）不进这张表。
 */
export const DIRECTION_RULES: DirectionRule[] = [
  {
    id: 'pleasure-sample',
    when: (c) => !!c.dir.mainPleasure && c.chapters.length > 0 && !sampleEnough(c.chapters, PLEASURE_PICK),
    issue: ({ chapters }) => {
      const total = chapters.length
      const labeled = labeledOf(chapters, PLEASURE_PICK)
      return {
        key: 'pleasure-sample',
        level: 'info',
        title:
          total < MIN_SAMPLE
            ? `细纲只有 ${total} 章，暂不判断爽点是否漂移`
            : `爽点样本不足：已标 ${labeled}/${total} 章`,
        detail:
          total < MIN_SAMPLE
            ? '至少 5 章、并且 80% 以上的章标了爽点类型，才适合拿方向和细纲对账。'
            : '先把细纲的爽点类型补齐，再判断“方向”和“执行”是否对不上；现在下结论会冤枉人。',
        to: '/chapters',
        evidence: `依据：细纲 ${total} 章，已标 ${labeled} 章`,
      }
    },
  },
  {
    id: 'pleasure-drift',
    when: (c) =>
      !!c.dir.mainPleasure &&
      c.chapters.length > 0 &&
      sampleEnough(c.chapters, PLEASURE_PICK) &&
      (ratio(c.chapters, PLEASURE_PICK, c.dir.mainPleasure).hit / c.chapters.length) < 0.25,
    issue: ({ dir, chapters }) => {
      const { hit, total } = ratio(chapters, PLEASURE_PICK, dir.mainPleasure!)
      const share = hit / total
      return {
        key: 'pleasure-drift',
        level: 'yellow',
        title: `主线爽点是「${dir.mainPleasure}」，但细纲里只有 ${hit}/${total} 章是它（${Math.round(share * 100)}%）`,
        detail:
          hit === 0
            ? '一章都没有。方向写在纸上，执行已经跑到别的路上——读者记住的往往是细纲里的实际事件，不是方向页的口号。'
            : '方向和执行不是一回事。要么改方向承认这本主要靠别的爽点，要么改细纲把主线爽点补回来。',
        to: '/chapters',
        evidence: `依据：${hit}/${total} 章标了「${dir.mainPleasure}」`,
      }
    },
  },
  {
    id: 'hook-sample',
    when: (c) => !!c.dir.mainHook && c.chapters.length > 0 && !sampleEnough(c.chapters, HOOK_PICK),
    issue: ({ chapters }) => {
      const total = chapters.length
      const labeled = labeledOf(chapters, HOOK_PICK)
      return {
        key: 'hook-sample',
        level: 'info',
        title:
          total < MIN_SAMPLE
            ? `细纲只有 ${total} 章，暂不判断钩子是否漂移`
            : `钩子样本不足：已标 ${labeled}/${total} 章`,
        detail:
          total < MIN_SAMPLE
            ? '至少 5 章、并且 80% 以上的章标了钩子类型，才适合拿偏好和细纲对账。'
            : '先把细纲的钩子类型补齐，再判断“偏好”和“执行”是否对不上；现在下结论会冤枉人。',
        to: '/chapters',
        evidence: `依据：细纲 ${total} 章，已标 ${labeled} 章`,
      }
    },
  },
  {
    id: 'hook-drift',
    when: (c) =>
      !!c.dir.mainHook &&
      c.chapters.length > 0 &&
      sampleEnough(c.chapters, HOOK_PICK) &&
      (ratio(c.chapters, HOOK_PICK, c.dir.mainHook).hit / c.chapters.length) < 0.3,
    issue: ({ dir, chapters }) => {
      const { hit, total } = ratio(chapters, HOOK_PICK, dir.mainHook!)
      return {
        key: 'hook-drift',
        level: 'yellow',
        title: `钩子偏好是「${dir.mainHook}」，细纲里只有 ${hit}/${total} 章（${Math.round((hit / total) * 100)}%）`,
        detail: '每章都换钩子类型不算错，但偏好说明你最擅长哪种。低于 30% 通常意味着你在硬写不擅长的。',
        to: '/chapters',
        evidence: `依据：${hit}/${total} 章标了「${dir.mainHook}」`,
      }
    },
  },
  {
    id: 'hook-monotone',
    when: (c) => c.chapters.length > 0 && sampleEnough(c.chapters, HOOK_PICK) && (topCount(c.chapters, HOOK_PICK)?.share ?? 0) > 0.7,
    issue: ({ chapters }) => {
      const top = topCount(chapters, HOOK_PICK)!
      const labeled = labeledOf(chapters, HOOK_PICK)
      return {
        key: 'hook-monotone',
        level: 'yellow',
        title: `钩子 ${top.count}/${labeled} 章都是「${top.value}」（${Math.round(top.share * 100)}%）：读者会疲劳`,
        detail:
          '同一类钩子连着用，读者能预判“这章结尾又要出事”，悬念就变成流程。换一次类型不是背叛方向，是给节奏换气。',
        to: '/chapters',
        evidence: `依据：已标 ${labeled} 章里，「${top.value}」${top.count} 章，其余 ${labeled - top.count} 章`,
      }
    },
  },
  {
    id: 'cast-thin',
    when: (c) => c.dir.structure === '群像多线' && c.characters.filter((x) => !!x.role).length < 3,
    issue: ({ characters }) => {
      const functional = characters.filter((c) => c.role && c.role !== '').length
      return {
        key: 'cast-thin',
        level: 'yellow',
        title: `结构选了「群像多线」，但只有 ${functional} 个有功能位的人物`,
        detail: '群像至少 3 条能独立推进的线。人物不够就去 ③ 设定补，否则写到 30 章会只剩主角一个人在说话。',
        to: '/setting',
        evidence: `依据：人物表里 ${functional} 个角色有功能位`,
      }
    },
  },
  {
    // 口径从 CHANNELS 里读：频道名换了、上限改了，这条自己跟着走，不再写死某一个频道
    id: 'channel-words',
    when: (c) => {
      const def = CHANNELS.find((x) => x.value === c.project.channel)
      const cap = def?.chapterWordsMax
      return !!cap && (c.project.chapterWords ?? 0) > cap
    },
    issue: ({ project }) => {
      const def = CHANNELS.find((x) => x.value === project.channel)
      const cap = def?.chapterWordsMax ?? 0
      return {
        key: 'channel-words',
        level: 'yellow',
        title: `频道是「${project.channel}」，单章却定在 ${project.chapterWords} 字`,
        detail: `「${project.channel}」的单章口径是 ${def?.chapterHint ?? ''}；超过 ${cap} 字通常更容易拉低完读率。`,
        to: '/setup',
        evidence: `依据：频道 ${project.channel}，单章 ${project.chapterWords} 字（阈值 ${cap}）`,
      }
    },
  },
  {
    id: 'pov-struct-clash',
    when: (c) => c.dir.pov === '第一人称' && (c.dir.structure === '群像多线' || c.dir.structure === '双线并行'),
    issue: ({ dir }) => ({
      key: 'pov-struct-clash',
      level: 'red',
      title: `第一人称配「${dir.structure}」：视角不够用`,
      detail:
        '第一人称只能写「我」看见、听见、猜到的事。另一条线的戏要么靠转述，要么硬切出 ——一硬切，读者很容易出戏。要么换成第三人称限知，要么把结构压回单线。',
      to: '#sec-pov',
      evidence: `依据：视角 第一人称，结构 ${dir.structure}`,
    }),
  },
  {
    id: 'pov-limited-multiline',
    when: (c) =>
      c.dir.pov === '第三人称限知' && (c.dir.structure === '群像多线' || c.dir.structure === '双线并行'),
    issue: ({ dir }) => ({
      key: 'pov-limited-multiline',
      level: 'yellow',
      title: `「第三人称限知」配「${dir.structure}」：每条线都要有一个固定视角人物`,
      detail:
        '限知不是只能写一个人，但每条线都得有一个“只知道自己那点事”的视角人物，否则另一条线只能靠转述。先给每条线定一个常驻视角，再开写。',
      to: '#sec-pov',
      evidence: `依据：视角 第三人称限知，结构 ${dir.structure}`,
    }),
  },
  {
    id: 'multiline-short-book',
    when: (c) =>
      (c.dir.structure === '群像多线' || c.dir.structure === '双线并行') &&
      (c.project.targetWords ?? 0) > 0 &&
      (c.project.targetWords ?? 0) < 300000,
    issue: ({ dir, project }) => {
      const target = project.targetWords ?? 0
      const per = chapterWordsFallback(project.chapterWords)
      const chapters = Math.round(target / per)
      return {
        key: 'multiline-short-book',
        level: 'yellow',
        title: `「${dir.structure}」配 ${Math.round(target / 10000)} 万字：篇幅撑不起多线`,
        detail: `多线要各自铺人物、各自给危机，${Math.round(target / 10000)} 万字只够 ${chapters} 章，摊到每条线上不到 ${Math.round(chapters / 3)} 章。要么加篇幅，要么压回单线。`,
        to: '/setup',
        evidence: `依据：目标 ${target.toLocaleString()} 字，单章 ${per} 字 ≈ ${chapters} 章`,
      }
    },
  },
  {
    id: 'tag-cast-single',
    when: (c) => !!tagHas(c.project, '群像') && c.dir.structure === '单线推进',
    issue: ({ project, dir }) => ({
      key: 'tag-cast-single',
      level: 'red',
      title: `标签写了「${tagHas(project, '群像')}」，结构却是「单线推进」`,
      detail:
        '标签是给读者的承诺：写了群像，读者等着看多个人各自的目标和交汇。结构却是单线，正文只能围着一个人转，评价区第一条就会是“说好的群像呢”。二选一：改结构，或 掉群像标签。',
      to: '/setup',
      evidence: `依据：标签含「群像」，结构 ${dir.structure}`,
    }),
  },
  {
    id: 'no-cp-romance',
    when: (c) =>
      !!tagHas(c.project, '无CP') &&
      (c.dir.mainPleasure === '情感' || c.dir.tone === '言情' || !!tagHas(c.project, '言情')),
    issue: ({ project, dir }) => ({
      key: 'no-cp-romance',
      level: 'red',
      title: '标签「无 CP」配情感线：读者预期会错',
      detail:
        '无 CP 的读者是明确来避感情线的。主线爽点写“情感”，或标签带言情，等于在两拨读者之间摇摆：想看感情的嫌少，不想看的嫌多。要么改标签，要么把感情线降成副线并说清楚。',
      to: '/setup',
      evidence: `依据：标签 ${tagsOf(project).join('、') || '（空）'}；主线爽点 ${dir.mainPleasure || '（未定）'}；基调 ${dir.tone || '（未定）'}`,
    }),
  },
  {
    id: 'pleasure-not-mode',
    when: (c) =>
      !!c.dir.mainPleasure &&
      c.chapters.length > 0 &&
      sampleEnough(c.chapters, PLEASURE_PICK) &&
      (ratio(c.chapters, PLEASURE_PICK, c.dir.mainPleasure).hit / c.chapters.length) >= 0.25 &&
      (topCount(c.chapters, PLEASURE_PICK)?.value ?? '') !== c.dir.mainPleasure,
    issue: ({ dir, chapters }) => {
      const top = topCount(chapters, PLEASURE_PICK)!
      const { hit, total } = ratio(chapters, PLEASURE_PICK, dir.mainPleasure!)
      return {
        key: 'pleasure-not-mode',
        level: 'yellow',
        title: `主线爽点是「${dir.mainPleasure}」，但细纲里最多的是「${top.value}」（${top.count}/${total} 章）`,
        detail:
          '主线爽点不一定是出现最多的那种，但最多的那种才是读者实际在追的。要么承认这本主要靠它、把方向改过来，要么把主线爽点的章数提到第一。',
        to: '/chapters',
        evidence: `依据：「${top.value}」${top.count}/${total} 章，主线「${dir.mainPleasure}」${hit}/${total} 章`,
      }
    },
  },
  {
    id: 'tone-style-drag',
    when: (c) => c.dir.tone === '爽感优先' && c.dir.style === '细节铺陈',
    issue: ({ dir }) => ({
      key: 'tone-style-drag',
      level: 'yellow',
      title: '「爽感优先」配「细节铺陈」：一个催快，一个要慢',
      detail: '爽点靠密度，铺陈靠留白，两样一起用通常是两头不落地。要么文风改成白描快节奏，要么承认这本其实是细节流、爽点做辅助。',
      to: '#sec-tone',
      evidence: `依据：基调 ${dir.tone}，文风 ${dir.style}`,
    }),
  },
  {
    id: 'tone-pleasure-leak',
    when: (c) => c.dir.tone === '悬疑压迫' && c.dir.mainPleasure === '打脸',
    issue: ({ dir }) => ({
      key: 'tone-pleasure-leak',
      level: 'yellow',
      title: '「悬疑压迫」配「打脸」：爽得太早会泄底',
      detail: '悬疑靠信息差撑住读者的不安，打脸需要明牌的对手和见证者。不是不能写，但每次打脸都在交底——数一下你有多少底可以交。',
      to: '#sec-tone',
      evidence: `依据：基调 ${dir.tone}，主线爽点 ${dir.mainPleasure}`,
    }),
  },
  {
    id: 'tone-pleasure-weak',
    when: (c) => c.dir.tone === '克制写实' && (c.dir.mainPleasure === '升级' || c.dir.mainPleasure === '打脸'),
    issue: ({ dir }) => ({
      key: 'tone-pleasure-weak',
      level: 'yellow',
      title: `「克制写实」配「${dir.mainPleasure}」：爽点会被写没`,
      detail: '克制写实要压夸张、压巧合，而升级和打脸都靠「明显的反差」。两条一起走，最后往往是爽点不够、写实也不够。',
      to: '#sec-tone',
      evidence: `依据：基调 ${dir.tone}，主线爽点 ${dir.mainPleasure}`,
    }),
  },
  {
    id: 'style-tone-clash',
    when: (c) => c.dir.style === '文青叙述' && c.dir.tone === '爽感优先',
    issue: ({ dir }) => ({
      key: 'style-tone-clash',
      level: 'yellow',
      title: '「文青叙述」配「爽感优先」：语言会拖慢爽点',
      detail: '文青的卖点是语言本身，爽文的卖点是节奏。想两头占，通常是语言变啰嗦、爽点变温吞。选一个当主卖点。',
      to: '#sec-tone',
      evidence: `依据：文风 ${dir.style}，基调 ${dir.tone}`,
    }),
  },
  {
    id: 'pov-first-third-mix',
    when: (c) =>
      c.dir.pov === '第一人称' &&
      !!c.manuscript &&
      c.manuscript.chapters >= 3 &&
      c.manuscript.thirdChapters.length >= 2 &&
      c.manuscript.thirdChapters.length / c.manuscript.chapters >= 0.25,
    issue: ({ manuscript }) => ({
      key: 'pov-first-third-mix',
      level: 'yellow',
      title: `视角漂移：方向写「第一人称」，${chapterList(manuscript!.thirdChapters)}的叙述像第三人称`,
      detail:
        '第一人称能写「我」看不见的事，只能靠转述；但整章用「他 / 她」推进，读者会以为换了叙述者。先确认这几章是不是硬切了视角，或者把叙述拉回「我」。',
      to: '/manuscript',
      evidence: `依据：有正文 ${manuscript!.chapters} 章，其中 ${manuscript!.thirdChapters.length} 章第三人称叙述占优（${chapterList(manuscript!.thirdChapters)}）`,
    }),
  },
  {
    id: 'pov-third-first-mix',
    when: (c) =>
      (c.dir.pov === '第三人称限知' || c.dir.pov === '第三人称全知') &&
      !!c.manuscript &&
      c.manuscript.chapters >= 3 &&
      c.manuscript.firstChapters.length >= 2 &&
      c.manuscript.firstChapters.length / c.manuscript.chapters >= 0.25,
    issue: ({ dir, manuscript }) => ({
      key: 'pov-third-first-mix',
      level: 'yellow',
      title: `视角漂移：方向写「${dir.pov}」，${chapterList(manuscript!.firstChapters)}的叙述像第一人称`,
      detail:
        '第三人称里的「我」如果只是角色台词，不算漂移；但整章引号外都在用「我」推进，就是叙述视角换了。要么把这几章改成第三人称，要么承认这本是双视角。',
      to: '/manuscript',
      evidence: `依据：有正文 ${manuscript!.chapters} 章，其中 ${manuscript!.firstChapters.length} 章第一人称叙述占优（${chapterList(manuscript!.firstChapters)}）`,
    }),
  },
  {
    id: 'style-fast-slow',
    when: (c) =>
      c.dir.style === '白描快节奏' &&
      !!c.manuscript &&
      c.manuscript.chapters >= 3 &&
      c.manuscript.avgSentence >= 38,
    issue: ({ manuscript }) => ({
      key: 'style-fast-slow',
      level: 'yellow',
      title: `文风漂移：方向写「白描快节奏」，正文平均句长 ${manuscript!.avgSentence} 字`,
      detail:
        '白描快节奏靠短句推进，通常 25–35 字一句；超过 38 字，读者要在一个句子里等太久，节奏会变沉。先挑几段最长的拆成两句，再判断是不是方向该改。',
      to: '/manuscript',
      evidence: `依据：${manuscript!.chapters} 章正文，按字数加权平均句长 ${manuscript!.avgSentence} 字（阈值 38）`,
    }),
  },
  {
    id: 'style-detail-thin',
    when: (c) =>
      c.dir.style === '细节铺陈' &&
      !!c.manuscript &&
      c.manuscript.chapters >= 3 &&
      (c.manuscript.avgSentence <= 20 || c.manuscript.dePer100 < 1.8),
    issue: ({ manuscript }) => ({
      key: 'style-detail-thin',
      level: 'yellow',
      title: `文风漂移：方向写「细节铺陈」，正文平均句长 ${manuscript!.avgSentence} 字、「的」字密度 ${manuscript!.dePer100}/百字`,
      detail:
        '细节铺陈靠长句、修饰和感官描写撑住场景。句长偏短、「的」字密度过低，通常说明正文写成了事件提纲，而不是可停留的场景。挑一章补三处感官细节试试。',
      to: '/manuscript',
      evidence: `依据：${manuscript!.chapters} 章正文，平均句长 ${manuscript!.avgSentence} 字（阈值 ≤20）、「的」字 ${manuscript!.dePer100}/百字（阈值 <1.8）`,
    }),
  },
]

/**
 * 方向一致性：这一页的「机器部分」。
 * 只查两类事：方向自相矛盾，方向和已经写下的执行不一致。
 * 规则本身在 DIRECTION_RULES；这里只负责「方向没填就不查」和「按严重度排序」。
 */
export function directionIssues(
  dir: DirectionProfile | undefined,
  project: Project,
  chapters: ChapterMeta[],
  characters: CharacterRow[],
  manuscript?: ManuscriptStyle,
): DirIssue[] {
  if (!dir) return []
  /* 老库的 direction 行可能缺字段：这里少一个 ?? '' 就是正文页白屏。
     这条以前只在页面里被调用，一缺字段整页起不来 —— 补兜底比修页面便宜。 */
  const touched =
    [dir.pov, dir.structure, dir.tone, dir.style, dir.mainPleasure, dir.mainHook, dir.likeWhat, dir.different, dir.oneLine].some(
      (v) => !!(v ?? '').trim(),
    ) || (dir.discipline ?? []).some((v) => !!(v ?? '').trim())
  if (!touched) return []

  const ctx: DirectionContext = { dir, project, chapters, characters, manuscript }
  return DIRECTION_RULES.filter((r) => r.when(ctx)).map((r) => r.issue(ctx))
}

/**
 * 方向状态：全产品唯一入口。
 *
 * 以前页头、右栏、底部条、总览、侧栏、项目卡各算一套，同一本书能同时显示
 * 8/10、8/10、7/8、done、not done。现在只在这里算一次，谁要显示谁取。
 *
 * 三条线必须分清：
 * - completion：填了几格（分子分母同源，total = 实际槽位数）
 * - blocking：红线——方向自相矛盾，必须改，挡住下一步
 * - warnings：黄线——可能有问题，只提醒，不阻断（样本不足的 info 更不阻断）
 *
 * done 的定义只有一句：槽位填满 且 没有红线。
 */
export interface DirectionStatus {
  gaps: DirectionGap[]
  completion: { done: number; total: number }
  blocking: DirIssue[]
  warnings: DirIssue[]
  info: DirIssue[]
  /** 全部检查项，已按 红 > 黄 > 灰 排好 */
  issues: DirIssue[]
  /** 唯一「完成」定义：填满且无红线。黄线只提醒。 */
  done: boolean
}

const SEVERITY: Record<DirIssue['level'], number> = { red: 0, yellow: 1, info: 2 }

export function getDirectionStatus(
  dir: DirectionProfile | undefined,
  project: Project | undefined,
  chapters: ChapterMeta[] = [],
  characters: CharacterRow[] = [],
  manuscript?: ManuscriptStyle,
): DirectionStatus {
  const gaps = directionGaps(dir)
  const raised = project ? directionIssues(dir, project, chapters, characters, manuscript) : []
  const issues = [...raised].sort((a, b) => SEVERITY[a.level] - SEVERITY[b.level])
  const doneCount = gaps.filter((g) => g.ok).length
  const total = gaps.length
  const blocking = issues.filter((i) => i.level === 'red')
  const warnings = issues.filter((i) => i.level === 'yellow')
  const info = issues.filter((i) => i.level === 'info')
  return {
    gaps,
    completion: { done: doneCount, total },
    blocking,
    warnings,
    info,
    issues,
    done: total > 0 && doneCount === total && blocking.length === 0,
  }
}

/** 只要分子分母时的快捷方式：与 getDirectionStatus 同源 */
export function directionProgress(dir: DirectionProfile | undefined): { done: number; total: number } {
  const gaps = directionGaps(dir)
  return { done: gaps.filter((g) => g.ok).length, total: gaps.length }
}

/** 从已经带 signals 的章节元数据汇总正文取样，供一致性规则使用 */
export function manuscriptStyleOf(chapters: ChapterMeta[] | undefined): ManuscriptStyle {
  return styleOf(chapters ?? [])
}



