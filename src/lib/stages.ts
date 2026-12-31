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

/**
 * 已从导航隐藏、但保留路由与面包屑名的页面（商业化 / 团队 / 合规，自用形态用不到）。
 * 侧栏与命令面板按这个清单过滤；老链接和手动输入网址仍能打开，不会 404。
 */
// 0.8.6（批次 H）：/team 与 /license 两个整页并进设置（协作与评审 / 方案与授权），不再是独立页面
// 剩下的四条都能从具体页面点进去：宇宙（项目库·档案）、合同（运营·稿费）、合规（市场调研）、AI（正文/设置）
export const HIDDEN_EXTRAS = ['/universe', '/contracts', '/compliance', '/ai']

/**
 * 工具 / 调研页：不是「要被填满的阶段」，侧栏不给空/满圆点，
 * 免得灰点被读成「你这里还空着没做」。
 */
export const TOOL_PAGES = ['/verify']

/** 不占主线编号的附加入口；HIDDEN_EXTRAS 里的几条只用于面包屑，不进导航 */
export const GROUP_EXTRAS: Record<string, { n: string; label: string }> = {
  // 对标榜单是可选调研，不占八步主线：从 DaoSearch 拉公开热度榜挑几本参考即可
  '/verify': { n: '◇', label: '市场调研（可选）' },
  '/characters': { n: '❖', label: '人物谱系' },
  '/foreshadows': { n: '✦', label: '伏笔簿' },
  '/timeline': { n: '◷', label: '年表' },
  '/materials': { n: '🏷', label: '素材库' },
  '/ai': { n: 'AI', label: 'AI 辅助' },
  '/universe': { n: '◎', label: '宇宙 / 系列' },
  '/contracts': { n: '¥', label: '合同与稿费' },
  '/compliance': { n: '⚠', label: '合规自查' },
  // 偏好设置不占主线，也不在侧栏：从头像菜单或 Ctrl+, 进。
  // 但 pageLabel 要能解析出中文名，否则面包屑与浏览器标题会兜底成「总览」
  '/settings': { n: '⚙', label: '偏好设置' },
  '/sync-ledger': { n: '⇅', label: '同步账本' },
}
/**
 * 侧栏分组归属与顺序的单一真源：Layout 只负责渲染，不再手写路由数组。
 * items 里的 to 必须能在 STAGES / GROUP_EXTRAS 里解析出 n、label。
 * 新增入口：先在对应真源登记，再把 to 放进下面所属分组。
 */
export const NAV_GROUPS: { label: string; items: string[]; count?: boolean }[] = [
  // 顺序就是写一本书的顺序，八步不改不拆。市场调研是可选调研：0.9.1 起不再站在八步前面
  // （可选页排在「选题」前，会让新用户以为要先扫完榜才能选题），随资料一起放
  { label: '流程', count: true, items: ['/setup', '/direction', '/setting', '/outline', '/chapters', '/manuscript', '/ops', '/revision'] },
  // 写的时候随手翻的四本账；不穿插进主线，免得把「细纲 → 正文」这一步隔开
  { label: '资料', items: ['/verify', '/characters', '/foreshadows', '/timeline', '/materials'] },
]
