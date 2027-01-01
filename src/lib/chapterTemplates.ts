/**
 * 单章细纲模板与范例：给新书作者对照填写一章该写什么粒度。
 * 只作参照提示，不自动写库；范例是「填好长什么样」的样本，不是必须照搬的剧情。
 *
 * 题材适配（见 genreProfile.ts）：每套模板写明自己服务哪些大类，
 * 细纲页只取本书大类命中的那一套；命不中就用「通用」这套中性范例，
 * 绝不能让玄幻的「炼丹房受辱」出现在历史或言情的空态里。
 */

export interface ChapterTemplate {
  key: string
  label: string
  /** 服务哪些具体题材（与 options.ts 的 SUB_GENRES 原值同名）；空数组 = 通用兜底 */
  groups: string[]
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
    label: '玄幻 / 奇幻',
    groups: ['玄幻', '奇幻', '魔幻'],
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
    groups: ['现代都市', '职场', '娱乐圈', '校园', '现实向社会题材'],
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
    groups: ['悬疑', '灵异/志怪', '本格推理', '社会派推理', '探案/刑侦', '冒险探秘'],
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
    label: '古言 / 情感',
    groups: ['古言/古代世俗'],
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
  {
    key: 'lishi',
    label: '历史 / 古代',
    groups: ['历史（正史向）', '历史架空', '权谋'],
    blurb: '一章一桩事：局势往前挪一寸，代价落到具体的人身上。',
    hints: {
      goal: '这一章谁要办成哪件事（送信、查账、夺一个位置）',
      conflict: '规矩、上级、同僚或敌国卡在哪，谁在拖',
      hook: '章末冒出的新变数（上头换人、密令、被翻出的旧账）',
      pleasure: '这一章的历史感：破局、扳倒、立功或看清一盘棋',
    },
    example: {
      title: '驿卒夜奔',
      goal: '主角把一封被扣下的军情连夜送到下一驿，换回一枚路引。',
      conflict: '上司装病不签、巡按的人守在门口，路引昨日已过期。',
      hookType: '危机',
      pleasureType: '获得',
    },
  },
  {
    key: 'kehuan',
    label: '科幻',
    groups: ['科幻', '末世/灾变'],
    blurb: '一章一个变量：把设定推进一步，同时把代价写清。',
    hints: {
      goal: '这一章要解决哪个技术或生存问题（修好、逃出、拿到数据）',
      conflict: '物理条件、权限或人卡在哪，谁不肯授权',
      hook: '章末露出的新异常或不允许问的问题',
      pleasure: '这一章的科幻感：破题、反制、看见更大的东西',
    },
    example: {
      title: '舱压归零',
      goal: '主角在泄漏的舱段里关掉主阀，顺手拷出事故日志。',
      conflict: '总控不给人手动权限，判定为高危操作，舱门锁死。',
      hookType: '新信息',
      pleasureType: '揭秘',
    },
  },
  {
    key: 'youxi',
    label: '游戏 / 虚拟',
    groups: ['游戏', '竞技', '无限流'],
    blurb: '一章一轮：拿下一个关口，机制与代价一起交代。',
    hints: {
      goal: '这一章要通关什么（副本、赛事、版本目标）',
      conflict: '机制、队友或对手卡在哪，谁掉线谁反水',
      hook: '章末出现的新版本、新规则或新对手',
      pleasure: '这一章的爽点：操作、翻盘、掉落或被认可',
    },
    example: {
      title: '维护前三小时',
      goal: '主角在停服维护前打完最后一轮，拿下赛季名额。',
      conflict: '主力掉线、副本机制临时改版，队长只想保平。',
      hookType: '承诺',
      pleasureType: '升级',
    },
  },
  {
    key: 'yansheng',
    label: '穿书 / 快穿',
    groups: ['穿书/穿游', '快穿'],
    blurb: '一章一个交集：让原作的人第一次正眼看你的主角。',
    hints: {
      goal: '这一章主角要在原作哪条线里插进哪一步',
      conflict: '原作的既定事实、时间点或人物立场卡在哪',
      hook: '章末抛出的新分歧或原作没交代的空白',
      pleasure: '这一章的满足：被看见、改写一处、补上一个洞',
    },
    example: {
      title: '不相干的第三个人',
      goal: '主角在原作那场雨里多站了一会儿，让那位主角第一次问他名字。',
      conflict: '原作写死了这个时间点，主角不能提前认识任何人。',
      hookType: '危机',
      pleasureType: '揭秘',
    },
  },
  {
    key: 'wuxia',
    label: '武侠 / 江湖',
    groups: ['武侠'],
    blurb: '一章一场交锋：名分、恩怨、规矩三者动一个，代价当场兑付。',
    hints: {
      goal: '这一章主角要了断哪桩事（赴约、救人、夺回一样东西）',
      conflict: '哪条江湖规矩、哪家门派或哪位仇家挡在前面',
      hook: '章末递来的帖子、留下的伤或翻出的旧恩怨',
      pleasure: '这一章的江湖气：一招压住场面、守住了话、被人记住名号',
    },
    example: {
      title: '渡口三招',
      goal: '主角在渡口拦下镖队，把被扣的那趟货要回来。',
      conflict: '镖头按规矩只认字据不认人，围观的人都在等主角先动手。',
      hookType: '危机',
      pleasureType: '打脸',
    },
  },
  {
    key: 'junshi',
    label: '军事 / 战事',
    groups: ['军事', '战争/争霸'],
    blurb: '一章一步棋：拿下一个具体目标，粮、人、地形三样里少一样就得出代价。',
    hints: {
      goal: '这一章要拿下哪个点（阵地、补给线、一支援军）',
      conflict: '缺粮、缺人还是地形不利，谁在等主角失败',
      hook: '章末出现的敌军动向或上头的意外命令',
      pleasure: '这一章的战争感：以少胜多、守住、看清对手的意图',
    },
    example: {
      title: '断粮第三日',
      goal: '主角带一个排摸到敌后，炸掉对方唯一的补给桥。',
      conflict: '弹药只够一次，通讯断了，上级的命令还停在“原地待援”。',
      hookType: '危机',
      pleasureType: '反转',
    },
  },
  {
    key: 'richang',
    label: '日常 / 经营',
    groups: ['经营/基建', '种田', '美食', '治愈日常', '乡土/乡村', '年代文'],
    blurb: '一章一件小事：把一个具体的东西做成，顺带把一段关系往前挪一点。',
    hints: {
      goal: '这一章要把哪样东西做成（一炉点心、一亩地、一笔账）',
      conflict: '缺材料、缺人手，或者有人不希望你做成',
      hook: '章末来的第一位客人、第一笔订单或一句闲话',
      pleasure: '这一章的人间气：做成了、被夸了、日子比昨天好一点',
    },
    example: {
      title: '第一锅糖',
      goal: '主角把镇上没人肯做的麦芽糖熬成第一锅，赶在集市前装罐。',
      conflict: '火候差一分就发苦，邻居说这活儿不挣钱，糖坊的老掌柜不肯借锅。',
      hookType: '新信息',
      pleasureType: '获得',
    },
  },
]

