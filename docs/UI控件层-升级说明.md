# UI 控件层升级说明

> 承接上一轮「纸感主题」，这一轮补的是**控件**：把各页手搓的勾选框、开关、分段条、菜单面、进度条、键帽统一成一套纸面控件。
> 只动视觉与组件抽象，路由 / 数据结构 / 文案 / 业务逻辑 / 快捷键 / 无障碍语义全部不动。

> 归档说明（2026-12-19）：文中提到的 `docs/ui-controls/*.png` 旧截图曾移入 `docs/ui-archive/ui-controls/` 作历史记录，现已随阶段 E 瘦身物理删除（原图可从本仓库 git 历史取回）。本报告文字仍是历史记录，不作为当前版本的验收依据。

## 一、新增组件（`src/components/ui.tsx`）

| 组件 | 说明 |
| --- | --- |
| `Checkbox` | 外观走 `.cb`，勾用 CSS mask 画（跟着 brand 变色），其余属性透传原生 `input`，标签 / 键盘 / 读屏不受影响。`size="sm"` 给表格行内 |
| `Switch` | `role="switch"` + `aria-checked`，轨道压进纸面、钮浮起来；用于「开 / 关」这类状态，而不是把勾选框硬当开关用 |
| `Segmented` | 互斥口径的切换条。选中项是浮起来的一张纸片 + 一道 1.5px brand 下划线；需要完整 tablist 语义的地方自己写 `aria-selected` 配 `.seg-i` |
| `ProgressBar` | 沟压进去、填充受光；`tone=brand / accent / warn`，`tone=accent` 只给「今天的量」这类点缀 |
| `Kbd` | 键帽：底边 2px，像真的能按下去 |
| `Chip` | 标签片：书名上的题材、对比表的口径 |
| `Divider` | 压印分隔线，中间实两头淡，可嵌一句小标（卷号、分组名） |

## 二、升级的既有组件

- **`Btn`**：`primary` 换成 `.btn-solid`（受光面 + `--elev-1`，hover 抬 1px 并升到 `--elev-2`，按下回到纸面）；`outline` 换成 `.btn-paper`（半透纸面 + 内高光，hover 提一档）；`ghost` / `danger` 保留原语义。
- **`Input` / `Textarea` / `Select`**：统一走 `.ctl`，输入框从「白卡片贴上去」变成「压进纸面」（inset 阴影 + 1px 描边）；`Select` 用自绘箭头 `.ctl-select`，不再受系统原生箭头在深色下变白条的影响。
- **`Field`**：标签收紧成小标（`text-small` + 0.02em 字距），提示降一档到 `text-micro`。
- **`Badge`**：新增 `accent` 调与可选 `dot`（状态点只在「这条有动静」时开）。

## 三、落地的替换点（共 12 个文件）

| 文件 | 换掉了什么 |
| --- | --- |
| `components/EntityList.tsx` | 行内 `input[type=checkbox]` → `Checkbox` |
| `components/CharacterPicker.tsx` | 选人下拉：勾选 → `Checkbox`，面板 → `.menu-paper` |
| `components/TagInput.tsx` | 输入外壳 → `.ctl`（focus-within 也走 brand 边） |
| `components/ShortcutsHelp.tsx` | 弹窗 → `.sheet-paper` + `.scrim`，键位 → `Kbd` |
| `components/ThemeMenu.tsx` | 菜单 → `.menu-paper`，选项 → `.menu-item`（悬停 / 选中统一） |
| `pages/SettingPage.tsx` | 八个 tab 的分段条 → `.seg` / `.seg-i`（aria 与方向键逻辑原样保留）；体检条 → `ProgressBar`（达标 brand / 差一点 warn） |
| `pages/OverviewPage.tsx` | hero 主 CTA → `.btn-solid`；今日字数 → `ProgressBar tone="accent"`；题材标签 → `.chip` |
| `pages/AiPage.tsx` | 「开启 AI 辅助」勾选框 → `Switch`（布尔状态用开关更直白），说明另起一行不再粘字 |
| `pages/ForeshadowPage.tsx` / `RevisionPage.tsx` / `VerifyPage.tsx` | 行内勾选 → `Checkbox size="sm"` |
| `pages/SetupPage.tsx` | 同上，顺手删掉了写死的 `accent-[#0f6b62]` |

