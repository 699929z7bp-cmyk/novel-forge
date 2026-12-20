# UI 纸感改造 · 验收报告

> **【历史记录 · 已过期】** 本文写于移动端 / 窄屏仍被纳入设计的阶段，文中的「移动端 / 手机 / 390px / 720px / 汉堡 / 抽屉 / 触控」等描述均为当时的历史口径，**不代表当前产品状态**。当前产品为纯桌面软件（窗口最小 960px），所有移动端代码与数据已删除；以 `docs/桌面全界面排版布局审查-2026-12-20.md` 与 `docs/问题处理清单-2026-12-20.md` 为准。


> 工程：`F:\新 小说工作台`（React 18 + Vite + Tailwind v4 + Tauri 2，离线运行）
> 范围：只改视觉层，未改路由 / 数据结构 / 文案 / 业务逻辑 / 快捷键 / aria
> 日期：2026-12-07

> 归档说明（2026-12-19）：文中提到的 `docs/ui-paper/*.png` 旧截图曾移入 `docs/ui-archive/ui-paper/` 作历史记录，现已随阶段 E 瘦身物理删除（原图可从本仓库 git 历史取回）。本报告文字仍是历史记录，不作为当前版本的验收依据。

## 一、改动清单

| 文件 | 改动 |
| --- | --- |
| `src/index.css` | 字号六档、圆角四档、`--color-accent`、body 纸纹、纸三层（`--tex-paper` / `--elev-1..3` / `.tex` / `.card-primary` / `.card-secondary` / `.card-inline` / `.card-lift` / `.stamp` / `.press` / `.hdr-paper` / `.tex-panel` / `.hero-paper` / `.letterpress` / `.foot-paper`）、四套调子的 accent 覆盖、`.nav-link` 选中态 |
| `src/components/ui.tsx` | `Card` 三级（`level="primary\|secondary\|inline"`）+ `index` 编号；`Section` 透传 level；`PageHeader` 衬线 h1 + 压印 step；`StatCard` `emphasis`（40px / 22px）；`Badge` / `EmptyHint` / `controlBase` 字号对齐 |
| `src/components/Layout.tsx` | 侧栏 `tex-panel` + 右侧 1px 压印线；顶栏 `hdr-paper`（不透明纸面 + 1px 底线）；底部移动导航 `foot-paper` |
| `src/pages/OverviewPage.tsx` | hero 重写为「纸 + 压印」；统计卡「1 主 3 次」；7 张卡降为 `secondary` |
| `index.html` | 首屏防闪内联样式收窄——只给 `html` 上 `background-color`（原先的 `html, body { background: var(--boot-bg) }` 简写会把 body 的纸纹重置掉） |
| 另 14 个 tsx | 低于 `/85` 的 `text-ink-soft/NN` 统一抬到 `/85`（113 处，保对比度）；`9/9.5px → 10.5px`、`12/12.5px → 13px`（27 处，保字号下限） |

## 二、8 条验收逐条自检

### 1. 首屏 3 个层级 + 2 种材质 ✅
- 层级：背景（body 纸纹 + 纸光渐变）/ 卡片（`.card-primary` 抬起到 `--elev-2`）/ 浮层（主题菜单、CommandPalette 用 `--elev-3`）。
- 材质：纸纹 `.tex`（内联 SVG feTurbulence，`baseFrequency 0.95`，`numOctaves 3`）；压印线 `.press` / `.hdr-paper` 底边 / 侧栏右侧内阴影 / 卡片顶部 1px 内高光。
- 证据：`docs/ui-paper/after-overview-light.png`、`after-overview-dark.png`。

### 2. 字号档位 ≥ 5，正文 ≥ 13px，最小 10px 仅用于标签 ✅
语义档位实际使用：`text-display` 1 / `text-h1` 1 / `text-h2` 1 / `text-body` 1 / `text-small` 7 / `text-micro` 9（共 6 档）。
任意值档位：10px(219) · 10.5px(68) · 11px(194) · 11.5px(16) · 13px(26) · 13.5px(2) · 15px(4) · 22px(1) · 40px(1)。
- 正文落在 13–13.5px（`--text-body: 13.5px`，行高 1.65）。
- 10–11px 抽样核对：全部是标签 / 元信息 / kbd / 分组小标，无一用于正文段落。改后已无 <10px。

### 3. brand < 8%，accent ≤ 3 处/屏 ✅
按色距 26 统计总览首屏像素占比：

| 组合 | brand | accent | 成块 accent |
| --- | --- | --- | --- |
| 纸感 浅色 | 0.57%（`#0f6b62`） | 0.01%（`#a8382c`） | 0 处（只出现印章细笔画 + 进度端点） |
| 纸感 深色 | 0.58%（`#4cb8a8`） | 0.00%（`#d9705c`） | 0 处 |

