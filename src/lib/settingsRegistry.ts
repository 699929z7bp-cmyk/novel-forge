/**
 * 设置项清单（唯一权威）。
 *
 * 为什么要有这张表：设置项散在 theme / keyvault / license / sync / cloud 六处，
 * 每个都用裸字符串（形如 nf: 加英文名）当 key。改名漏一处、清除漏一处，就是「重置了但没全清」
 * 或者「换了名字旧值永远留着」。有了这张表，测试能扫源码里所有 `nf:` 字面量，
 * 发现没登记的键就红。
 *
 * 每条都写清三件事：默认值、存放位置、清「重置本机设置」时该不该清。
 * 注意默认值要和读取处的兜底一致 —— 不一致等于文档骗人，测试会盯这一条。
 */

export type Scope = 'device' | 'session' | 'indexeddb' | 'memory' | 'state'

export interface SettingDef {
  key: string
  /** 没存过时读到的值；null 表示「没有兜底，读到就是空」 */
  fallback: string | null
  scope: Scope
  /** 「重置本机设置」要不要清它 */
  reset: boolean
  note: string
}

export const SETTINGS: SettingDef[] = [
  { key: 'nf:theme', fallback: 'system', scope: 'device', reset: true, note: '浅色 / 深色 / 跟随系统' },
  { key: 'nf:palette', fallback: 'paper', scope: 'device', reset: true, note: '四套调色' },
  { key: 'nf:fs', fallback: '15', scope: 'device', reset: true, note: '正文字号（px）' },
  { key: 'nf:lh', fallback: '1.95', scope: 'device', reset: true, note: '正文行高（倍）' },
  { key: 'nf:cw', fallback: '40', scope: 'device', reset: true, note: '正文行宽（字）' },
  { key: 'nf:marks', fallback: 'review', scope: 'device', reset: true, note: '正文底纹：off 关 / review 仅审阅 / on 常开' },
  { key: 'nf:typeface', fallback: 'auto', scope: 'device', reset: true, note: '正文字体：auto 跟随主题 / serif 宋 / sans 黑 / kai 楷' },
  { key: 'nf:sheet', fallback: 'plain', scope: 'device', reset: true, note: '正文纸面色：plain 白 / cream 米黄 / olive 墨绿' },
  { key: 'nf:paragap', fallback: 'blank', scope: 'device', reset: true, note: '导出与复制的段落口径：blank 空一行 / flat 只换行 / indent 段首缩进两字' },
  { key: 'nf:aside-cards', fallback: '["disc"]', scope: 'device', reset: false, note: '随查栏里被折叠的卡片（JSON 数组）；本机布局偏好，重置外观不清' },
  { key: 'nf:typewriter', fallback: '0', scope: 'device', reset: true, note: '打字机滚动模式：光标固定在视口 1/3（1 开 / 0 关）' },
  { key: 'nf:type-sound', fallback: '0.5', scope: 'device', reset: true, note: '打字机音效音量（0 静音 / 0.5 轻 / 1 响）；只在打字机开着时响，没存过按 0.5' },
  { key: 'nf:type-voice', fallback: 'mech', scope: 'device', reset: true, note: '打字机音色：mech 机械 / type 老式（闷重）/ soft 轻点' },
  { key: 'nf:tts-rate', fallback: '1', scope: 'device', reset: true, note: '朗读语速：0.8 / 1 / 1.2 倍' },
  { key: 'nf:autosnap-gap', fallback: '600000', scope: 'device', reset: true, note: '定时自动存档间隔（毫秒，默认 10 分钟）' },
  { key: 'nf:aside', fallback: '1', scope: 'device', reset: false, note: '正文右侧栏开合；不算偏好，重置不清' },
  { key: 'nf:festival', fallback: 'on', scope: 'device', reset: false, note: '节日氛围开关（on / off）' },
  { key: 'nf:festival-preview', fallback: null, scope: 'device', reset: true, note: '节日氛围试看：节日 id，空 = 按真实日期' },
  { key: 'nf:ai-remember', fallback: null, scope: 'device', reset: true, note: "密钥保存策略：'1' 记住 / '0' 不保存 / 缺省仅本次会话" },
  { key: 'nf:ai-key', fallback: null, scope: 'session', reset: true, note: '仅本次会话时的密钥（sessionStorage）' },
  { key: 'nf:ai-key-remember', fallback: null, scope: 'device', reset: true, note: '记住时的密钥密文 enc:v1:…（降级时 plain:…）' },
  { key: 'nf:ai-egress-ack', fallback: null, scope: 'device', reset: true, note: "已读「数据外发说明」：'1'" },
  { key: 'nf:plan', fallback: 'studio', scope: 'device', reset: false, note: '套餐档位；重置本机设置不该把用户降级' },
  { key: 'nf:nav-collapsed', fallback: '0', scope: 'device', reset: true, note: '侧栏折叠状态；从旧品牌键 mugong-nav-collapsed 一次性迁入' },
  { key: 'nf:cloud-base', fallback: null, scope: 'device', reset: false, note: '自托管服务器地址；重置外观时不动' },
  { key: 'nf:cloud-envs', fallback: null, scope: 'device', reset: false, note: '多环境地址列表（JSON）；切换环境不改书稿，重置外观时不动' },
  { key: 'nf:sync-token', fallback: null, scope: 'device', reset: false, note: '登录令牌' },
  { key: 'nf:sync-user', fallback: null, scope: 'device', reset: false, note: '上次登录的用户名（显示用）' },
  { key: 'nf:device-id', fallback: null, scope: 'device', reset: false, note: '本机设备标识，同步去重用' },
  { key: 'nf:where', fallback: null, scope: 'device', reset: false, note: '上次待的页面；只在应用内自更新之后用来回原处，平常启动不用它' },  { key: 'nf:app-version', fallback: null, scope: 'device', reset: false, note: '历史遗留：旧版据它记上次运行版本，代码已不再读写；装完是登录页还是回原处，改由安装器标记决定' },
  { key: 'nf:active-role', fallback: null, scope: 'device', reset: false, note: '协作时的当前角色' },
  { key: 'nf:lib-owner', fallback: null, scope: 'device', reset: false, note: '本机书库上次属于谁，用来判断换号' },
  { key: 'nf:linked-gids', fallback: '{}', scope: 'device', reset: false, note: '本机项目 ↔ 云端 gid 映射' },
  { key: 'nf:pending-deletes', fallback: '[]', scope: 'device', reset: false, note: '待推送的删除队列' },
  { key: 'nf:backupNudgeAt', fallback: '0', scope: 'device', reset: false, note: '上次提醒备份的时间戳' },
  { key: 'nf:ds-key', fallback: null, scope: 'device', reset: false, note: 'DaoSearch API Key（联网榜单用）；本机记住，不进备份、不随书同步' },
  { key: 'nf:error-log', fallback: '[]', scope: 'device', reset: false, note: '最近 5 条错误，只给诊断用' },
  { key: 'nf:notif-read', fallback: '[]', scope: 'device', reset: false, note: '顶栏提醒已读的 key 列表；本机状态，不参与同步与重置' },
  { key: 'nf:setting-density', fallback: 'comfy', scope: 'device', reset: false, note: '设定列表密度：comfy / compact（两档；两档都显示摘要）；纯视图偏好，重置外观不清' },
  { key: 'nf:setting-sort', fallback: 'order', scope: 'device', reset: false, note: '设定列表排序：order / recent / name / volume；纯视图偏好，重置外观不清' },
  { key: 'nf:chapter-density', fallback: 'comfortable', scope: 'device', reset: false, note: '细纲列表密度：comfortable / compact / tight；纯视图偏好，重置外观不清' },
  { key: 'nf:chapter-group', fallback: 'volume', scope: 'device', reset: false, note: '细纲分组方式：volume / sideLine / viewpoint；纯视图偏好，重置外观不清' },
  { key: 'nf:setting-health-open', fallback: '0', scope: 'device', reset: false, note: '设定页体检区展开状态；默认收起（首屏留给工作台），展开过的人记住' },
  { key: 'nf:setting-audit-open', fallback: '0', scope: 'device', reset: false, note: '设定页自检区展开状态；默认收起，展开过的人记住' },
  { key: 'nf:pref-chapter-words', fallback: '2000', scope: 'device', reset: true, note: '写作偏好：单章字数留空时的兜底字/章' },
  { key: 'nf:pref-target-words', fallback: '600000', scope: 'device', reset: true, note: '写作偏好：全书目标字数留空时的兜底估算' },
  { key: 'nf:pref-vol-min', fallback: '80000', scope: 'device', reset: true, note: '写作偏好：单卷体检薄底（字）' },
  { key: 'nf:pref-vol-max', fallback: '400000', scope: 'device', reset: true, note: '写作偏好：单卷体检厚顶（字）' },
  { key: 'nf:word-tally', fallback: null, scope: 'memory', reset: false, note: '跨标签页字数账本的广播名（不是存储）' },
  { key: 'nf:view-mode', fallback: 'normal', scope: 'device', reset: false, note: '校对视图模式：normal / contrast / focus；纯视图偏好，重置外观不清' },
  { key: 'nf:density', fallback: 'standard', scope: 'device', reset: false, note: '布局密度：comfortable / standard / compact；纯视图偏好，重置外观不清' },
  { key: 'nf:aside-w', fallback: '272', scope: 'device', reset: false, note: '正文右侧栏宽度（px）；本机布局偏好，重置外观不清' },
  { key: 'nf:rhythm-legend', fallback: null, scope: 'device', reset: false, note: '节奏带图例已读标记；本机状态，不参与同步与重置' },
  { key: 'nf:plan-activity', fallback: '[]', scope: 'device', reset: false, note: '授权激活历史（JSON 数组，最多 20 条）；本机数据，不随设置重置' },
]

