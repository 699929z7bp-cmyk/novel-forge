/**
 * 必经写作阶段的单一真源（对标榜单为可选调研，挂在 GROUP_EXTRAS，不在此列）。
 * 侧栏、命令面板都从这里读 —— 以前只在 Layout 里写一份，加一个入口就得改两处，容易漂。
 */
export const STAGES = [
  { to: '/setup', n: '①', label: '选题' },
  { to: '/direction', n: '②', label: '方向' },
  { to: '/setting', n: '③', label: '设定' },
  { to: '/outline', n: '④', label: '大纲' },
  { to: '/chapters', n: '⑤', label: '细纲' },
  { to: '/manuscript', n: '⑥', label: '正文' },
  { to: '/ops', n: '⑦', label: '运营' },
  { to: '/revision', n: '⑧', label: '修订' },
]

/** 不在八步主线里、但打开频率不低的入口 */
export const SHORTCUTS = [
  { to: '/overview', n: '◧', label: '总览' },
  { to: '/projects', n: '▤', label: '项目库' },
]

/** 不占主线编号、但挂在侧栏某一组里的入口 */
export const GROUP_EXTRAS: Record<string, { n: string; label: string }> = {
  // 对标榜单是可选调研，不占八步主线：从 DaoSearch 拉公开热度榜挑几本参考即可
  '/verify': { n: '◇', label: '市场调研（可选）' },
  '/characters': { n: '❖', label: '人物谱系' },
  '/foreshadows': { n: '✦', label: '伏笔簿' },
  '/timeline': { n: '◷', label: '年表' },
  '/materials': { n: '🏷', label: '素材库' },
  '/ai': { n: 'AI', label: 'AI 辅助' },
  '/universe': { n: '◎', label: '宇宙' },
  '/contracts': { n: '¥', label: '合同台账' },
  '/team': { n: '◍', label: '协作权限' },
  '/license': { n: '◈', label: '套餐席位' },
  '/compliance': { n: '⚠', label: '合规自查' },
}