### 4. 对比度（按 token 实算，明暗各一次）✅

| 项 | 浅色 | 深色 | 要求 |
| --- | --- | --- | --- |
| 正文 ink / surface | 16.81 | 13.47 | ≥7 |
| 正文 ink / paper | 15.85 | 14.49 | ≥7 |
| 次要 ink-soft / surface | 5.44 | 6.54 | ≥4.5 |
| 次要 ink-soft / paper | 5.77 | 6.08 | ≥4.5 |
| brand | 6.36 | 7.78 | ≥4.5 |
| accent | 6.06 | 5.72 | ≥4.5 |

> 期间做过一次真实修复：浅色下 `ink-soft/85` 只有 3.96:1，把四套浅色调子的 `--color-ink-soft` 压深（paper `#5c564f` / indigo `#4c5771` / wood `#60503d` / slate `#54575b`），并统一抬高组件里的透明度用法，才达到 4.7:1 以上。

### 5. 无新增图片资源，CSS 增量 ≤ 6KB ✅
- 依赖：0 新增；字体：全部系统字体（`--font-serif` 走 Georgia/宋体栈，无网络字体）；纹理：纯内联 SVG，无位图。
- CSS：改前 84.32 kB → 改后 **85.51 kB（gzip 15.07 kB）**，净增 **1.19 kB**。
- 首屏 DOM：hero 删掉 2 个光斑 div、新增 1 枚印章节点，净 **-1 个节点**。

### 6. 8 组合逐一切换无塌陷 / 无色偏 / 无白闪 ✅
每张截图都做了像素采样校验（确认不是「假深色」）：

| 组合 | 页面底 RGB | 卡片 RGB | 判定 |
| --- | --- | --- | --- |
| 纸感 浅 | 242 灰阶 | 234 | 浅 |
| 纸感 深 | 28,33,28 | 21,24,21 | 深 |
| 靛蓝 浅 | 241 | 237 | 浅 |
| 靛蓝 深 | 21,29,51 | 15,21,39 | 深 |
| 暖木 浅 | 234 | 227 | 浅 |
| 暖木 深 | 38,29,16 | 29,22,12 | 深 |
| 冷灰 浅 | 241 | 234 | 浅 |
| 冷灰 深 | 30,27,27 | 22,20,20 | 深 |

深色走「墨拓」而不是黑底白卡：底色 `#14120e` 一类，卡片 `surface` 比底色高一档，纹理用 `soft-light`，accent 提亮约 15%。证据：`pal-纸感|靛蓝|暖木|冷灰-{light,dark}.png`。

### 7. build / tsc 通过，880 断点无溢出 ✅
- `npx tsc --noEmit` → exit 0
- `npm test` → 15 pass / 0 fail
- `npm run build` → 2.85s，css 85.51 kB / js 386.63 kB
- 880×900：总览无溢出、侧栏抽屉可开、正文单列 + 底部导航（总览/细纲/正文/运营/更多）正常。证据：`after-narrow-overview.png`、`after-narrow-drawer.png`、`after-narrow-manuscript.png`。

### 8. 改前 / 改后对照截图 ✅
`docs/ui-paper/` 下 23 张，本次重点 6 张（真机真实数据、明暗经像素校验）：

| 页面 | 浅色 | 深色 |
| --- | --- | --- |
| 总览 | `after-overview-light.png` | `after-overview-dark.png` |
| 正文 | `after-manuscript-light.png` | `after-manuscript-dark.png` |
| 设定 | `after-setting-light.png` | `after-setting-dark.png` |

改前为旧 exe 实拍：`before-{overview,manuscript,setting}-{light,dark}.png`。

## 三、两处与方案原文的偏差（已按规范裁量）

1. **hero 用印章而不是竖排书名**：规范写「竖排衬线书名 或 一枚朱红方形印章」，二选一。实测竖排书名在 1280 宽被压成细线且字被裁，遂保留印章（`project.title.slice(0,2)` 两字，`rotate(-2deg)`，1px 内描边）。
2. **正文实际 13–13.5px**：语义类 `text-body` 是 13.5px；历史散落的 `text-[12/12.5px]` 批量抬到 13px 而未继续抬到 13.5，避免二次回流。均满足「正文 ≥13px」。

## 四、遗留

- 本轮改动 **未 commit、未推远端**（本地 5 个文件 + 14 个 tsx）。
- 安装包 `dist-installer\小说工坊_0.1.0_x64-setup.exe` 为旧版，尚未用新 UI 重出。
- hero 纸纹在 `multiply` 下略显斑驳（截图可见云状纹理）。若要更干净，调 `--tex-paper` 的 feColorMatrix alpha（当前浅色 0.07 / 深色 0.32）即可，属于一处数值微调。