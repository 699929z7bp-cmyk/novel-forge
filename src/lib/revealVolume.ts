/**
 * 「没标第几卷释放」的唯一口径。
 *
 * 体检卡上的「未标释放卷 N 条」、自检里的 volume 条目、列表里那个「—」徽标，
 * 必须数同一批行。少算一栏就会出现「体检说 3 条、自检列 5 条」这种自相矛盾——
 * 作者第一反应是这软件自己都不知道自己在算什么。
 *
 * 口径：revealVolume 为 null / undefined 算没标。
 * 0 不算 —— 它是「标了个不存在的卷」，由 range 那条去报，
 * 两处都报只会让同一条毛病出现两次。
 */

export interface Revealable {
  revealVolume?: number | null
}

export const isUnmarked = (r: Revealable): boolean => r.revealVolume == null

/** 一次数清五张表：世界观 / 等级表 / 势力 / 金手指 / 名词表 —— 与自检 volume 类同源 */
export function unmarkedCount(f: {
  world?: Revealable[]
  tiers?: Revealable[]
  factions?: Revealable[]
  goldenFingers?: Revealable[]
  terms?: Revealable[]
}): number {
  return (
    (f.world ?? []).filter(isUnmarked).length +
    (f.tiers ?? []).filter(isUnmarked).length +
    (f.factions ?? []).filter(isUnmarked).length +
    (f.goldenFingers ?? []).filter(isUnmarked).length +
    (f.terms ?? []).filter(isUnmarked).length
  )
}