/** 带参数的键（按 id 拼出来的），不单独登记 */
export const SETTING_PREFIXES = [
  'nf:pos:',
  'nf:rescue:',
  'nf:cm-dirty:',
  'nf:seeded:',
  // 设定页每栏上次看的类型 / 卷次（按表名拼）；清「本机设置」不该顺手把人的筛选清掉，故只登记前缀
  'nf:setting-view:',
  'nf:lastChapter:',
  'nf:dir-fold:',
  // 设定引用索引的脏标记，按 projectId 拼：脏了下次进设定页整本重扫
  'nf:refs-dirty:',
  // 细纲常用视图，按 projectId 拼：本书筛选组合的本机偏好，不是全局设置
  'nf:chapter-views:',
  // 细纲宽表列宽，按 projectId 拼：本书各列宽的本机偏好
  'nf:chapter-cols:',
  // 细纲结构操作撤销栈，按 projectId 拼：本书的操作历史，不入库不随备份同步
  'nf:chapter-undo:',
  // 校验页忽略清单，按 projectId 拼：每本书各自忽略了哪些体检项，本机数据不随设置重置
  'nf:checklist-',
  // 细纲宽表各列可见性，按 projectId 拼：本书列显隐的本机偏好
  'nf:chapter-cols-visible:',
  // 大纲页忽略项，按 projectId 拼：本书各自忽略了哪些大纲体检项
  'nf:outline-ignored:',
  // 风格已采纳标记，按 projectId 拼：本书是否已套用某版风格
  'nf:style-adopted-',
  // 同章占用心跳，按 projectId:chapterId 拼：这是「现在」的状态，不进备份不同步
  'nf:editing:',
] as const

/** 事件名 / 盐前缀：长得很像设置键，但不是 */
/** nf:share-name 是读者在只读分享页上的署名，不是本机设置：换一台机器不该带过去 */
export const NOT_SETTINGS = ['nf:auth', 'nf:base', 'nf:help', 'nf:festival#event', 'nf:syncstate', 'nf:role', 'nf:role-promoted', 'nf:disk-backup-day', 'nf:disk-backup-at', 'nf:disk-backup-error', 'nf:v1', 'nf:nav-closed-groups', 'nf:share-name', 'nf:plan-changed'] as const

export function findSetting(key: string): SettingDef | undefined {
  return SETTINGS.find((s) => s.key === key)
}

/** 按「重置本机设置」的口径，列出该清的键 —— 和界面里那段循环必须一致 */
export function keysToReset(): string[] {
  return SETTINGS.filter((s) => s.reset).map((s) => s.key)
}
