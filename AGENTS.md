# AGENTS.md

> **当前仓库现状**：默认主分支为 `main`，配套推荐 `staging` 预发布分支与特性分支流；正式发布由 `main` 上的 `v*` 标签触发 `.github/workflows/release.yml` 自动校验并打包。此自动化流程不改变“每次远程推送与正式发布均须取得 Human 授权”的铁律。

本文件是写给 AI Coding Agent 的强制开发规范，约束所有在本仓库内执行的功能开发、缺陷修复、重构、文档维护与测试工作。

---

## 1. 开工前强制阅读流程

在修改任何代码文件之前，Agent 必须先阅读并理解当前仓库的核心文档，不得凭记忆或通用经验猜测项目约定。

### 1.1 必读全局文档
每次任务开始前必须先读：
- `README.md` —— 产品定位、核心特性与安装/开发入口
- `docs/DEVELOPMENT_PLAN.md` —— 模块划分、文件归属铁律与验证命令
- `docs/ARCHITECTURE.md` —— 总体分层、PDF 渲染、双轨翻译与 Markdown 热词库架构
- `docs/API.md` —— MCP Model 工具、App-Only 工具与 Resource 通信契约

### 1.2 涉及架构或关键约束时必读 ADR
- `docs/decisions/0001-pure-ts-mcp-and-wps-com-bridge.md` —— 纯 TS MCP Server 与 WPS/Office COM 转换桥接边界
- `docs/decisions/0002-markdown-single-source-glossary.md` —— D 盘人类可读 Markdown 单一事实热词库与 `.cache/` 隔离规范
- `docs/decisions/0003-local-katex-and-vision-guard.md` —— 离线 KaTeX 精简字体打包、字符级框选提字与纯文本模型视觉守卫
- `docs/decisions/0004-async-indexing-and-parallel-chunking.md` —— 后台异步索引、首片内联与 6 路并发 PDF 传输

### 1.3 模块归属与修改边界铁律
严格遵守 [docs/DEVELOPMENT_PLAN.md](docs/DEVELOPMENT_PLAN.md) 中的模块归属表：

| 模块 | 归属目录 | 允许修改范围 | 严禁越界触碰 |
| --- | --- | --- | --- |
| **Module A — 阅读器前端** | `src/ui/` | `src/ui/`、`vite.config.ts` | `src/server/` 私有存储/转换逻辑（只能通过 `src/shared/types.ts` 与 `docs/API.md` 契约通信） |
| **Module B — MCP 后端服务** | `src/server/` | `src/server/` | `src/ui/` React 组件与样式 |
| **Module C — 构建与发布工程** | `scripts/`、`plugin/`、`.github/` | `scripts/`、`plugin/`、`.github/`、`VERSION`、`package.json` | 业务功能源码（除版本注入外） |
| **Module D — 测试、提示词与文档** | `tests/`、`defaults/`、`docs/` | `tests/`、`defaults/`、`docs/`、`README.md`、`CHANGELOG.md` | 生产业务代码 |
| **Shared Contract — 公共契约** | `src/shared/` | 前后端共享类型接口（跨模块变更须先确认任务范围） | 不得放入运行时重依赖或平台相关实现 |

如果用户需求明确跨模块（例如同时新增一个 App-Only 工具及对应前端按钮），须先在方案中列出涉及的模块边界，再按契约同步修改 `src/shared/` → `src/server/` → `src/ui/` → `docs/API.md` → `tests/`。

---

## 2. 平台与运行时硬性红线

1. **MCP stdio 绝对纯净**：`src/server/index.ts` 顶部重定向 `console.log/info/warn/debug` 至 `stderr` 的保护逻辑严禁删除，防止第三方库向 `stdout` 打印字符破坏 JSON-RPC。
2. **严格 CSP 离线自包含**：前端打包为单一 HTML（`dist/app.html`，必须 `< 10 MiB`），严禁引入任何运行期外网 CDN 脚本/样式/字体；`pdfjs-dist` 必须维持线程内 worker，KaTeX 维持 `.woff2` 精简离线打包。
3. **零侵入用户数据与运行中 WPS**：
   - 任何转换操作必须拷贝临时文件且只读无窗口运行，严禁关闭用户已打开的 WPS/PowerPoint 主进程；
   - 任何部署/升级脚本严禁覆盖用户的 `${PLUGIN_DATA}` 与 `D:\SlideTutorData\热词库\`；
   - 自动化测试必须全部在 `os.tmpdir()` 隔离目录运行，严禁读写用户真实课程目录或真实 `D:\SlideTutorData\`。
4. **隐私与可移植底线**：严禁将任何 API Key、私有令牌、个人机器绝对路径（如 `C:\Users\<name>`）写入源码、测试或文档。

---

## 3. 核心工程职责与验证门禁

Agent 的目标不是“尽快改完”，而是交付**可追踪、可回滚、可审查、零回归**的工程变更。

每次修改完成后，必须按需执行本地验证门禁：

```powershell
npm run governance   # 版本同步 + 隐私路径/密钥泄露扫描 + 必需工程文件校验
npm run typecheck    # TypeScript 严格静态类型检查
npm run build        # 编译 dist/server.mjs、复制 dist/pdfjs/、打包 dist/app.html
npm test             # 全量 6 套跨平台自动化测试
```

回复用户时必须如实列出：修改了哪些文件、跑了哪些验证命令及结果、哪些检查未执行及原因。

---

## 4. 本地 Git 同步与 Push 红线

### 4.1 必须保持本地 Git 同步与零 untracked 文件
- 改动通过验证后，须检查 `git status` 与 `git diff`，确认无遗漏、无预期外的 `untracked` 临时文件或编译产物。
- 按逻辑拆分成清晰的本地提交（禁止 `update`、`fix`、`misc` 这类无意义提交信息），推荐使用 Conventional Commits 前缀：`feat:` / `fix:` / `docs:` / `refactor:` / `perf:` / `test:` / `chore:` / `ci:`。
- 若发现与当前任务明显无关的已有未提交修改，严禁擅自回滚或覆盖，应在收尾时向 Human 汇报。

### 4.2 严格遵守 Push 授权边界
- **默认禁止擅自 `git push`**：Agent 完成本地验证与 `commit` 后，应将推送、提 PR、合并与打正式 Tag 的决定权交给 Human。
- **仅在 Human 明确授权时才可执行推送**：
  - 允许在清晰授权下推送特性分支（`git push -u origin feature/...`）；
  - 向 `main` / `staging` 推送或推送 `v*` 标签，必须获得 Human 当下最新的显式授权，并在推送后汇报涉及的分支与提交范围；
- **永远禁止未经二次确认的破坏性推送**：严禁 `git push --force`、`git push --force-with-lease`、`git reset --hard` 覆盖远程历史。

---

## 5. 修改前 / 中 / 后自检清单

- **修改前**：完成文档阅读 → 核对调用链与类型契约 → 确认当前分支与工作区干净。
- **修改中**：保持改动小而清晰 → 复用现有模式与依赖 → 严守跨模块边界 → 不写死本机路径与密钥。
- **修改后**：跑通 `governance + typecheck + build + test` → 同步更新 `docs/API.md` / `docs/ARCHITECTURE.md` / `CHANGELOG.md`（若涉及接口、架构或用户可见变化）→ 检查 `git status` 零残留 → 本地清晰提交并向 Human 汇报。
