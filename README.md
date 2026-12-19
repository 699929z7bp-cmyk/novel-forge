# 墨稿

> 长篇小说的写作台。九阶段流水线的结构化台账、一致性校验与节奏报警。
> **它只记录你的判断，不替你判断。**

- 当前版本：**v0.1.29**
- 产品名：**墨稿**——界面、图标、邮件、授权码（`MOGAO-`）统一用这个名字。`novel-forge` 只是内部仓库代号，不是产品名。

---

## 为什么是墨稿

墨稿**不是 AI 写小说工具**。卖点、世界观、转折、文笔——这些"人的判断"它一个字段都不代填。它只做四件事：结构化存储、表格、一致性校验、节奏报警。

一句话：**软件负责记住和提醒，你负责决定和落笔。**

有三个取舍贯穿全站，它们决定了墨稿长什么样：

1. **AI 只出候选，不写正文。** 正文页只接"选中段落改写"，采纳必须你点，替换前留快照；全仓没有续写/生成正文的入口。
2. **校验只定位，不判决。** 一致性校验是规则化 + 定位，只回答"哪里可能有问题"，不回答"这里写错了"；误报可忽略，按稳定 key 存库，不会反复冒出来。
3. **产能用存稿算风险，不用决心算风险。** 存稿天数低于安全线直接黄，等于 0 直接红——断更从来不是计划问题。

这三条不是限制，是刻意守住的边界。详细规则见 [docs/历史验收记录.md](docs/历史验收记录.md)。

---

## 四种运行形态

墨稿有四种形态，数据归属和账号要求不同。选错形态会导致"以为存云端其实只在单机"，先看这张表：

| 形态 | 数据在哪 | 账号 | 云同步 | 适合谁 |
| --- | --- | --- | --- | --- |
| **在线版** | 本机 IndexedDB + 你的云端账号 | 需要注册 | 自动双向 | 多设备写作、换电脑不丢稿 |
| **桌面版** | 本机 IndexedDB + 你的云端账号 | 需要注册 | 自动双向 | 想要桌面体验、开机就写 |
| **单文件离线版** | 仅本机 IndexedDB | 不需要 | 无 | 完全离线、不想注册 |
| **自托管** | 你自己的 Postgres | 需要注册 | 自动双向 | 对数据主权有要求、自己管服务器 |

在线版入口：<https://699929z7bp-cmyk.github.io/novel-forge/>（仓库目录 `打开在线版.html` 是跳转页）。
两个域名（含 `localhost` 与端口）在浏览器里是两套独立存储，**换域名 = 换一个空库**，搬家走导出/导入或登录同一账号。

---

## 快速开始

### 开发者本地跑

```bash
npm install
npm run dev        # http://localhost:5273
npm run build      # 类型检查 + 生产构建到 dist/
npm test           # 601 个单元测试
npm run test:gate  # 类型检查 → 单测 → 构建 → e2e，一条命令全跑
```

### 桌面版

```bash
npm run desktop    # Windows 安装包（Tauri 2）
```

### 自托管同步服务

```bash
cd server
npm install
npm start          # http://localhost:8787，未设 DATABASE_URL 时用 PGlite
```

有域名和云主机时用 Docker Compose 部署（Caddy 反代 + 自动 HTTPS），完整接口、环境变量与备份方式见 [server/README.md](server/README.md)。

---

## 账号与数据归属

墨稿以**云端为准**：登录后先把账号里的书拉全，之后的改动自动推回。本地库是离线缓存，不是唯一副本。

