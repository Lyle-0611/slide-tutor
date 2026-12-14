# ADR-0002：采用 D 盘人类可读 Markdown 作为热词库单一事实来源

- **状态**：已批准（Accepted）
- **决策日期**：2026-12-06
- **适用范围**：`src/server/storage.ts`、`src/ui/components/SettingsModal.tsx`、用户数据存储目录布局

## 背景

早期版本将热词库以 `glossary.json` 存放在 `courses/<课程名>_<12位哈希>/` 下，与 `pdf-cache`、`index`、`captures` 等机器缓存混杂在一起。用户打开磁盘目录时满屏缓存文件夹与乱码哈希，JSON 文件既不便直接复习编辑，也容易在误选数据盘目录时造成 `courses/courses/` 嵌套。

## 决策

1. **数据与缓存物理分离**：在存储根目录（默认 `D:\SlideTutorData`，无 D 盘时自动回退至 `${PLUGIN_DATA}`）下仅保留两个顶层目录：
   - `热词库/`：平铺存放每门课干净命名的 `<课程名>.md`（仅重名时追加 `_2`/`_3`）与自动维护的 `_总览索引.md`；
   - `.cache/`：收纳全部机器文件（`courses/*/course.json`、`pdf-cache`、`index`、`highlights`、`captures`）。
2. **Markdown 表格即单一事实来源（Single Source of Truth）**：程序直接读写 `<课程名>.md` 表格（支持转义竖线 `\|` 与 2~4 列解析），无陈旧内存缓存——用户用 Typora / VS Code / 记事本手动修改表格后插件即刻热生效。
3. **平滑无损迁移与防嵌套守卫**：启动时自动将旧版 `courses/*/glossary.json` 迁移至 `热词库/*.md` 并在 `.cache/` 保留 `.bak` 备份；`setStorageRoot()` 强制拦截选入 `.cache` / `courses` / `热词库` 子目录的误操作。
4. **4 状态词库状态机**：基于课程所有课件 `fileHash` 快照准确区分 `not_generated`、`stale (+N)`、`ready`、`generating`，以常驻工具栏按钮替代一次性消失的引导条。

## 风险与边界

- 原始课程文件夹保持 100% 只读无侵入；所有插件数据均独立存放，卸载或升级插件绝不删除 `热词库/`。
