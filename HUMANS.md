# HUMANS.md

> **仓库协作定位**：本仓库默认主分支为 `main`，推荐在个人模拟团队开发时配套维护 `staging` 预发布检查分支。自动发版入口是 `main` 上版本提交对应的 `v*` 标签，经 CI 门禁全部通过后自动生成 GitHub Release 安装包；这不改变“所有远程推送与正式发版由 Human 把关”的原则。

这是写给人看的协作与把关手册。核心原则只有一句话：**Agent 负责干活，你负责开门。**

---

## 1. 你要负责什么

你是这个项目的项目负责人、Code Reviewer 与发布把关人。

AI Agent 可以帮你写代码、补测试、改文档，也可以在本地创建清晰的提交。但它不能替你决定哪些东西能推到远程仓库、哪些改动可以合并进测试分支、什么时候发布给用户。

你每次都要做好的事：

- 说清楚需求边界、涉及模块，以及做到什么程度算完成。
- 看一眼 Agent 改了哪些文件（`git status` / `git diff`）。
- 确认没有把 API Key、`.env`、`fast-llm.json`、`node_modules/`、`dist/`、本地日志或个人磁盘路径提交进仓库。
- 决定什么时候 `git push`。
- 决定什么时候把特性分支通过 PR 合并到 `staging`。
- 决定什么时候从 `staging` 合并到 `main` 并打 `v*` 标签正式发版。

---

## 2. 最重要的三道门（单人模拟团队分支流）

本项目推荐按以下三阶段推进：

```text
特性分支 (feature/* / fix/* / docs/*)  -->  staging (集成验证)  -->  main (稳定发布 + v* 标签)
```

可以把它们理解成三道门：

- **个人特性分支**：日常开发与修 Bug 的工作台，随时可以大胆试错、拆多次小提交。
- **`staging` 分支**：集成验证区。特性分支改完后通过 GitHub Pull Request 合进来，在这里跑完 CI 并在本地实机部署点一遍真实课件。
- **`main` 分支**：稳定主干与正式发版来源。只有经过 `staging` 验证、CI 全绿的改动才合进 `main`，并通过打 `v<VERSION>` 标签触发自动打包发布。

**不要跳门。** 没跑过 `npm run governance`、`npm run typecheck`、`npm run build`、`npm test` 的代码，不要直接合进 `main`。

---

## 3. 分支到底是什么

新手最容易误会：以为一个分支只存着自己改的那两三个文件。**不是的。**

每个分支都是一整套完整的项目货架：

- `main` 是正式店面里随时可以交付给用户的完整货架。
- `staging` 是后屋里正在逐项检查的完整货架。
- `feature/xxx` 是你和 Agent 正在动手改造的完整货架。

所以每次开工前先看一眼 `git branch`，确认自己在正确的分支上再开始干活。

---

## 4. 个人特性分支命名与提交习惯

每次做新功能、修问题、写文档或调工程脚本，都先开特性分支：

```text
feature/<short-name>   # 新功能（如 feature/anki-export）
fix/<short-name>       # 缺陷修复（如 fix/region-word-crop）
docs/<short-name>      # 文档与 ADR 更新（如 docs/update-api-spec）
chore/<short-name>     # 构建、依赖、CI 或脚本维护（如 chore/bump-katex）
```

常用命令：

```powershell
git checkout staging
git pull --ff-only
git checkout -b feature/my-idea

# 让 Agent 按 AGENTS.md 在本地开发、跑测试并提交
git status
git diff HEAD~1
```

提交前必查清单：

- 这次改动是不是只改了任务归属的模块？
- 有没有误提交 `node_modules/`、`dist/`、API Key 或个人路径？
- `npm run governance`、`npm run typecheck`、`npm run build`、`npm test` 是否全绿？
- Commit 信息是否说清了真实意图（禁止只写 `update` / `fix` / `misc`）？

---

## 5. 一个人如何完整模拟「团队 PR + Review + 发版」？

