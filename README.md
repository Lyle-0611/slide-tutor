<div align="center">

# 多语言课件阅读助手 · Slide Tutor

### 面向理工科学生的 Antigravity 原生 MCP App 课件伴读插件

*划词秒译 · 框选析图 · 数学公式原生渲染 · 课程级 Markdown 热词库*

<br/>

[![Version](https://img.shields.io/badge/version-1.0.0-2563eb?style=flat-square)](VERSION)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6?style=flat-square)](docs/ARCHITECTURE.md)
[![Runtime](https://img.shields.io/badge/runtime-Node.js%2020%2B%20%7C%20TypeScript-3178C6?style=flat-square)](package.json)
[![Protocol](https://img.shields.io/badge/protocol-MCP%20Apps%20(SEP--1865)-10b981?style=flat-square)](docs/API.md)
[![License](https://img.shields.io/badge/license-MIT-green?style=flat-square)](LICENSE)

[界面演示](#界面演示) · [快速安装](#一键安装与更新) · [核心能力](#核心能力) · [总体架构](docs/ARCHITECTURE.md) · [接口契约](docs/API.md) · [开发规范 (HUMANS)](HUMANS.md) · [Agent 规范](AGENTS.md) · [决策记录 (ADR)](docs/decisions/)

</div>

---

## 为什么做这个插件？

理工科学生看英文 PPTX / PDF 课件时，最常被三件事打断心流：
1. **来回切窗口查词/截图**：翻译软件不懂专业课语境（把机器学习里的 *kernel* 翻成“内核”、*bias* 翻成“偏见”），把公式截给大模型又要反复复制粘贴；
2. **PPTX 转码和翻页卡顿**：几十份课件散落各处，大 PDF 动辄卡半天，术语表藏在隐藏缓存里没法复用复习；
3. **快慢需求割裂**：查一个词只想 0.8 秒就地扫一眼，遇到整页复杂推导才需要多模态智能体深度拆解。

**多语言课件阅读助手（Slide Tutor）** 把「高保真课件阅读器 + 0ms 术语匹配 + 离线 KaTeX 极速气泡 + Antigravity 多模态智能体」融合进同一个原生桌面面板里，让你边翻课件边学习，同时把整门课的专业热词自动沉淀成人类可读的 Markdown 复习表。

---

## 界面演示

### 1. 极速气泡 + 离线 KaTeX 数学公式渲染（浅色模式）
> 可自由拖动、缩放宽高、调节字号、固定对比阅读，并支持一键「转给智能体深挖」或切换 Markdown 源码视图；支持主动切换**跟随系统 / 浅色 / 深色**三态外观。

![极速气泡与离线 KaTeX 数学公式渲染](docs/assets/demo-quick-bubble-katex.png)

### 2. 精准划词 + 0ms 本地术语瞬显 + 4 色荧光笔（深色模式）
> 选中文本瞬间匹配当前课程术语表（`信息熵 (Entropy)`），就地提供 `秒译`、`快解`、`深度讲`、`追问` 与 4 色荧光笔标记，最大化辅助栏自动隐藏底部悬浮聊天框，视野纯净无遮挡。

![划词 0ms 本地术语提示与交互浮条](docs/assets/demo-selection-glossary.png)

### 3. 全盘课程 Markdown 热词库双栏总览
> 数据与缓存物理分离：每门课对应 `D:\SlideTutorData\热词库\` 下一份干净的 `.md` 表格，支持跨课共用/合并、双击行内编辑、外部编辑器热生效及一键在资源管理器定位。

![全盘课程 Markdown 热词库总览](docs/assets/demo-glossary-manager.png)

<details>
<summary><b>点击展开更多界面：欢迎页与多色课程抽屉 / 浅色内联追问 / 极速翻译通道一键配置</b></summary>

<br/>

#### 沉浸欢迎页 + 最近课程多色抽屉
![沉浸欢迎页与最近课程抽屉](docs/assets/demo-welcome-drawer.png)

#### 浅色模式划词就地追问（一键直发或挂入左侧对话栏）
![浅色模式划词内联追问](docs/assets/demo-selection-light-ask.png)

#### 极速气泡翻译通道一键配置（DeepSeek / 硅基流动 / Gemini Flash / 本地 Ollama）
![极速气泡翻译通道配置](docs/assets/demo-fast-llm-settings.png)

</details>

---

## 核心能力

- **双模式原生居中阅读 + 三态外观主题**：同时提供左侧边栏 **`global` 全屏居中模式** 与右侧 **`aux_pane` 分屏伴读模式**（最大化辅助栏自动隐藏底部悬浮聊天框，视野纯净），自动记忆并同步上次阅读的课件与页码；内置**跟随系统 / 浅色 / 深色**主动外观切换，窄分屏顶栏按容器宽度渐进折叠零挤压。
- **WPS / PowerPoint / LibreOffice 无感转高保真 PDF**：自动按 `WPS COM (kwpp.Application)` → `PowerPoint COM` → `LibreOffice` 顺序探测，拷贝临时副本后台无窗口只读转换（绝不干扰正在使用的 WPS 主程序），转完即缓存。
- **快慢双轨翻译 + 本地 KaTeX 数学公式渲染**：
  - **0ms 本地热词瞬显**：划词或框选命中当前课程术语表时，浮条 0 毫秒本地直出中文译名；
  - **⚡ 秒译 / ⚡ 快解极速气泡**：支持 DeepSeek / 硅基流动 / Gemini Flash / 本地 Ollama / 任意 OpenAI 兼容接口；内置离线 KaTeX（仅内联 `.woff2` 字体，平均渲染 `0.17 ms`）与 Markdown 表格/列表渲染，拒绝满屏 `$`、`\` 源码符号；
  - **视觉能力守卫 + 字符级精准框选提字**：`Alt` + 拖拽框选时同时裁 2.6x 高清 PNG 并按几何坐标精确提取框内文字；纯文本极速模型自动走框内文字精准秒译，遇纯图/无文字层公式时安全拦截并提供一键转交左侧多模态智能体，彻底杜绝越界翻译附近整页内容。
- **D 盘人类可读 Markdown 单一事实热词库**：
  - 自动将数据与缓存分离：所有机器缓存收纳进 `D:\SlideTutorData\.cache\`，`D:\SlideTutorData\热词库\` 中每门课仅保留干净的 `<课程名>.md` 与自动维护的 `_总览索引.md`；
  - 用 Typora / VS Code / 记事本直接修改 `.md` 表格，插件读取自动热生效；
  - 插件内提供双栏**全盘热词库总览**、跨课共享/合并、双击行内编辑、复制 Markdown 表格与一键在 Windows 资源管理器定位文件。
- **4 状态常驻热词库按钮**：按课件文件哈希自动识别 `✦ 生成热词库` / `↻ 更新热词 (+N)` / `✓ 热词库 (N)` / `⏳ 生成中…`，支持全课与新增课件增量更新。
- **极速启动与流畅翻页**：后台异步建全文索引、小课件单 RPC 首片内联秒开、大 PDF 6 路并发传输、轻量首屏配置；支持防误触左/右键单击翻页、键盘 `←`/`→`/`Space` 翻页、`<`/`>` 切换上一份/下一份课件、4 色无阻塞荧光笔与事件驱动真实同步提示。

---

## 一键安装与更新

### 方式一：普通用户免编译一键安装 / 更新（推荐）

需要环境：**Windows 10/11**、**Node.js 20+**、**Antigravity 桌面端**（阅读 `.pptx/.ppt` 需本机已安装 WPS、PowerPoint 或 LibreOffice 之一）。

在 PowerShell 中运行以下脚本即可从 GitHub Releases 自动下载最新版本、校验 SHA-256 并部署到 Antigravity 插件目录（**以后更新再次运行即可，绝不覆盖你的 API Key、热词库和自定义提示词**）：

```powershell
irm https://raw.githubusercontent.com/Lyle-0611/slide-tutor/main/scripts/install-from-release.ps1 | iex
```

> 或手动到 [Releases 页面](https://github.com/Lyle-0611/slide-tutor/releases) 下载最新 `slide-tutor-v*.zip`，解压到 `%USERPROFILE%\.gemini\config\plugins\slide-tutor\` 后重启/刷新 Antigravity MCP 服务即可。

### 方式二：开发者源码克隆、修改与更新

```powershell
git clone https://github.com/Lyle-0611/slide-tutor.git
cd slide-tutor
npm install
npm run build
npm run deploy
```

后续拉取最新更新并一键重新部署：

```powershell
npm run update
```

### 干净卸载

```powershell
npm run uninstall
```
> 默认仅卸载插件程序，**完整保留**你在 `D:\SlideTutorData\热词库\` 与插件数据目录中的热词库、荧光笔和自定义模板。

---

## 源码结构与模块划分

| 目录 | 模块职责 | 详细文档 |
| --- | --- | --- |
| `src/ui/` | **Module A** — React + PDF.js v4 + 离线 KaTeX 阅读器界面 | [ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| `src/server/` | **Module B** — MCP Server、Markdown 热词库存储、索引、WPS COM 桥接、极速通道 | [API.md](docs/API.md) |
| `src/shared/` | **Shared Contract** — 前后端共享 TypeScript 契约 | [DEVELOPMENT_PLAN.md](docs/DEVELOPMENT_PLAN.md) |
| `scripts/`、`plugin/`、`.github/` | **Module C** — 构建、治理校验、打包发布、安装/卸载脚本与 CI/CD | [DEVELOPMENT_PLAN.md](docs/DEVELOPMENT_PLAN.md) |
| `tests/`、`defaults/`、`docs/` | **Module D** — 6 套自动化测试、热改提示词模板、架构文档与 ADR 决策库 | [decisions/](docs/decisions/) |

---

## 本地开发、测试与团队协作规范

本项目参考严谨的现代人机协作工程规范搭建，支持单人模拟完整团队（开发 → PR 自审 → CI 门禁 → Tag 自动发版）或多人协作：

- 人类开发与 Git 三阶段分支协作指南：请先阅读 **[HUMANS.md](HUMANS.md)**
- AI Coding Agent 强制开发规范与模块边界：请先阅读 **[AGENTS.md](AGENTS.md)**
- 本地一站式质检与部署命令：

```powershell
npm run governance      # 校验 VERSION 同步、目录规范与零隐私泄露
npm run typecheck       # TypeScript 静态类型检查
npm run build           # 编译服务端并打包单文件 MCP App HTML
npm test                # 运行全量 6 套跨平台自动化测试
npm run package:release # 生成 dist/release/slide-tutor-v<VERSION>.zip 与 .sha256
npm run release:local   # 一键执行 governance + typecheck + build + test + deploy
```

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。欢迎 Fork、二次开发与提交 Pull Request。
