/**
 * 关系的方向语义（0.1.86）。
 *
 * 库里的关系是一行 fromId → toId，但**八种预设里只有三种真的有方向**：
 *   - 师徒 / 上下级 / 暗恋：谁主动、谁在上，说反了就是另一件事；
 *   - 血缘 / 婚姻 / 盟友 / 对立 / 竞争：本来就对称，挂一次两边都成立。
 *
 * 之前这件事实在是没地方说：作者在「沈砚 → 周岚 · 师徒」这一行上，看不出
 * 这句读出来到底是「沈砚是周岚的师父」还是反过来；档案里周岚那条 in 行
 * 也只有「沈砚 → 他 · 师徒」六个字，方向意义全靠猜。
 *
 * 这里给每种类型一句话读法，三个地方共用：
 *   - 关系行下面那行小字（挂反了当场看得见）
 *   - 人物档案里的线（对方视角那半句自动补上，不用复制数据行）
 *   - 谱系图（有向的才画箭头，对称的不画 —— 画了就谎称有方向）
 *
 * 为什么不复制一条反向行：双写会让删除要联动、导出翻倍、同步更容易冲突，
 * 而作者要的其实是「这句话读出来对不对」，不是「库里多一行」。
 */
export type RelSymmetry = 'sym' | 'dir'

export interface RelSemantics {
  type: string
  symmetry: RelSymmetry
  /** 对称类型的一句话（不带名字）：「互为盟友」 */
  both?: string
  /** 有向类型：from 视角一句话，{other} 换成对方名字 */
  fromLabel?: string
  /** 有向类型：to 视角一句话（在对方的档案里看到的就是这句） */
  toLabel?: string
}

/** 八种预设的语义表。顺序与 RELATION_TYPES 一致，改这里要同步改那张表 */
const PRESET: RelSemantics[] = [
  { type: '血缘', symmetry: 'sym', both: '一脉血亲' },
  { type: '婚姻', symmetry: 'sym', both: '姻亲' },
  { type: '盟友', symmetry: 'sym', both: '互为盟友' },
  { type: '对立', symmetry: 'sym', both: '彼此对立' },
  { type: '竞争', symmetry: 'sym', both: '彼此竞争' },
  { type: '师徒', symmetry: 'dir', fromLabel: '他是{other}的师父', toLabel: '{other}是他的师父' },
  { type: '上下级', symmetry: 'dir', fromLabel: '他是{other}的上司', toLabel: '{other}是他的上司' },
  { type: '暗恋', symmetry: 'dir', fromLabel: '他暗恋{other}', toLabel: '{other}暗恋他' },
]

/** 作者自建的类型（C-P2-1）没有语义声明，一律按对等处理：不知道就别假装有方向 */
export function semanticsOf(type: string): RelSemantics {
  const t = String(type ?? '').trim()
  if (!t) return { type: '关系', symmetry: 'sym', both: '关系' }
  const hit = PRESET.find((s) => s.type === t)
  if (hit) return hit
  return { type: t, symmetry: 'sym', both: `互为${t}` }
}

export function isDirected(type: string): boolean {
  return semanticsOf(type).symmetry === 'dir'
}

/** 图上要不要画箭头：只有有向的才画，对称的画画反而在说谎 */
export function arrowFor(type: string): boolean {
  return isDirected(type)
}

/**
 * 档案里一行线的读法。
 * dir='out'（他 → 对方）读 fromLabel，dir='in'（对方 → 他）读 toLabel ——
 * 这就是「对方视角自动补上那半句」，不用在库里多写一行。
 */
export function dirLabel(type: string, dir: 'out' | 'in', otherName: string): string {
  const s = semanticsOf(type)
  const other = String(otherName ?? '').trim() || '对方'
  if (s.symmetry === 'sym') return s.both ?? `互为${s.type}`
  const tpl = dir === 'out' ? s.fromLabel : s.toLabel
  return (tpl ?? '').replace('{other}', other)
}

/**
 * 关系行下面那行小字：「方向：沈砚 是 周岚 的师父」。
 * 对称类型不返回内容 —— 每一行都写「无向」是噪音，页面顶上已经说过「存一次就行」。
 */
export function directionHint(type: string, fromName: string, toName: string): string {
  const s = semanticsOf(type)
  if (s.symmetry === 'sym') return ''
  const from = String(fromName ?? '').trim() || '他'
  const to = String(toName ?? '').trim() || '对方'
  const body = (s.fromLabel ?? '').replace('{other}', to)
  // 模板开头的「他」指 from 那个人，只换开头这一个 —— 名字里带「他」的不能连坐
  return `方向：${body.startsWith('他') ? from + body.slice(1) : body}`
}
