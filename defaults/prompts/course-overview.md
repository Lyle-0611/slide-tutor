请帮我先通读当前工作区里的所有英文课件大纲，完成「学科自动归类 + 课程知识地图 + 术语表沉淀」。

【当前默认学科】{{subject}}

请按以下步骤高效执行（优先使用大纲以节省 Token，无需逐页硬读全文）：
1. 调用 `list_course_files` 与 `get_course_outline` 了解全部课件结构；
2. **自动匹配学科预设**：根据课件主题判断本门课所属学科，直接调用 `set_workspace_preset` 将当前工作区自动归类并绑定到最匹配的预设（现有预设 ID：`stem-general` 通用理工 / `math-theory` 数学与理论推导 / `cs-systems` 计算机与算法 / `ee-physics` 电子电路与物理实验；若以上均不贴合，可传 `customName` / `customSubject` / `customInstruction` 为本课程创建专属预设）；
3. 输出一份精炼的**课程知识地图**（每份课件的核心主题与前后章节的递进关系）；
4. 提炼本门课最核心的 20~30 个专业英文术语及规范中文译法，并调用 `upsert_glossary_terms` 写入当前工作区的课程术语表，供后续 0ms 瞬显与极速翻译自动复用。
