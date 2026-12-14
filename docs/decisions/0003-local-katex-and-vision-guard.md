# ADR-0003：离线精简 KaTeX 渲染、字符级框选提字与视觉能力守卫

- **状态**：已批准（Accepted）
- **决策日期**：2026-12-13
- **适用范围**：`src/ui/lib/bubbleMarkdown.ts`、`src/ui/lib/pdfTextLayer.ts`、`src/server/fast-translate.ts`、`vite.config.ts`

## 背景

理工科英文课件包含大量数学公式与专业符号，早期版本暴露出两个核心痛点：
1. 极速气泡以纯文本直出，模型输出的 Markdown 与 LaTeX 源码（`$...$`、`\frac`、`**`、`| --- |`）直接显示给学生，可读性差；
2. 框选区域（`Alt` + 拖拽）未提取框内 PDF 文字，当极速模型为纯文本模型（如 `deepseek-chat`）时无法识别图片，叠加 `neighbor.formatted` 将上一页摘要置于前部并硬截断的缺陷，导致框选单个词时错误翻译附近整页内容。

## 决策

1. **离线 KaTeX + 安全 Markdown 渲染（零延迟影响）**：
   - 在 `vite.config.ts` 通过自定义插件剔除 `katex.min.css` 中的 `.woff` 与 `.ttf` 冗余字体引用，仅内联现代 `.woff2` 字体（节省 > 1 MB 单文件体积，总包仅 ~2.83 MB `< 10 MiB`）；
   - `bubbleMarkdown.ts` 在本地完成 `<think>` 剥离、XSS 转义、Markdown 表格/列表与 KaTeX 公式渲染，实测平均耗时 `< 0.2 ms`，完全不拖慢生成速度。
2. **字符级几何框选提字**：
   - `extractTextInRegion()` 对与框选矩形部分相交的 PDF `<span>` 按字符 `Range.getBoundingClientRect()` 逐字判定（中心点落框内或重叠面积 ≥ 50%），避免框住单个词时吸进同行邻近词。
3. **本页居中语境窗口 + 纯文本模型视觉守卫 + 硬边界提示词**：
   - `buildFocusedSlideContext()` 优先以目标词为中心截取当前页窗口；
   - `supportsVisionModel()` 精准区分视觉模型与纯文本模型：纯文本模型遇到带文字框选自动切纯文本秒译，遇到无文字层纯图时返回 `vision_unsupported` 并在气泡内提供一键转交左侧多模态智能体按钮；
   - 提示词模板严格隔离「消歧参考语境（严禁翻译）」与「严格待翻译目标」。

## 风险与边界

- 若未来新增小众视觉模型命名不在 `supportsVisionModel()` 匹配规则中，仅需补充对应模型名正则即可，且不影响左侧 Antigravity 多模态智能体通道。
