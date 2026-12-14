# Changelog

All notable changes to **多语言课件阅读助手（Slide Tutor）** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-14

### Added
- **双入口原生 MCP App 阅读器**：同时支持左侧边栏 `global` 居中全屏模式与右侧 `aux_pane` 分屏伴读模式，自动同步上次阅读课件与页码。
- **WPS / PowerPoint / LibreOffice 自动无感转 PDF**：按 `kwpp.Application` → `PowerPoint.Application` → `LibreOffice` 顺序降级探测，拷贝临时副本后台只读转换，绝不干扰用户正在使用的 WPS 窗口。
- **快慢双轨翻译与本地 KaTeX + Markdown 气泡**：
  - 本地 0ms 热词库即时匹配；
  - 极速气泡支持 DeepSeek / 硅基流动 / Gemini Flash / 本地 Ollama，内置离线 KaTeX（仅打包 `.woff2` 字体，平均渲染耗时 `< 1ms`）与安全 Markdown 表格/列表渲染；
  - 纯文本模型视觉能力守卫，框选无文字层纯图时安全引导一键转交多模态智能体。
- **字符级精准框选提字与硬边界翻译**：`Alt` + 拖拽框选时同步裁剪 2.6x 高清 PNG 并按屏幕几何坐标精确提取框内文字，结合当前页居中上下文窗口与硬边界提示词，彻底杜绝翻译越界。
- **D 盘人类可读 Markdown 单一事实热词库**：自动收纳机器缓存至 `.cache/`，在 `热词库/` 目录为每门课生成干净的 `<课程名>.md` 与 `_总览索引.md`，外部编辑器修改即时热生效；内置双栏全盘词库总览、跨课共享/合并、行内编辑与一键定位资源管理器。
- **4 状态常驻热词库按钮**：按课件文件哈希自动感知 `未生成 / 有新增课件 (+N) / 已最新 / 生成中`，支持增量更新与极速直生。
- **全链路启动与传输提速**：后台异步建文本索引、单 RPC 首片内联秒开、6 路并发拉取大 PDF 分片、轻量首屏配置与 `app.html` 内存缓存。
- **事件驱动真实同步提示**：纯文字深度讲/追问即发即回执，多模态框图严格绑定 `get_capture_context` 回调，全课通读严格绑定 `upsert_glossary_terms` 写入回调。
- **标准化团队协作与 CI/CD 工程体系**：完整 `HUMANS.md`、`AGENTS.md`、`docs/` 架构与 API 文档、4 篇 ADR 架构决策记录、6 套跨平台自动化测试、GitHub Actions CI 门禁与 `v*` 标签自动签名发布流水线。

### Changed
- 取消滚动条触顶/触底自动翻页，翻页统一由鼠标左右键单击（带防误触保护）、键盘方向键/空格、边缘箭头与底部滑块控制（保留 `Ctrl + 滚轮` 缩放）。
