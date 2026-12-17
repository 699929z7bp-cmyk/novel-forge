/**
 * 卷纲模板与范例：给新书作者对照填写四件事。
 * 只作参照提示，不自动写库；范例是「填好长什么样」的样本，不是必须照搬的剧情。
 */

export interface VolumeTemplate {
  key: string
  label: string
  /** 一句话适用场景 */
  blurb: string
  /** 四件事各自该写什么的引导句，用作输入框占位提示 */
  hints: { goal: string; conflict: string; climax: string; hook: string }
  /** 填好的一卷范例，供对照 */
  example: { title: string; goal: string; conflict: string; climax: string; hook: string }
}

export const VOLUME_TEMPLATES: VolumeTemplate[] = [
  {
    key: 'xuanhuan',
    label: '玄幻 / 仙侠',
    blurb: '升级压境、宗门恩怨、境界突破，一卷一个台阶。',
    hints: {
      goal: '这一卷主角要站稳什么境界 / 拿到什么位置',
      conflict: '同门、敌对势力或天地规则压在哪',
      climax: '卷末靠什么大战 / 突破把压力推到顶',
      hook: '突破后露出的新地图 / 新仇敌',
    },
    example: {
      title: '青玄立足',
      goal: '主角在青玄宗从外门挤进内门，站稳脚跟。',
      conflict: '内门弟子排挤、资源被抢，练气九层迟迟破不了境。',
      climax: '宗门小比上，主角以练气九层硬撼筑基弟子，夺下前三。',
      hook: '小比第一名奖励的秘境入口，只在夜里开启。',
    },
  },
  {
    key: 'dushi',
    label: '都市 / 现实',
    blurb: '职场、商战、都市异能，一卷一个局面的打开与收场。',
    hints: {
      goal: '这一卷主角要把哪件事做成 / 坐到什么位置',
      conflict: '对手、规则或资源缺口卡在哪',
      climax: '卷末靠哪场谈判 / 反击把局面翻过来',
      hook: '收场后露出的下一个机会或新麻烦',
    },
    example: {
      title: '旧城立足',
      goal: '主角接下旧城项目，先在公司内部证明自己能扛事。',
      conflict: '老员工拆台、预算被砍，合作方态度暧昧。',
      climax: '项目汇报会上，主角拿出实地数据，当场否决对手的替代方案。',
      hook: '合作方私下递来一份没人敢接的旧账。',
    },
  },
  {
    key: 'xuanyi',
    label: '悬疑 / 规则怪谈',
    blurb: '规则压迫、线索推进，一卷一个谜题的逼近与揭破。',
    hints: {
      goal: '这一卷主角要查清什么规则 / 旧案',
      conflict: '哪条规则或哪个人在阻止他接近真相',
      climax: '卷末靠哪条线索 / 对峙把谜团揭开一角',
      hook: '揭破后牵出的下一条规则 / 下一个受害者',
    },
    example: {
      title: '住户规则',
      goal: '主角查清 404 住户连续失踪的共同点。',
      conflict: '物业要求他夜里十点后不许开门，邻居各说各话。',
      climax: '主角对照三户失踪前留下的字条，拼出那条被删掉的规则。',
      hook: '字条最后一行，写着他自己的房号。',
    },
  },
  {
    key: 'yanqing',
    label: '言情 / 情感',
    blurb: '关系拉扯、误会与推进，一卷一段情感曲线的起落。',
    hints: {
      goal: '这一卷两人关系要走到哪一步',
      conflict: '性格、误会、外部阻碍卡在哪',
      climax: '卷末靠哪场坦白 / 事件把情绪推到顶',
      hook: '情绪落点后留下的新悬念 / 下一段考验',
    },
    example: {
      title: '同桌误会',
      goal: '主角和他从针锋相对走到愿意听对方说话。',
      conflict: '旧误会没解开，旁人从中传话，两人越躲越远。',
      climax: '雨夜同班被困，两人把藏了很久的那句话说开。',
      hook: '他临走留下的伞，伞柄上刻着另一个人的名字。',
    },
  },
]

/** 按题材粗选默认模板；匹配不到回退第一条 */
export function pickTemplate(genreGroup?: string, subGenres: string[] = []): VolumeTemplate {
  const hay = `${genreGroup ?? ''} ${subGenres.join(' ')}`
  const hit = VOLUME_TEMPLATES.find(
    (t) => hay.includes(t.label.slice(0, 2)) || hay.includes(t.key) || t.label.includes(hay.trim()),
  )
  return hit ?? VOLUME_TEMPLATES[0]
}
