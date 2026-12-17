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
 * 工作室（跨书）页：不属于单本写作主线，侧栏底部单独成组、弱化显示。
 * 与 GROUP_EXTRAS 里的定义同源，新增工作室页两处都要加（后续真源派生再合并）。
 */
export const WORKSHOP = [
  { to: '/universe', n: '◎', label: '宇宙' },
  { to: '/contracts', n: '¥', label: '合同台账' },
  { to: '/team', n: '◍', label: '协作权限' },
  { to: '/license', n: '◈', label: '套餐席位' },
  { to: '/compliance', n: '⚠', label: '合规自查' },
]

/**
 * 工具 / 调研页：不是「要被填满的阶段」，侧栏不给空/满圆点，
 * 免得灰点被读成「你这里还空着没做」。
 */
export const TOOL_PAGES = ['/ai', '/verify']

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
  // 偏好设置不占主线，也不在侧栏：从头像菜单或 Ctrl+, 进。
  // 但 pageLabel 要能解析出中文名，否则面包屑与浏览器标题会兜底成「总览」
  '/settings': { n: '⚙', label: '偏好设置' },
}
/**
 * 侧栏分组归属与顺序的单一真源：Layout 只负责渲染，不再手写路由数组。
 * items 里的 to 必须能在 STAGES / GROUP_EXTRAS / WORKSHOP 里解析出 n、label。
 * 新增入口：先在对应真源登记，再把 to 放进下面所属分组。
 */
export const NAV_GROUPS: { label: string; items: string[]; dim?: boolean }[] = [
  { label: '立项', items: ['/setup', '/direction'] },
  // 主线 设定→大纲→细纲 连续排；人物/伏笔/年表/素材是资料项，沉到组后不穿插步骤
  { label: '成书', items: ['/setting', '/outline', '/chapters', '/characters', '/foreshadows', '/timeline', '/materials'] },
  { label: '成稿', items: ['/manuscript', '/ops', '/revision', '/ai'] },
  // 对标榜单是可选调研，不占立项主流程，沉到末尾「可选」；平时从方向页或 Ctrl+K 进入
  { label: '可选', items: ['/verify'] },
  // 跨书工作室：不属于单本写作流程，弱化沉底，避免和主线抢视线
  { label: '工作室', items: WORKSHOP.map((w) => w.to), dim: true },
]
