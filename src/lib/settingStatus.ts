import type {
  CharacterRow,
  ConstraintRow,
  FactionRow,
  GoldenFingerRow,
  NumericFactRow,
  TermRow,
  WorldDimRow,
} from '../db/types'
import { hasNumericValue } from './numericValue'

/**
 * 设定完成度的唯一真源。
 *
 * 以前四个地方各算一套：设定页体检（4 格）、页面底部 NextStep（4 项）、
 * 左侧栏（5/8 类）、总览（八栏含年表不含势力）。同一本书能同时看到
 * 「世界观 0/4」和「世界观 ✓」——因为一个看内容、一个看有没有行。
 *
 * 这里只做一件事：把「一行记录」和「这一组算不算填了」分开。
 *  - `n`      记录条数，给「共几条」用
 *  - `done/total` 达标数 / 该组认为「写到位」的总量
 *  - `filled` 这一组算不算有内容，八组的 filled 之和就是 5/8 里的那个 5
 *
 * filled 一律按「达标项 > 0」算，不按「有行」算：
 * 一次建六维会插入六条空行，那时候世界观不该亮。
 */

/** 卷一必须有的世界观维度。势力单独立库，这里不再重复建模 */
export const CORE_DIMS = ['地理', '历史', '规则', '经济'] as const

/** 人物功能位：缺一个，长篇就会少一条腿 */
export const ROLE_SLOTS = ['主角', '主要对手', '终极对手', '助力者', '情感线', '对照组'] as const

export type SettingGroupKey =
  | 'world'
  | 'factions'
  | 'goldenFingers'
  | 'characters'
  | 'power'
  | 'terms'
  | 'constraints'
  | 'numerics'

export interface SettingGroupState {
  key: SettingGroupKey
  label: string
  /** 记录条数 */
  n: number
  /** 达标数 */
  done: number
  /** 该组「写到位」的总量；0 表示还没有可判的对象 */
  total: number
  /** 这一组算不算填了 */
  filled: boolean
  /** 缺口的一句人话，空串 = 没有缺口 */
  note: string
  /** 点这一组去哪 */
  deepLink: string
}

export interface SettingStatus {
  /** 八组里填了几组（0–8），全站统一显示这一个数 */
  score: number
  total: number
  groups: SettingGroupState[]
  /** 还没填的组数 */
  gaps: number
  /** 八组全填 */
  complete: boolean
  /** 每条记录都没标释放卷时，给「未标卷 N 条」用 */
  unmarked: number
}

export interface SettingFacts {
  world: Pick<WorldDimRow, 'dimension' | 'content' | 'revealVolume'>[]
  factions: Pick<FactionRow, 'name' | 'revealVolume'>[]
  goldenFingers: Pick<
    GoldenFingerRow,
    'name' | 'ability' | 'boundary' | 'cost' | 'growthPath' | 'failCondition' | 'counter' | 'revealVolume'
  >[]
  characters: Pick<CharacterRow, 'name' | 'role'>[]
  tiers: { name: string; mark: string }[]
  terms: Pick<TermRow, 'name' | 'definition'>[]
  constraints: Pick<ConstraintRow, 'label' | 'abilityKeyword' | 'forbidKeyword' | 'enabled'>[]
  numerics: Pick<NumericFactRow, 'name' | 'value'>[]
}

export const EMPTY_FACTS: SettingFacts = {
  world: [],
  factions: [],
  goldenFingers: [],
  characters: [],
  tiers: [],
  terms: [],
  constraints: [],
  numerics: [],
}

const sixAnswered = (g: SettingFacts['goldenFingers'][number]): number =>
  [g.ability, g.boundary, g.cost, g.growthPath, g.failCondition, g.counter].filter((x) => (x ?? '').trim())
    .length

