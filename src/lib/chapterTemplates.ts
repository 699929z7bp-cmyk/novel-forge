/**
 * 单章细纲模板与范例：给新书作者对照填写一章该写什么粒度。
 * 只作参照提示，不自动写库；范例是「填好长什么样」的样本，不是必须照搬的剧情。
 */

export interface ChapterTemplate {
  key: string
  label: string
  /** 一句话适用场景 */
  blurb: string
  /** 各字段该写什么的引导句，用作占位提示 */
  hints: { goal: string; conflict: string; hook: string; pleasure: string }
  /** 填好的一章范例，供空态对照 */
  example: {
    title: string
    goal: string
    conflict: string
    hookType: string
    pleasureType: string
  }
}

export const CHAPTER_TEMPLATES: ChapterTemplate[] = [
  {
    key: 'xuanhuan',
    label: '玄幻 / 仙侠',
    blurb: '一章一个推进：境界、资源或关系往前推一步。',
    hints: {
      goal: '这一章主角要达成什么小目标（突破、夺宝、解围）',
      conflict: '谁或什么挡住他，压力来自同门、仇敌还是天地规则',
      hook: '章末留一个牵住下一章的悬念或新危机',
      pleasure: '这一章给读者的爽点：打脸、升级、获得或揭秘',
    },
    example: {
      title: '炼丹房受辱',
      goal: '主角争到炼丹房名额，练出一炉聚气丹。',
      conflict: '外门弟子克扣药材、当众讥讽，主角修为暂压对方一头。',
      hookType: '危机',
      pleasureType: '升级',
    },
  },
  {
    key: 'dushi',
    label: '都市 / 现实',
    blurb: '一章一个局面：问题抛出、交锋、留下后手。',
    hints: {
      goal: '这一章主角要把哪件事推进到哪一步',
      conflict: '对手、规则或资源缺口卡在哪',
      hook: '章末露出的下一个机会或新麻烦',
      pleasure: '这一章的爽点：反击、翻盘、获得机会或情感回应',
    },
    example: {
      title: '汇报会翻盘',
      goal: '主角在汇报会上用实地数据否决对手的替代方案。',
      conflict: '老员工拆台、合作方态度暧昧，方案一度被压下去。',
      hookType: '反转',
      pleasureType: '打脸',
    },
  },
  {
    key: 'xuanyi',
    label: '悬疑 / 规则怪谈',
    blurb: '一章逼近一条线索，藏一个不对劲的细节。',
    hints: {
      goal: '这一章主角查清什么规则或旧案的哪一环',
      conflict: '哪条规则或哪个人在阻止他接近真相',
      hook: '章末抛出的新疑点或下一条规则',
      pleasure: '这一章的解谜感：揭秘、信息差反转或脱身',
    },
    example: {
      title: '第四条字条',
      goal: '主角对照三户失踪前的字条，拼出被删掉的那条规则。',
      conflict: '物业要求夜里十点后不许开门，邻居各说各话，线索互相矛盾。',
      hookType: '新信息',
      pleasureType: '揭秘',
    },
  },
  {
    key: 'yanqing',
    label: '言情 / 情感',
    blurb: '一章一段关系的推进或拉扯，情绪有起落。',
    hints: {
      goal: '这一章两人关系要走到哪一步',
      conflict: '性格、误会或外部阻碍卡在哪',
      hook: '章末留下的新误会或下一段考验',
      pleasure: '这一章的情感满足：心动、和解、守护或名分',
    },
    example: {
      title: '雨夜说开',
      goal: '被困雨夜，两人把藏了很久的那句话说开。',
      conflict: '旧误会没解开，旁人从中传话，两人越躲越远。',
      hookType: '承诺',
      pleasureType: '情感',
    },
  },
]

/** 按题材粗选默认模板；匹配不到回退第一条 */
export function pickChapterTemplate(genreGroup?: string, subGenres: string[] = []): ChapterTemplate {
  const hay = `${genreGroup ?? ''} ${subGenres.join(' ')}`
  const hit = CHAPTER_TEMPLATES.find(
    (t) => hay.includes(t.label.slice(0, 2)) || hay.includes(t.key) || t.label.includes(hay.trim()),
  )
  return hit ?? CHAPTER_TEMPLATES[0]
}
