## 变更摘要

<!-- 一两句话说清楚这次 PR 解决了什么问题或新增了什么能力 -->

## 涉及模块（对应 `docs/DEVELOPMENT_PLAN.md`）

- [ ] Shared Contract (`src/shared/`)
- [ ] Module A — 前端阅读器 (`src/ui/`)
- [ ] Module B — MCP 后端服务 (`src/server/`)
- [ ] Module C — 构建与发布工程 (`scripts/`, `plugin/`, `.github/`)
- [ ] Module D — 测试、提示词与文档 (`tests/`, `defaults/`, `docs/`)

## 合并前自检（Human Gate — 见 `HUMANS.md`）

- [ ] 已本地运行 `npm run governance`（VERSION 同步、无密钥/个人路径泄露）
- [ ] 已本地运行 `npm run typecheck` 与 `npm run build`
- [ ] 已本地运行 `npm test`（全部测试套件通过）
- [ ] 未提交 `node_modules/`、`dist/`、`.env`、`fast-llm.json` 或临时文件
- [ ] 如涉及接口、架构或用户可见行为变化，已同步更新 `docs/API.md` / `docs/ARCHITECTURE.md` / `CHANGELOG.md`
- [ ] （发版前可选）已在本地真实课件中部署验证，未破坏存量用户热词库与荧光笔数据