export function settingStatus(f: SettingFacts): SettingStatus {
  const dimDone = CORE_DIMS.filter((d) =>
    f.world.some((w) => w.dimension === d && (w.content ?? '').trim()),
  )
  const dimMissing = CORE_DIMS.filter((d) => !dimDone.includes(d))

  const roleCovered = ROLE_SLOTS.filter((r) =>
    f.characters.some((c) => c.role === r && c.name.trim()),
  )
  const roleMissing = ROLE_SLOTS.filter((r) => !roleCovered.includes(r))

  const gfFull = f.goldenFingers.filter((g) => sixAnswered(g) === 6).length
  const gfPartial = f.goldenFingers.length - gfFull

  const factionNamed = f.factions.filter((x) => x.name.trim()).length
  const factionUnnamed = f.factions.length - factionNamed

  const termsFilled = f.terms.filter((x) => x.name.trim() && (x.definition ?? '').trim()).length
  const conActive = f.constraints.filter(
    (x) => x.enabled && x.abilityKeyword.trim() && x.forbidKeyword.trim(),
  ).length
  const numFilled = f.numerics.filter((x) => x.name.trim() && hasNumericValue(x.value)).length

  const groups: SettingGroupState[] = [
    {
      key: 'world',
      label: '世界观',
      n: f.world.length,
      done: dimDone.length,
      total: CORE_DIMS.length,
      filled: dimDone.length > 0,
      note: dimMissing.length ? `缺：${dimMissing.join('、')}` : '',
      deepLink: '/setting?tab=世界观',
    },
    {
      key: 'factions',
      label: '势力',
      n: f.factions.length,
      done: factionNamed,
      total: f.factions.length,
      filled: factionNamed > 0,
      note:
        f.factions.length === 0
          ? '还没有势力'
          : factionUnnamed > 0
            ? `${factionUnnamed} 个还没命名`
            : '',
      deepLink: '/setting?tab=势力',
    },
    {
      key: 'goldenFingers',
      label: '金手指',
      n: f.goldenFingers.length,
      done: gfFull,
      total: f.goldenFingers.length,
      filled: gfFull > 0,
      note:
        f.goldenFingers.length === 0
          ? '还没有金手指'
          : gfPartial > 0
            ? `${gfPartial} 个六问不全`
            : '',
      deepLink: '/setting?tab=金手指',
    },
    {
      key: 'characters',
      label: '人物',
      n: f.characters.length,
      done: roleCovered.length,
      total: ROLE_SLOTS.length,
      filled: roleCovered.length > 0,
      note: roleMissing.length ? `缺功能位：${roleMissing.join('、')}` : '',
      deepLink: '/characters',
    },
    {
      key: 'power',
      label: '力量体系',
      n: f.tiers.length,
      done: f.tiers.length > 0 ? 1 : 0,
      total: 1,
      filled: f.tiers.length > 0,
      note: f.tiers.length === 0 ? '还没有等级' : '',
      deepLink: '/setting?tab=力量体系',
    },
    {
      key: 'terms',
      label: '名词表',
      n: f.terms.length,
      done: termsFilled,
      total: f.terms.length,
      filled: termsFilled > 0,
      note:
        f.terms.length === 0
          ? '还没有专有名词'
          : termsFilled < f.terms.length
            ? `${f.terms.length - termsFilled} 条缺定义`
            : '',
      deepLink: '/setting?tab=名词表',
    },
    {
      key: 'constraints',
      label: '约束词典',
      n: f.constraints.length,
      done: conActive,
      total: f.constraints.length,
      filled: conActive > 0,
      note:
        f.constraints.length === 0
          ? '还没有约束'
          : conActive < f.constraints.length
            ? `${f.constraints.length - conActive} 条缺关键词或已停用`
            : '',
      deepLink: '/setting?tab=约束词典',
    },
    {
      key: 'numerics',
      label: '数值表',
      n: f.numerics.length,
      done: numFilled,
      total: f.numerics.length,
      filled: numFilled > 0,
      note:
        f.numerics.length === 0 ? '还没有登记数值' : numFilled < f.numerics.length ? '有名无值的条目' : '',
      deepLink: '/setting?tab=数值表',
    },
  ]

  const score = groups.filter((g) => g.filled).length
  const unmarked =
    f.world.filter((x) => x.revealVolume == null).length +
    f.goldenFingers.filter((x) => x.revealVolume == null).length +
    f.factions.filter((x) => x.revealVolume == null).length

  return {
    score,
    total: groups.length,
    groups,
    gaps: groups.length - score,
    complete: score === groups.length,
    unmarked,
  }
}

/** 只拿一个组：体检卡、侧栏圆点、总览文案都从这里取，别再自己写判断 */
export function groupOf(status: SettingStatus, key: SettingGroupKey): SettingGroupState {
  return status.groups.find((g) => g.key === key) ?? status.groups[0]
}