想练出真实研发团队的肌肉记忆，可以按下面 4 步扮演三个角色：

### 角色 1：开发者（本地分支）
1. 从 `staging`（或 `main`）拉一条 `feature/xxx` 或 `fix/xxx` 分支。
2. 明确告诉 Agent 这次只改哪个模块（见 `docs/DEVELOPMENT_PLAN.md`），让它在本地改代码、补测试、更新文档并做原子提交。
3. 本地执行 `npm run release:local`，在 Antigravity 面板里亲手点一遍真实课件验证体验。

### 角色 2：提单人 & Code Reviewer（GitHub PR）
1. 推送特性分支：`git push -u origin feature/xxx`。
2. 在 GitHub 打开 **New Pull Request**（目标分支选 `staging` 或 `main`），按 `.github/PULL_REQUEST_TEMPLATE.md` 逐项勾选自检。
3. 切换成「审查者视角」在 **Files Changed** 逐行读一遍 diff，等 GitHub Actions 的 `slide-tutor-ci` 全部变绿 ✅ 后再点 **Merge**。

### 角色 3：发布负责人（发版与回滚）
准备发新版（例如 `1.0.1`）时：
1. 更新 `VERSION`、`package.json`、`plugin/plugin.json` 三处版本号为 `1.0.1`，在 `CHANGELOG.md` 写清变更摘要。
2. 通过 PR 合入 `main` 并确认 CI 全绿。
3. 在本地拉取最新 `main` 后打标签并推送：
   ```powershell
   git checkout main
   git pull --ff-only
   git tag -a v1.0.1 -m "Release v1.0.1"
   git push origin v1.0.1
   ```
4. GitHub Actions 的 `slide-tutor-release` 会自动校验 `v1.0.1 == v$(cat VERSION)`、复跑完整 CI 门禁、打包 `slide-tutor-v1.0.1.zip` 与 `.sha256` 校验文件，并自动发布到 GitHub Releases！

进 `main` / 打 Tag 前，你必须能回答清这 4 个问题：
- 这次到底发了什么变化？
- 本地实机和 CI 是否都已通过？
- 会不会影响老用户现有的 `D:\SlideTutorData\热词库\`、荧光笔或 `fast-llm.json`？
- 如果线上发现回归，如何快速回退到上一个 `v*` Release？

---

## 6. `.gitignore` 防护提醒

`.gitignore` 是项目的“禁止提交清单”，已经屏蔽了：
- `node_modules/`（体积大，他人用 `npm ci` 还原）
- `dist/`（编译产物，由 CI 或本地 `npm run build` 生成）
- `.env`、`fast-llm.json`（含真实 API Key，**绝不能入库**）
- 各类编辑器缓存、日志与临时文件

> **注意**：如果某个敏感文件在加入 `.gitignore` 前已经被 Git 跟踪，仅仅改 `.gitignore` 不会自动移除它，需要用 `git rm --cached <file>` 停止跟踪；若不慎泄露过 API Key，必须立即去服务商后台吊销并重新生成 Key。

---

## 7. Agent 与 Human 的职责红线

- **Agent 必须做到**：开工先读文档、严守模块边界、本地跑通全部检查、同步更新文档、保持 `git status` 零未跟踪垃圾文件、在本地做清晰的原子 `commit`。
- **Agent 绝对不能擅自执行**：未经你显式授权的 `git push`（尤其是向 `main`/`staging` 推送）、`git push --force`、擅自合入主分支、擅自打正式发布标签。
- **Human 最终掌握**：远程推送、PR 审批与合并、版本标签与正式发布、敏感密钥管理。

---

## 8. 参考资料

- GitHub Flow: https://docs.github.com/en/get-started/using-github/github-flow
- GitLab Flow Best Practices: https://about.gitlab.com/topics/version-control/what-are-gitlab-flow-best-practices/
- Keep a Changelog: https://keepachangelog.com/en/1.1.0/
- Semantic Versioning: https://semver.org/spec/v2.0.0.html