## 四、样式层（`src/index.css`）

新增一族只吃 token 的类：`--ctl-bg / --ctl-line / --ctl-inset / --ctl-face / --menu-shadow`、`.ctl`、`.ctl-select`、`.btn-solid`、`.btn-paper`、`.cb`（含 `.cb-sm`）、`.sw`、`.seg` / `.seg-i`、`.menu-paper` / `.menu-item`、`.bar` / `.bar-fill(-accent|-warn)`、`.kb`、`.chip`、`.carve`、`.sheet-paper`、`.scrim`。

- 四套调子 × 明暗自动成立，组件里没有新增任何十六进制色。
- 全部动效都在 `prefers-reduced-motion: reduce` 下关闭（含悬停位移）。

## 五、验证

- `npx tsc --noEmit` → exit 0
- `npm test` → 15 pass / 0 fail
- `npm run build` → CSS 85.51 → **94.17 kB**（gzip 15.07 → 16.55 kB），JS 未变
- 真机（打包 exe）截图：总览 / 设定 / 验证 / AI 四页 × 明暗 8 张，像素采样确认明暗真实（浅色卡面 234–240、深色 26–29）
- 控件样本页（独立 HTML + 构建后 CSS，无头 Edge 渲染）：纸感浅色、纸感深色、靛蓝浅色三套，用作控件的「成品对照」

## 六、还能继续做的（按性价比排序）

1. **表格控件**：细纲表格的表头排序、列宽拖拽、行选中态目前还是各处手写，值得抽一个 `DataTable`。
2. **浮层统一**：`CharacterPicker`、`ExportMenu`、`CommandPalette`、正文的引用弹层是四套各自实现的定位与关闭逻辑，可合成一个 `Popover`。
3. **表单校验态**：目前只有 `Field` 的 `required`，缺「错误 / 通过」两态（红边 + 一行小字），登记表一多会需要。
4. **拖拽反馈**：细纲行拖动只有 cursor 变化，缺「落到哪一格」的落点提示。

## 七、证据图（`docs/ui-controls/`）

- `控件样本-纸感浅色.png` / `控件样本-纸感深色.png` / `控件样本-靛蓝浅色.png`
- `overview-浅色|深色.png`、`setting-浅色|深色.png`、`verify-浅色|深色.png`、`ai-浅色|深色.png`

---

## 八、第二轮：浮层、表格、校验态（本次）

上一轮把「卡片 / 输入 / 按钮」收成了一套；这一轮补的是剩下三处最容易各写一遍的东西：浮层的开关、表格的壳、表单的错。

### 1. `Popover`（`src/components/Popover.tsx`，新增）

一个触发器 + 一块纸面面板，三处浮层的关闭逻辑收成一处。

- 用法：`trigger` 是 render prop `({ open, toggle }) => ReactNode`，`children` 是 `(close) => ReactNode`；可选 `align('left'|'right')`、`panelClassName`、`panelRole('menu'|'dialog'|'group'|'listbox')`、`label`、`offset`（默认 `mt-1`）。
- 关闭走 `document` 上的 **`pointerdown`**（不是 `click`）：行内编辑经常把 `click` 拦下来，`pointerdown` 不会；再叠一条 `keydown Escape`。用 `root.contains(target)` 判断点在里还是外，点触发器本身由 `toggle` 负责。
- 面板默认 `menu-paper absolute top-full z-50`，与既有菜单同一张脸。

改用它的地方：

| 文件 | 原来的关法 | 现在 |
| --- | --- | --- |
| `components/ThemeMenu.tsx` | 自己挂 `document mousedown` + `keydown` | `<Popover align="right">`，选完不自动关（换皮要比着看） |
| `components/ExportMenu.tsx` | 铺一层全屏透明 `<button>` 挡点击 | `<Popover align="left">`，格式项点完先 `close()` 再导出 |
| `components/CharacterPicker.tsx` | `useEscClose` + 自家遮罩 div | `<Popover panelRole="group">`，勾选面板 |

`CommandPalette` 是命令面板（输入框 + 键盘上下选），不是「点开 / 点外面关」这回事，这轮没动。

### 2. 表格件（`src/components/ui.tsx`）

