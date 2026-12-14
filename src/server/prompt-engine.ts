import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  GlossaryEntry,
  PromptTemplateInfo,
  PromptTemplateKey,
  SubjectPreset,
} from '../shared/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface PresetsFile {
  activePresetId: string;
  presets: SubjectPreset[];
}

export const PROMPT_META: Record<PromptTemplateKey, { label: string; description: string }> = {
  'fast-translate': {
    label: '⚡ 气泡秒译（热改）',
    description: '点击「⚡ 秒译」在阅读器内 1 秒气泡翻译时使用的提示词模板',
  },
  'fast-explain': {
    label: '⚡ 气泡快解（热改）',
    description: '点击「⚡ 快解」在阅读器内快速解读概念/公式时使用的模板',
  },
  'translate-selection': {
    label: '划词/划句翻译（Agent）',
    description: '未配置外部极速通道时，发给左侧智能体单回合直出的划词翻译模板',
  },
  'translate-region': {
    label: '框选图表/列表精译',
    description: '框选含图像、表格、复杂列表或公式区域后点击「视觉精译」使用',
  },
  'translate-page': {
    label: '整页结构化精译',
    description: '点击顶部「译本页」对整页课件做结构化中文翻译',
  },
  'explain-selection': {
    label: '划词概念深度讲解',
    description: '选中文字后点击「深度讲」进行通俗直觉与学科严谨讲解（单回合直出）',
  },
  'explain-region': {
    label: '框选公式/图表解读',
    description: '框选公式推导、电路图或架构图后点击「解公式/图」或「讲本页」使用',
  },
  'course-overview': {
    label: '全课通读、学科归类与术语建表',
    description: '点击「通读全课」让 Agent 自动识别学科预设并批量写入术语表',
  },
};

export const PROMPT_KEYS = Object.keys(PROMPT_META) as PromptTemplateKey[];

const FALLBACK_PRESETS: PresetsFile = {
  activePresetId: 'stem-general',
  presets: [
    {
      id: 'stem-general',
      name: '通用理工科',
      subject: '理工科专业课（通用）',
      instruction: '保持学术严谨与中文流畅，重要专业术语首次保留英文原文，数学公式规范使用 LaTeX。',
    },
  ],
};

