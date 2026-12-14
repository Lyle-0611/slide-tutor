# 总体架构设计（ARCHITECTURE）

**多语言课件阅读助手（Slide Tutor）** 是一个遵循 MCP Apps（SEP-1865）规范的桌面端单进程插件，采用「**本地 Node.js MCP Server + 离线单文件 React MCP App**」双层架构，完全运行于本地用户会话内，零云端强绑定。

---

## 1. 分层架构总览

```mermaid
flowchart LR
  subgraph Host["Antigravity Desktop Host"]
    Agent["多模态智能体 (Model)"]
    UI["MCP App Iframe (global / aux_pane)"]
  end

  subgraph Server["Node.js MCP Server (dist/server.mjs)"]
    Router["MCP Tool & Resource Router"]
    Scanner["scanner.ts<br/>目录扫描与 TTL 缓存"]
    Converter["converter.ts<br/>WPS/PPT/LO COM 桥接"]
    Indexer["indexer.ts<br/>异步全文与备注索引"]
    FastLLM["fast-translate.ts<br/>视觉守卫 + 极速通道"]
    Prompts["prompt-engine.ts<br/>8 套热改提示词引擎"]
    Storage["storage.ts<br/>Markdown 热词库 + .cache"]
  end

  subgraph Disk["本地磁盘"]
    Slides["课程课件目录<br/>(只读，绝不污染)"]
    GlossaryMD["D:\\SlideTutorData\\热词库\\<br/><课程名>.md + _总览索引.md"]
    CacheDir["D:\\SlideTutorData\\.cache\\<br/>pdf-cache / index / highlights / captures"]
    PluginData["${PLUGIN_DATA}<br/>prompts / fast-llm.json / recent-workspaces"]
  end

  Agent <-->|Model Tools / stdio JSON-RPC| Router
  UI <-->|App-Only Tools / postMessage -> stdio| Router
  Router --> Scanner & Converter & Indexer & FastLLM & Prompts & Storage
  Scanner & Converter --> Slides
  Storage --> GlossaryMD & CacheDir & PluginData
```

---

## 2. 核心设计约束

1. **严格默认 CSP 自包含渲染**：
   - `ui://slide-tutor/app.html` 由 Vite + `vite-plugin-singlefile` 打包成单一 HTML 文件（体积约 2.83 MB，严格控制在 10 MiB 宿主上限内）；
   - `pdfjs-dist` v4 通过 `globalThis.pdfjsWorker` 在主线程安全运行，不发起外部 worker 请求；
   - `KaTeX` 仅打包现代 `.woff2` 字体，完全离线渲染数学公式。
2. **MCP stdio 通道零污染**：
   - `src/server/index.ts` 启动首行即把 `console.log/info/warn/debug` 重定向到 `stderr`，防止任何第三方库（如 `pdfjs-dist` 警告输出）破坏 JSON-RPC 协议帧。
3. **数据与缓存物理分离**：
   - 原始课程文件夹保持 **100% 只读无污染**；
   - 用户核心知识资产（热词库）单独平铺于 `D:\SlideTutorData\热词库\<课程名>.md`（无 D 盘时自动回退至 `${PLUGIN_DATA}`），机器临时缓存（`pdf-cache`、`index`、`highlights`、`captures`、`course.json`）统一收拢在 `.cache/` 目录内。

---

## 3. 核心业务链路

### 3.1 启动与大课件加载链路
1. **并发启动**：MCP App 连接后同时触发 `app_list_files` 与 `app_get_config(lite: true)`，目录列表一返回即恢复上次阅读位置，无需等待全盘他课词库和 8 套提示词加载。
2. **单 RPC 秒开 + 6 路并发传输**：
   - `app_prepare_document` 立即返回 `PreparedDocumentInfo` 与首片 `firstChunkBase64`（`512 KB` 二进制 / ~`682 KB` Base64），≤ 512 KB 课件 1 次 RPC 即可完成传输；
   - 大课件由前端 6 路并发拉取剩余分片，服务端通过 `fileHash -> pdfPath` 内存缓存直接按字节偏移切片，零目录重扫；
   - 全文文本索引改由服务端 `setImmediate` 后台异步构建，不阻塞首屏渲染。

### 3.2 快慢双轨翻译与防越界链路
1. **L0（0ms 本地）**：划词或框选松手时，在前端立即匹配当前课程术语表并弹出术语速览。
2. **L1（0.6~1.5s 极速气泡）**：
   - 划词选区提取标准文本；`Alt` + 拖拽框选同步裁剪 2.6x 高清 PNG，并调用 `extractTextInRegion` 做字符级几何坐标提字；
   - 后端通过 `buildFocusedSlideContext` 构造以选中词为中心的**当前页邻近窗口**（避免被上一页占满截断），并在系统提示与模板中硬隔离参考语境与待翻译目标；
   - 视觉能力守卫（`supportsVisionModel`）：纯文本模型（如 DeepSeek）遇到带文字框选自动切纯文本秒译，遇到无文字层纯图时安全拦截并提供一键转交左侧多模态智能体；
   - 返回结果经本地 `<think>` 清洗后，由 `bubbleMarkdown.ts`（Markdown + KaTeX，平均耗时 `< 1ms`）安全渲染。
3. **L2（左侧 Antigravity 多模态智能体）**：
   - 纯文字深度讲 / 追问走零工具单回合直达通道；
   - 框选公式/图表/整页翻译保存高清 PNG 至 `.cache/captures/`，智能体通过 `get_capture_context(captureId)` 回调拉取附图 1（裁剪目标）与附图 2（整页参考），触发前端真实事件驱动进度提示。

### 3.3 4 状态热词库生命周期
- 基于当前课程所有课件的 `fileHash` 集合与 `course.json` 中的 `glossaryGenMeta` 快照比对：
  - `not_generated`：尚未通读建表且手动词条 `< 10`；
  - `stale (+N)`：检测到 `N` 份新增或内容变动的课件，支持仅针对新增课件做增量提取；
  - `ready (N)`：已覆盖全部当前课件，或已绑定共享课程词库，或手动维护 ≥ 10 条术语；
  - `generating`：极速模型或左侧智能体正在通读建表中。

---

## 4. 关键状态机一览

| 子系统 | 状态流转 | 源码位置 |
| --- | --- | --- |
| 翻页防误触（Click-Guard） | `mousedown` 记录是否存在浮条/气泡/选区 → `mouseup` 仅在无拖拽 (`< 5px`)、无已有浮层、未命中荧光笔时左键翻下页 | `src/ui/components/SlideCanvas.tsx` |
| 热词库 4 状态 | `not_generated` → `generating` → `ready` →（新增课件）→ `stale (+N)` → `ready` | `src/server/storage.ts` |
| 智能体同步提示 | 纯文字：`sent`（4.5s 自动淡出）；多模态：`waiting_context` →（真实 `get_capture_context`）→ `context_loaded`；通读：`overview_running` →（真实 `upsert_glossary_terms`）→ `done` | `src/server/index.ts`, `src/ui/components/AgentProgressBar.tsx` |