/** 命不中任何题材时用的中性范例：不出现任何题材专属名词 */
export const GENERAL_TEMPLATE: ChapterTemplate = {
  key: 'general',
  label: '通用',
  groups: [],
  blurb: '一章一件事：有目标、有阻挡、有变化，读者看完知道进展在哪。',
  hints: {
    goal: '这一章主角要把哪件事推进到哪一步（能一句话说完）',
    conflict: '谁或什么挡住他，压力具体落在谁身上',
    hook: '章末留下什么，让读者想翻下一章',
    pleasure: '这一章给读者的那口气：赢一回、知道一件、被人看见',
  },
  example: {
    title: '第二份合同',
    goal: '主角在两个条件里挑一个，当场把合同签下来。',
    conflict: '对方只肯给口头承诺，中间人两头传话，条件越谈越少。',
    hookType: '新信息',
    pleasureType: '获得',
  },
}

/** 题材池兜底：子类没命中时按池子给一套，仍然不跨池乱借 */
const POOL_DEFAULT: Record<string, string> = {
  幻想类: 'xuanhuan',
  现实与时代类: 'dushi',
  '历史、古风类': 'lishi',
  '悬疑、推理、冒险类': 'xuanyi',
  '竞技、成长、游戏类': 'youxi',
  '轻松治愈、特殊风格类': 'richang',
  '战争、军事、势力类': 'junshi',
}

/**
 * 按题材选细纲模板：先按具体题材精确命中，再按题材池兜底，都没有就给通用。
 * 旧实现用「label 前两个字」做子串匹配，历史 / 科幻 / 游戏 一律掉进玄幻，
 * 于是历史作者在空态里看见「炼丹房受辱」——这条路径必须保持精确。
 */
export function pickChapterTemplate(genreGroup?: string, subGenres: string[] = []): ChapterTemplate {
  const g = (genreGroup ?? '').trim()
  const subs = subGenres.map((s) => String(s ?? '').trim()).filter(Boolean)
  for (const s of subs) {
    const hit = CHAPTER_TEMPLATES.find((t) => t.groups.includes(s))
    if (hit) return hit
  }
  const key = POOL_DEFAULT[g]
  if (key) {
    const hit = CHAPTER_TEMPLATES.find((t) => t.key === key)
    if (hit) return hit
  }
  // 老数据里可能还留着旧大类名（玄幻 / 都市 / 悬疑…），按同义兜一次，别让它掉进通用
  const legacy: Record<string, string> = {
    玄幻: 'xuanhuan', 仙侠: 'xuanhuan', 都市: 'dushi', 悬疑: 'xuanyi', 言情: 'yanqing',
    历史: 'lishi', 科幻: 'kehuan', 游戏: 'youxi', 衍生: 'yansheng',
  }
  const byLegacy = legacy[g] ? CHAPTER_TEMPLATES.find((t) => t.key === legacy[g]) : undefined
  return byLegacy ?? GENERAL_TEMPLATE
}
