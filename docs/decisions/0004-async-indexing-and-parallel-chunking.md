# ADR-0004：后台异步建索引与 6 路并发 PDF 分片传输

- **状态**：已批准（Accepted）
- **决策日期**：2026-12-13
- **适用范围**：`src/server/index.ts`、`src/server/converter.ts`、`src/server/storage.ts`、`src/ui/App.tsx`

## 背景

MCP App 受限于工具返回体积上限，PDF 需分片经由 `app-only` 工具传输至前端渲染。早期实现存在四重串行阻塞：启动时串行 `app_list_files` → `app_get_config` → `openFile`；`app_list_files` 同步解压 `.pptx` 且全量解析索引 JSON；`app_prepare_document` 同步阻塞抽取大 PDF 全文；前端逐片串行拉取 `384 KB` 分片且服务端每片均重扫整个课程目录。

## 决策

1. **零阻塞列目录与后台异步建索引**：
   - `storage.readCachedPageCount()` 仅读取索引文件前 512 字节正则提取 `pageCount`，绝不在列目录时解压 `.pptx` 或 `JSON.parse` 全文；
   - `app_prepare_document` 立即返回分片元数据，并通过 `setImmediate` 在后台去重异步构建文本索引。
2. **首片内联 + 512 KB 分片 + 6 路并发拉取 + 路径缓存**：
   - 分片大小提升至 `512 KB`（~`682 KB` Base64，留足 1 MiB 安全余量）；
   - `app_prepare_document` 内联首片 `firstChunkBase64`（≤ 512 KB 课件 1 次 RPC 秒开）；
   - 前端对剩余分片采用 6 路并发 worker 池并与 `app_get_highlights` 并行，辅以 `openSeqRef` 竞态保护防止快速切课件错乱；
   - 服务端通过内存 `fileHash -> pdfPath` 映射直读分片，彻底消除拉分片时的重复目录扫描。
3. **启动并发与轻量首屏配置**：
   - 前端连接后并发拉取 `app_list_files` 与 `app_get_config(lite: true)`，文件列表就绪立即恢复上次课件；8 套提示词全文与全盘他课列表延迟至打开设置弹窗时按需加载；
   - `loadAppHtml()` 按文件 `mtimeMs` 内存缓存单文件 HTML。

## 验证指标

- 30 份课件 + 轻量配置并行启动：`~145 ms`；
- 120 KB 课件单 RPC 打开：`~17 ms`；
- 4.2 MB 大课件 6 路并发加载：`~760 ms`（字节级一致校验通过）。
