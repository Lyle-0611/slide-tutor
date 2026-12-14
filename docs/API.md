# MCP 接口与数据契约（API）

本文档定义 `slide-tutor_slide-tutor` MCP Server 对外暴露的全部 **Resources**、**Model Tools**（供 Antigravity 智能体调用）与 **App-Only Tools**（`visibility: ["app"]`，仅供前端 MCP App 调用，对对话模型隐藏）。

公共数据结构定义唯一以 [src/shared/types.ts](../src/shared/types.ts) 为准。

---

## 1. MCP Resources

| URI | MIME Type | 用途 |
| --- | --- | --- |
| `ui://slide-tutor/app.html` | `text/html;profile=mcp-app` | 离线单文件 MCP App 前端页面（内存按 `mtimeMs` 缓存，`< 10 MiB`） |
| `slide-tutor://capture/{captureId}` | `text/plain` | 供 `updateModelContext` 挂入输入框时引用的选区上下文资源 |

---

## 2. Model Tools（智能体可见）

| 工具名 | 参数摘要 | 职责 |
| --- | --- | --- |
| `open_slide_reader` | `workspacePath?`, `filePath?`, `page?`, `highlightText?` | 声明 `aux_pane`（含 `hideFloatingComposer: true`，仅在当前插件页隐藏底部悬浮输入条）与 `global` 双入口；打开阅读器或反控阅读器跳转至指定课件与页码 |
| `list_course_files` | `workspacePath?` | 列出当前课程目录中所有 `.pptx/.ppt/.pdf` 课件与页数 |
| `get_course_outline` | `workspacePath?`, `filePath?` | 返回逐页标题大纲与备注标记，供全课通读（避免消耗海量 Token 硬读全文） |
| `read_slides` | `filePath`, `startPage=1`, `endPage?`, `workspacePath?` | 按页码区间读取单份课件正文与演讲者备注 |
| `search_course` | `query`, `workspacePath?`, `maxHits=15` | 跨全课课件检索符号定义、定理与关键词并返回页码片段 |
| `get_capture_context` | `captureId` | 多模态深读核心接口：返回附图 1（2.6x 高清裁剪目标）、附图 2（整页参考）、前后页正文、备注与课程术语表，同时推进前端同步提示状态至 `context_loaded` |
| `list_course_highlights` | `workspacePath?`, `filePath?`, `color?` | 汇总学生在当前课程中用 4 色荧光笔标记的重点段落 |
| `get_glossary` | `workspacePath?` | 读取当前课程（或其共享源课程）Markdown 热词库条目 |
| `upsert_glossary_terms` | `workspacePath?`, `terms[]` | 批量新增/更新课程术语至 `.md` 热词库，批量写入（≥ 5 条）时记录文件哈希快照并将活动通读任务推进至 `done` |
| `set_workspace_preset` | `workspacePath?`, `presetId`, `customName?`, `customSubject?`, `customInstruction?` | 为当前课程文件夹绑定或创建专属学科预设 |

---

## 3. App-Only Tools（`visibility: ["app"]`，对模型隐藏）

### 3.1 健康检查与课程工作区
| 工具名 | 参数 | 返回核心字段 |
| --- | --- | --- |
| `app_ping` | `workspacePath?` | `ok`, `serverVersion`, `workspacePath`, `dataDir`, `timestamp` |
| `app_list_files` | `workspacePath?`, `refresh?` | `workspacePath`, `isInternalDefault`, `recentWorkspaces`, `readingState`, `files[]`（快速页数探测，零阻塞索引） |
| `app_pick_folder` | `initialDirectory?` | 调用原生 Win32 `IFileOpenDialog` 返回 `cancelled`, `folderPath`, `recentWorkspaces` |
| `app_remove_recent_workspace` | `workspacePath` | `recentWorkspaces[]` |
| `app_save_reading_state` | `workspacePath?`, `relativePath`, `page` | 持久化阅读位置以同步 `global` 与 `aux_pane` |
| `app_clear_reading_state` | `workspacePath?` | 关闭当前课件时清除上次打开记录 |

