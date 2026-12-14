# ADR-0001：采用纯 TypeScript MCP Server 与 WPS/Office COM 转换桥接

- **状态**：已批准（Accepted）
- **决策日期**：2026-12-03
- **适用范围**：MCP 后端运行时、PPTX/PPT 转 PDF 转换与原生文件夹选择

## 背景

Windows 理工科学生的课件常以 `.pptx` / `.ppt` 与 `.pdf` 混存，且部分 Windows 机器上的 `python.exe` 指向失效的 Microsoft Store 别名或缺少完整虚拟环境。若 MCP 后端依赖 Python + `python-pptx` + `PyMuPDF`，不仅部署门槛高，还难以高保真还原 PowerPoint/WPS 中的复杂数学公式与矢量图表。

## 决策

1. **100% TypeScript / Node.js 运行时**：MCP Server 编译为单文件 `dist/server.mjs` 并随包携带 `dist/pdfjs/`，仅依赖用户本机 Node.js 20+，零 Python/venv 依赖。
2. **PPTX/PPT 转换降级链路**：通过 `scripts/convert-ppt.ps1` 按 `WPS COM (kwpp.Application)` → `PowerPoint COM` → `LibreOffice` 顺序自动探测；转换前必须拷贝源文件到临时路径、以只读无窗口方式打开，且**绝不退出用户原本正在运行的 WPS/PowerPoint 进程**。
3. **原生文件夹选择**：通过 `scripts/pick-folder.ps1` 调用 Win32 `IFileOpenDialog` (`FOS_PICKFOLDERS`) 提供现代资源管理器选择器，并保留 `.NET 4.8 FolderBrowserDialog` 回退。
4. **stdio 协议保护**：在 `src/server/index.ts` 首行将 `console.log/info/warn/debug` 重定向至 `stderr`，杜绝第三方库警告污染 MCP stdio JSON-RPC。

## 风险与边界

- COM 自动化与 Win32 文件对话框为 Windows 专有能力；在 Linux CI 中通过自动化单元测试验证核心存储、索引、传输与协议逻辑，原生 COM 转换单独在 Windows 实机验证。