`TableBox`（横向滚动 + 最小宽度）、`THead`（粘住 + 底线）、`Th`（10.5px 小标 + 0.04em 字距）、`Tr`（底线 + 悬停 + `active`）、`Td`（正文字号）。

- 表头不再是一条**亮带**：底色改由 CSS 按明暗分取（浅色 = 纸面 70%，深色 = 压深一档），深色下不会整条发亮。
- 行的悬停收在 `.tbl tbody tr` 一条规则里，页面里不再逐行写 `hover:bg-…`。
- 落地：`pages/OpsPage.tsx` 的三张只读表（日更档位完本日期 / 追读曲线 / 更新台账）全部换成组件，删掉了页内那份 `const th = '...'`（17 个表头单元）。`VerifyPage` 的对标表是行内编辑（`FragmentRow`），改动面大于收益，本轮未动；`ChapterPlanPage` 的表自带 `head-sticky` 与列宽策略，同样保留。

### 3. `Field` 校验态

`error?: ReactNode` / `ok?: boolean`：

- 有 `error` 时给 `<label>` 加 `.is-invalid`，框转红边（`color-mix` 62% 红 + 12% 红光晕），提示位改成错误文案，`hint` 暂时让位。
- `ok` 只给一个极小对勾（`text-brand`），不占位、不喊话；有错时不显示对勾。
- 只在控件样本页演示，**没有**往业务表单里偷偷加校验逻辑——`SetupPage` 那 8 处 `Field` 仍是 `required` 标记，等真要校验再接。

### 4. 样式层新增（`src/index.css`）

- `.tbl tbody tr`：`background-color` 过渡 + 悬停一档。
- `.tbl thead` / `.dark .tbl thead`：表头底色分明暗，`backdrop-filter: blur(2px)` 让滚动时内容不糊在字上。
- `.is-invalid`：只红该红的那个框，`:focus` 再实一档。

### 5. 验证

- `npx tsc --noEmit` → exit 0
- `npm test` → 15 pass / 0 fail
- `npm run build` → CSS 94.17 → **94.82 kB**（gzip 16.55 → 16.63 kB），JS 387.81 kB
- 打包 exe 真机截图：运营页三张表（浅色 lum=234 / 深色 lum=26，像素采样确认不是假深色）、导出菜单展开态；Esc 关菜单实测有效
- 控件样本页补了「表格」与「校验态（error / ok）」两段，三套调子重渲染
- 安装包重出：`dist-installer/小说工坊_0.1.0_x64-setup.exe`（1,349,741 B）

### 6. 这轮之后还欠的

1. `CommandPalette` 的定位与关闭仍是自己一套（键盘选中的场景和 Popover 不同，要单独设计）。
2. `VerifyPage` 的对标表要换组件，得先把行内编辑的 `FragmentRow` 抽出来，属于一次性重构。
3. 表格还没有列宽拖拽 / 排序 / 行选中——真要做得先定「哪几张表需要排序」，否则是给一张只读表加没用的把手。
4. `Field` 的校验态只有 API，没有在业务里用起来；`SetupPage` 的书名/频道可以接上（判空 + 长度）。

### 7. 证据图（新增）

- `docs/ui-controls/运营表-浅色.png`、`运营表-深色.png`（`OpsPage` 三表之一，表头/行线/当前行）
- `docs/ui-controls/导出菜单-浅色.png`（`Popover` 展开态）
- `controls/控件样本-*.png` 三张已换成含表格与校验态的版本

---

## 九、第三轮：手感层（控件被碰到要有回应）

前两轮解决的是「长什么样」和「别各写一套」；这一轮只做一件事：**按下去、勾上去、写满了，得有点回应**——不然每天面对一堆安静的方块，谁也提不起劲。

原则没变：只做反馈，不加装饰。位移一律 1–1.5px 级，时长 120–340ms，全部在 `prefers-reduced-motion` 下关闭。

### 1. 分段控件：选中项是一块会滑过去的纸片

`Segmented` 与设定页那八个 tab（手写 `role="tablist"`，带计数与左右键换库）现在共用一块 `.seg-thumb`：