### 3.2 文档转换与并发分片流式加载
| 工具名 | 参数 | 返回核心字段 |
| --- | --- | --- |
| `app_prepare_document` | `workspacePath?`, `filePath`, `fileHash?` | `PreparedDocumentInfo`（含 `totalChunks`, `chunkSize=524288`, `firstChunkBase64`）；后台 `setImmediate` 异步补建索引 |
| `app_get_pdf_chunk` | `workspacePath?`, `filePath`, `fileHash?`, `chunkIndex`, `chunkSize?` | 优先命中内存 `fileHash -> pdfPath` 缓存直读切片，返回 `base64`, `chunkIndex`, `totalChunks` |

### 3.3 多模态采集、事件驱动进度与极速通道
| 工具名 | 参数 | 返回核心字段 |
| --- | --- | --- |
| `app_save_capture` | `workspacePath?`, `filePath`, `page`, `kind`, `templateKey`, `selectedText?`, `customQuestion?`, `rect?`, `cropPngBase64?`, `fullPagePngBase64?` | `captureId`, `captureUri`, `renderedPrompt`, `shortContext`, `expectsToolCallback`, `actionLabel` |
| `app_get_agent_progress` | `captureId` | `mode`, `phase` (`waiting_context` / `context_loaded` / `overview_running` / `done`), `elapsedMs`, `label`, `detail` |
| `app_render_course_overview` | `workspacePath?`, `incrementalOnly?` | `renderedPrompt`, `status`, `taskId`（注册真实后台通读任务） |
| `app_fast_generate_glossary` | `workspacePath?`, `incrementalOnly?` | 使用已配置的极速模型直接通读大纲并增量/全量写入热词库 |
| `app_fast_translate` | `workspacePath?`, `filePath`, `page`, `mode`, `kind`, `selectedText?`, `cropPngBase64?` | 带视觉能力守卫与本页居中上下文窗口的极速气泡翻译/快解，返回 `ok`, `text`, `latencyMs`, `modelUsed`, `error?`, `errorCode?` |
| `app_save_fast_llm` / `app_test_fast_llm` | `provider`, `baseUrl`, `apiKey`, `model` | 仅读写本地 `fast-llm.json`，API Key 绝不暴露给任何 Model Tool |

### 3.4 荧光笔、提示词、预设与全盘 Markdown 热词库
| 工具名 | 参数 | 职责 |
| --- | --- | --- |
| `app_get_highlights` / `app_add_highlight` / `app_update_highlight_color` / `app_delete_highlight` | `workspacePath?`, `fileHash`, ... | 按课件哈希持久化 4 色归一化坐标荧光笔 |
| `app_get_config` | `workspacePath?`, `lite?` | 返回 `SlideTutorConfigPayload`；`lite=true` 供首屏快速启动跳过全盘他课与 8 套提示词全文读取 |
| `app_save_prompt` / `app_reset_prompt` | `key`, `content?` | 热编辑/恢复 8 套 Markdown 提示词模板 |
| `app_save_presets` / `app_set_workspace_preset` / `app_dismiss_onboarding` | `workspacePath?`, ... | 学科预设管理与按文件夹独立绑定 |
| `app_save_glossary` / `app_set_glossary_source` | `workspacePath?`, ... | 保存当前课 `.md` 热词库或绑定共享词库来源 |
| `app_get_library_glossary` / `app_save_library_glossary` / `app_merge_library_glossary` / `app_delete_library_glossary` | `libId` / `sourceLibId`, ... | 全盘课程热词库跨课预览、行内编辑、合并与清空 |
| `app_pick_storage_root` | `{}` | 自定义数据总库根目录（内置防嵌套校验，禁止选入 `.cache` / `courses` / `热词库` 子目录） |
| `app_reveal_in_explorer` | `targetPath` | 路径白名单校验后调起 Windows 资源管理器打开目录或选中 `.md` 文件 |