- **强制登录**：在线版和桌面版无令牌一律跳 `/login`；单文件离线版豁免登录。
- **只读分享**：`#/s/:token` 是独立入口，不进工作台外壳——审稿人打开链接看不到你的同步、设置和项目库。
- **备份**：侧栏底部「备份」导出全库 JSON（可用密码加密）；「恢复」会先弹窗报账（将导入 X 项目 / Y 章 / Z 字 vs 当前库），确认后**先自动下载一份 `novel-forge-before-import-*.json` 再覆盖**。
- **磁盘备份（桌面版）**：主数据与每日快照都在 WebView2 的 IndexedDB 里，是同一个篮子。桌面版每天进应用时，额外把整库 JSON 落到 `%LOCALAPPDATA%\com.novelforge.app\backups\`（最近 30 份轮转），与浏览器数据物理隔离；设置页「数据与备份 → 磁盘备份」可看目录、立即落盘、读入任意一份恢复。换电脑或重装前把该目录复制走即可。
- **网关逃生**：默认连墨稿的云端网关；设置页「云端与协作」顶部的云端状态卡会探测连通性，连不上时给出「稿子仍在本机 → 先落盘 → 检查服务器地址」三步，并可跳到「高级」切换自托管地址。网关临时返回 401 不会一轮就把你踢去登录页。
- **导出**：TXT / Markdown / DOCX / EPUB，零依赖手写 ZIP，EPUB 导出前做结构自检。
- **AI Key**：只存本机 `localStorage`，不进导出备份；未开启时软件不发任何网络请求。

---

## 功能地图

26 个页面，按写作流程分组（路由用 HashRouter，刷新与深链接不依赖服务端 rewrite）：

**写作主线**
总览 · 项目库 · 选题(`setup`) · 验证(`verify`) · 方向(`direction`) · 设定(`setting`) · 大纲(`outline`) · 细纲(`chapters`) · 人物(`characters`) · 伏笔(`foreshadows`) · 时间线(`timeline`) · 素材(`materials`) · 正文(`manuscript`) · 修订(`revision`) · 运营(`ops`)

**AI 辅助**
`ai`（默认关闭，只出候选）

**账号与协作**
登录 · 团队(`team`) · 合同(`contracts`) · 只读分享(`s/:token`) · 授权(`license`) · 宇宙(`universe`)

**系统**
设置(`settings`) · 隐私(`privacy`) · 条款(`terms`) · 合规(`compliance`)

全局跳转：`Ctrl / ⌘ + K`，按「章节 / 页面 / 项目」三组筛，章节排在最前——写的时候十次有九次是跳章。

---

## 数据可靠性

书稿不能丢是墨稿的立身之本，八层防护每一层都有真机验证记录：

| 层 | 机制 |
| --- | --- |
| 1 | 20ms 防抖落盘（常见实现是 250ms） |
| 2 | 卸载兜底 `pagehide` / `visibilitychange` |
| 3 | 多标签冲突时不静默覆盖，本地稿进 `localStorage` 救生圈 |
| 4 | 每章 20 版快照 |
| 5 | 7 天回收站 |
| 6 | 全库 JSON 备份（可选密码加密） |
| 7 | 桌面版每日磁盘备份（独立于 IndexedDB，最近 30 份） |
| 8 | 云端增量同步（分区级合并 + 墓碑防删除复活） |

写作手感：600ms+30 字的输入节拍合并、中文输入法组合期不入栈、200 步撤销/重做、深色下正文自动换黑体、正文区 `max-w-[42rem]` 限宽、全站 `tabular-nums`。章节重排在一个事务里同步迁移所有章号锚点，不丢历史。

---

## 当前状态（内测阶段）

内核功能已完整并经过真机验证，但以下三件事请知悉，它们决定了现在适合怎么用：

- **授权与权益**：内测阶段**全部功能免费开放，不设价格、支付与续费**。授权码走**服务端验签**（查库验真、绑定账号、防串号/过期/撤销），本机改代码造不出有效码；码由管理员在服务器本地运行 `npm run license:issue` 签发（见 `server/README.md`）。档位只用于标识权益与席位，不锁任何写作功能，也没有功能门控。
- **协作与只读**：权限已接服务端 RBAC——`nf_projects()` 返回你在每本书的真实角色（owner/editor/reader），reader 在本机怎么切身份都只能是只读（写入被前端拦截、推送被服务端 403 双重挡下）；owner/editor 可切视角看稿但不能提权。未登录或书没上云时维持本机自切，不影响单机用法。线上需确认已部署带 `role` 字段的 `nf_projects()`（见 `docs/线上网关部署检查清单-2026-12-19.md`）。
- **在线版**：需要注册同步账号后使用，首次使用请确保云端服务可达。

---

## 技术栈与工程约定

- React 18 + TypeScript 5.7（strict + noUnusedLocals/Parameters）+ Vite 6 + Tailwind CSS 4
- Dexie 4（IndexedDB，当前 v26 / 40+ 表）· Zustand 5 · react-router-dom 7 · Tauri 2
- 视觉只认一套：纸感底 + 白卡 + 品牌青绿。卡片/统计卡/页头/进度环集中在 `components/ui.tsx`，页面不自己写边框容器；深色走 CSS 变量覆盖而非逐处 `dark:`；四套配色可换肤。
- 实体一律 `{ id, projectId, createdAt, updatedAt }`，按 `projectId` 隔离，多项目互不串味。
- 动效只有三处且尊重 `prefers-reduced-motion`：换页轻抬 5px、进度条/环首次增长、卡片 hover 抬起。
- 报警阈值集中在 `src/lib/rules.ts`；固定选项集中在 `src/lib/options.ts`；表格自研（HTML5 原生拖拽 + 行内编辑），未引入 TanStack Table。

---

## 目录

```
src/
  db/         types.ts（实体定义）  db.ts（Dexie v26 迁移）  seed.ts（示例数据）
  lib/        theme / options / rules / checks / verify / ops / direction / backup / projects
              ai（AI 候选层，默认关闭）  trash  flush  rescue  writeGuard  save  renumber
              sync  autosync  cloud（账号与云同步）  permission  license  collab
  lib/export/ build.ts（四种格式入口，纯函数）  zip.ts  docx.ts  epub.ts
  store/      app.ts（当前项目 + 阈值 + AI 配置，持久化）
  components/ ui.tsx（含骨架屏）  EntityList  TagInput  AiCandidates  SettingAssist
              ErrorBoundary  Layout  ConfirmButton  ExportMenu  RelationGraph  RelationEditor
  pages/      见上文「功能地图」26 个页面
server/       Node + Postgres 同步服务（PGlite 本地模式），接口与部署见 server/README.md
src-tauri/    桌面端  ·  installer/  Windows 安装包脚本
scripts/      test.mjs（单测）  verify-export.ts  build-installer.ps1
e2e/          真机交互脚本（26 个）
docs/         历史验收记录与界面审查存档
```

## 文档

- [docs/历史验收记录.md](docs/历史验收记录.md)——九阶段详细规则、数据模型字段清单与 49 条验收记录（从旧 README 归档）
- [server/README.md](server/README.md)——同步服务接口、自托管部署与备份
- `docs/` 下其余为各轮界面审查存档，结论以本报告和当前源码为准。
