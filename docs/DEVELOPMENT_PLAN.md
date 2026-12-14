# 开发计划与模块分工规范（DEVELOPMENT_PLAN）

## 1. 当前版本与定位

- **当前版本**：见根目录 `VERSION`（`1.0.0`），为版本号唯一真源。
- **目标平台**：Windows 10/11 桌面端 Antigravity（Node.js 20+）；自动化单元测试同时兼容 Linux CI（Ubuntu）无头回归运行。
- **插件标识**：安装目录与插件 ID 固定为 `slide-tutor`，MCP 服务命名空间固定为 `slide-tutor_slide-tutor`，以保证存量用户平滑升级不断档。

---

## 2. 模块职责与文件归属铁律

为便于单人模拟团队分工及未来多人协作，项目按职责严格划分为 4 个模块 + 1 个公共契约层：

| 模块 | 归属路径 | 核心职责 | 严禁越界修改 |
| --- | --- | --- | --- |
| **Shared Contract** | `src/shared/` | 前后端唯一共享 TypeScript 类型定义 | 不得引入 Node.js 或浏览器 DOM 运行时依赖 |
| **Module A — 前端阅读器** | `src/ui/`、`vite.config.ts` | PDF.js 渲染、文字层与字符级框选提字、荧光笔、KaTeX 气泡、全盘词库总览 UI、工具栏与抽屉 | 严禁直接依赖或修改 `src/server/` 私有实现 |
| **Module B — MCP 后端服务** | `src/server/` | MCP 路由、课程扫描、WPS/Office 转换桥、后台索引、Markdown 热词库存储、极速模型与视觉守卫、提示词引擎 | 严禁修改 `src/ui/` 组件或样式 |
| **Module C — 构建与发布工程** | `scripts/`、`plugin/`、`.github/`、`VERSION`、`package.json` | 编译打包、版本同步与治理门禁、Release 压缩包与校验和、安装/更新/卸载脚本、GitHub Actions | 不得修改业务逻辑实现 |
| **Module D — 测试、提示词与文档** | `tests/`、`defaults/`、`docs/`、`README.md`、`CHANGELOG.md` | 6 套跨平台回归测试、默认提示词与伴读规则、架构/API/ADR 文档 | 不得修改生产业务代码 |

> 跨模块任务须按 `src/shared/` → `src/server/` → `src/ui/` → `docs/API.md` → `tests/` 顺序推进，并在 PR 描述中显式标注涉及的全部模块。

---

## 3. 本地构建、门禁与发版命令

```powershell
# 1. 仓库治理校验（VERSION 同步、敏感路径/密钥泄露扫描、必需文档校验）
npm run governance

# 2. TypeScript 静态类型检查
npm run typecheck

# 3. 编译服务端 (dist/server.mjs + dist/pdfjs/) 与打包单文件前端 (dist/app.html)
npm run build

# 4. 全量跨平台自动化测试（在隔离临时目录运行，绝不触碰用户真实数据）
npm test

# 5. 构建可发布 zip 压缩包与 .sha256 校验和（输出至 dist/release/）
npm run package:release

# 6. 本地一站式验证并部署到 ~/.gemini/config/plugins/slide-tutor/
npm run release:local
```

---

## 4. 版本升级与发布标准流程

1. 在特性分支完成功能开发与对应测试，通过 PR 合入 `staging` 分支并实机验收。
2. 准备正式发版时，统一更新以下三处版本号与变更记录（`npm run governance` 会自动强校验三处一致）：
   - `VERSION`
   - `package.json` (`version`)
   - `plugin/plugin.json` (`version`)
   - `CHANGELOG.md`（补充本次发布条目）
3. 通过 PR 合入 `main` 分支，确保 `slide-tutor-ci` 全部通过。
4. 在 `main` 上打 annotated tag 并推送：
   ```powershell
   git tag -a v<VERSION> -m "Release v<VERSION>"
   git push origin v<VERSION>
   ```
5. GitHub Actions 的 `slide-tutor-release` 自动执行不可变版本身份校验、复用 `ci.yml` 门禁、生成 `slide-tutor-v<VERSION>.zip` 与 `.sha256` 并发布至 GitHub Releases。