- `useSegThumb(ref, deps)` 量出当前选中项的 `offsetLeft / offsetWidth`，扣掉容器左边框（1px），写成 `width` + `translateX`；
- 移动用 `--ease-back`（`cubic-bezier(.34,1.4,.64,1)`），到位前轻微越过 —— 像把纸片推过去，松手时它自己停稳；
- `ResizeObserver` 盯着容器：侧栏折叠、窗口变宽都重新量一次；
- 选中项自己的白底与下划线由 `.seg:has(.seg-thumb)` 让位给滑片，没有 JS 的地方仍走原样式（渐进增强）。

证据：`docs/ui-controls/分段滑片-世界观.png`、`分段滑片-名词表-深色.png`（同一块滑片落到第二个位置，深色下也成立）。

### 2. 勾选：勾是「划」出来的

`.cb::after` 从 `:checked` 里挪出来常驻，未勾时 `clip-path: inset(0 100% 0 0)`，勾上过渡到 `inset(0)` —— 笔从左划到右，120ms。

用常驻元素 + `clip-path` 过渡而不是 `animation`：`animation` 在生产环境里每挂载一个已勾选的框都会闪一下（表格里有二十个就是二十下），过渡只在状态变化时发生。

### 3. 开关：钮到位时轻微越过

`.sw-knob` 的位移曲线换成 `--ease-back`，时长 0.34s。轨道颜色仍是 0.18s —— 轨道先到、钮后到，是「这东西有重量」的来源。

### 4. 进度：末端一颗墨珠，写满了实一档

- `.bar-fill::after` 在填充末端点一颗 3px 的圆点：笔走到哪里，墨就停在哪里；
- `ProgressBar` 新增 `done = value >= max` → 根节点加 `.is-done`，走一次 0.6s 的饱和脉冲（`ink-set`），墨珠转白；
- 总览页「今天 X / Y 字」达标时，右侧落一枚 `<Badge tone="accent">今日达标</Badge>` —— 朱色在这里就是「够了」的意思，跟印章同一套语义。

### 5. 键帽：按住修饰键，全站的键帽一起沉

`components/KeyCaps.tsx`（新增）挂在 Layout 顶层，只做一件事：`keydown / keyup` 时把当前按住的修饰键写成 `body[data-down="control shift"]`；`blur` 时全清（切走窗口收不到 `keyup`，不清就会一直沉着）。

`Kbd` 会把自己的字认成 `data-k`（`Ctrl→control`、`⌘/Cmd→meta`、`Alt/Option→alt`、`Shift→shift`），CSS 按 `body[data-down~='control'] .kb[data-k='control']` 一起下沉 1.5px、转 brand 色。

顶栏那枚 `Ctrl K` 原来是手写 `<kbd>`（不在体系里，按了没反应），这次也收进 `Kbd` —— 现在在任何页面按住 Ctrl，右上角那枚都会跟着凹下去。

证据：`docs/ui-controls/键帽-未按.png` / `键帽-按住Ctrl.png`（同一区域，差分 146 个采样点）。

### 6. 空态：一张空纸、两行还没写的线

`EmptyHint` 加了一枚 1.15px 线描的空纸（29×33），`currentColor` + 45% 透明，说的就是「这里空着，等你填」。

### 7. 样式层新增

- token：`--dur-1/2/3`（0.12 / 0.2 / 0.34s）、`--ease-back`；
- `.seg-thumb`、`.seg:has(.seg-thumb)` 让位规则、`.kb` 过渡与 `body[data-down]` 联动、`.bar-fill::after`、`@keyframes ink-set`。

### 8. 验证

- `npx tsc --noEmit` → exit 0
- `npm test` → 15 pass / 0 fail
- `npm run build` → CSS **100.52 kB**（gzip ≈ 17 kB），JS 389.39 kB
- 打包 exe 真机：设定页滑片（浅色 / 深色，两处位置）、顶栏键帽按住 Ctrl 前后（差分 146 点）、总览页墨珠与顶栏键帽
- 控件样本页重渲染：勾选仍画得出（`.cb` 静态验证）、进度条末端墨珠

### 9. 还需要你自己摸一下才准的

- 滑片 **滑动** 的观感（截图只能证明起点与终点）；开关回弹同理；
- 达标徽标：本机今天 0 / 6000 字，没有触发，只验证了条件分支；
- `EmptyHint` 在本机数据里没遇到空态，只做了组件级确认。
