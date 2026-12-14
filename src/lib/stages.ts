/**
 * 必经写作阶段的单一真源（市场验证为可选调研，挂在 GROUP_EXTRAS，不在此列）。
 * 侧栏、命令面板都从这里读 —— 以前只在 Layout 里写一份，加一个入口就得改两处，容易漂。
 */
export const STAGES = [
  { to: '/setup', n: '①', label: '选题' },
  { to: '/direction', n: '③', label: '方向' },
  { to: '/setting', n: '④', label: '设定' },
  { to: '/outline', n: '⑤', label: '大纲' },
  { to: '/chapters', n: '⑥', label: '细纲' },
  { to: '/manuscript', n: '⑦', label: '正文' },
  { to: '/ops', n: '⑧', label: '运营' },
  { to: '/revision', n: '⑨', label: '修订' },
]

/** 不在九阶段里、但打开频率不低的入口 */
export const SHORTCUTS = [
  { to: '/overview', n: '◧', label: '总览' },
  { to: '/projects', n: '▤', label: '项目库' },
]

/** 不占九阶段编号、但挂在侧栏某一组里的入口 */
export const GROUP_EXTRAS: Record<string, { n: string; label: string }> = {
  // 市场验证是可选的立项调研，不占九步必经：签个做/换/不做即可，对标/信号/画像按需打开
  '/verify': { n: '②', label: '验证' },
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