function findDefaultsPromptsDir(): string | null {
  const candidates = [
    path.join(__dirname, '..', 'defaults', 'prompts'),
    path.join(__dirname, 'defaults', 'prompts'),
    path.join(process.cwd(), 'defaults', 'prompts'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

export class PromptEngine {
  readonly promptsDir: string;
  readonly defaultsDir: string | null;

  constructor(promptsDir: string) {
    this.promptsDir = path.resolve(promptsDir);
    this.defaultsDir = findDefaultsPromptsDir();
    fs.mkdirSync(this.promptsDir, { recursive: true });
    this.ensureInitialized();
  }

  private ensureInitialized(): void {
    if (!this.defaultsDir) return;

    const presetsDst = path.join(this.promptsDir, 'presets.json');
    const presetsSrc = path.join(this.defaultsDir, 'presets.json');
    if (!fs.existsSync(presetsDst) && fs.existsSync(presetsSrc)) {
      fs.copyFileSync(presetsSrc, presetsDst);
    }

    for (const key of PROMPT_KEYS) {
      const dst = path.join(this.promptsDir, `${key}.md`);
      const src = path.join(this.defaultsDir, `${key}.md`);
      if (!fs.existsSync(dst) && fs.existsSync(src)) {
        fs.copyFileSync(src, dst);
      } else if (fs.existsSync(dst) && fs.existsSync(src)) {
        // Auto-upgrade untouched earlier default templates to faster / smarter versions
        try {
          const existing = fs.readFileSync(dst, 'utf8');
          const isOldTranslate =
            key === 'translate-selection' &&
            ((existing.includes('请结合课程语境精译我选中的课件文字 [capture:{{capture_id}}]') &&
              existing.includes('请先调用 `get_capture_context("{{capture_id}}")`')) ||
              (existing.includes('请结合下方已提供的课件语境直接精译选中文字') &&
                !existing.includes('严格待翻译目标')));
          const isOldFastTranslate =
            key === 'fast-translate' &&
            existing.includes('【待翻译内容】') &&
            !existing.includes('严格待翻译目标');
          const isOldTranslateRegion =
            key === 'translate-region' &&
            existing.includes('请对我框选的课件视觉区域进行结构化精译 [capture:{{capture_id}}]') &&
            !existing.includes('严格作用域边界');
          const isOldExplain =
            key === 'explain-selection' &&
            existing.includes('请结合课程上下文，帮我深入讲解选中的课件内容 [capture:{{capture_id}}]') &&
            existing.includes('请先调用 `get_capture_context("{{capture_id}}")`');
          const isOldOverview =
            key === 'course-overview' &&
            existing.includes('请帮我先通读当前工作区里的所有英文课件，建立课程全局知识框架与学科术语表') &&
            !existing.includes('set_workspace_preset');

          if (
            isOldTranslate ||
            isOldFastTranslate ||
            isOldTranslateRegion ||
            isOldExplain ||
            isOldOverview
          ) {
            fs.copyFileSync(src, dst);
          }
        } catch {
          // ignore
        }
      }
    }
  }

  getPresetsFile(): PresetsFile {
    const p = path.join(this.promptsDir, 'presets.json');
    if (fs.existsSync(p)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf8')) as PresetsFile;
        if (Array.isArray(parsed.presets) && parsed.presets.length > 0) {
          return parsed;
        }
      } catch {
        // fallback below
      }
    }
    return FALLBACK_PRESETS;
  }

  savePresetsFile(data: PresetsFile): PresetsFile {
    const p = path.join(this.promptsDir, 'presets.json');
    fs.writeFileSync(p, JSON.stringify(data, null, 2), 'utf8');
    return data;
  }

  getActivePreset(presetIdOverride?: string): SubjectPreset {
    const pf = this.getPresetsFile();
    const targetId = presetIdOverride || pf.activePresetId;
    return pf.presets.find((x) => x.id === targetId) || pf.presets[0];
  }

  upsertPreset(preset: SubjectPreset): SubjectPreset {
    const pf = this.getPresetsFile();
    const idx = pf.presets.findIndex((p) => p.id === preset.id);
    if (idx >= 0) {
      pf.presets[idx] = preset;
    } else {
      pf.presets.push(preset);
    }
    this.savePresetsFile(pf);
    return preset;
  }

  getTemplatePath(key: PromptTemplateKey): string {
    return path.join(this.promptsDir, `${key}.md`);
  }

  readTemplate(key: PromptTemplateKey): string {
    const p = this.getTemplatePath(key);
    if (fs.existsSync(p)) {
      return fs.readFileSync(p, 'utf8');
    }
    if (this.defaultsDir) {
      const defPath = path.join(this.defaultsDir, `${key}.md`);
      if (fs.existsSync(defPath)) {
        const content = fs.readFileSync(defPath, 'utf8');
        fs.writeFileSync(p, content, 'utf8');
        return content;
      }
    }
    return `请处理课件内容 [capture:{{capture_id}}]。\n{{selected_text}}`;
  }

  saveTemplate(key: PromptTemplateKey, content: string): PromptTemplateInfo {
    const p = this.getTemplatePath(key);
    fs.writeFileSync(p, content, 'utf8');
    return {
      key,
      label: PROMPT_META[key].label,
      description: PROMPT_META[key].description,
      filePath: p,
      content,
    };
  }

  resetTemplate(key: PromptTemplateKey): PromptTemplateInfo {
    const p = this.getTemplatePath(key);
    if (this.defaultsDir) {
      const defPath = path.join(this.defaultsDir, `${key}.md`);
      if (fs.existsSync(defPath)) {
        const content = fs.readFileSync(defPath, 'utf8');
        fs.writeFileSync(p, content, 'utf8');
        return {
          key,
          label: PROMPT_META[key].label,
          description: PROMPT_META[key].description,
          filePath: p,
          content,
        };
      }
    }
    return {
      key,
      label: PROMPT_META[key].label,
      description: PROMPT_META[key].description,
      filePath: p,
      content: this.readTemplate(key),
    };
  }

  listTemplates(): PromptTemplateInfo[] {
    return PROMPT_KEYS.map((key) => ({
      key,
      label: PROMPT_META[key].label,
      description: PROMPT_META[key].description,
      filePath: this.getTemplatePath(key),
      content: this.readTemplate(key),
    }));
  }

  render(
    key: PromptTemplateKey,
    vars: {
      presetId?: string;
      captureId?: string;
      fileName?: string;
      page?: number;
      selectedText?: string;
      slideContext?: string;
      glossary?: GlossaryEntry[];
    }
  ): string {
    const template = this.readTemplate(key);
    const preset = this.getActivePreset(vars.presetId);
    const glossaryText =
      vars.glossary && vars.glossary.length > 0
        ? vars.glossary
            .slice(0, 80)
            .map((g) => `- ${g.term} => ${g.translation}${g.note ? `（${g.note}）` : ''}`)
            .join('\n')
        : '（当前工作区暂未建立术语表）';

    const replacements: Record<string, string> = {
      subject: preset.subject,
      preset_instruction: preset.instruction,
      glossary: glossaryText,
      capture_id: vars.captureId || '',
      file_name: vars.fileName || '',
      page: vars.page ? String(vars.page) : '',
      selected_text: vars.selectedText || '',
      slide_context: vars.slideContext || '',
    };

    return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, name: string) =>
      name in replacements ? replacements[name] : ''
    );
  }
}
