import type { FastLlmConfig, GlossaryEntry, SubjectPreset } from '../shared/types.js';

export interface FastTranslateRequest {
  config: FastLlmConfig;
  mode: 'translate' | 'explain';
  kind: 'selection' | 'region';
  selectedText?: string;
  renderedPrompt?: string;
  cropPngBase64?: string;
  slideContext: string;
  preset: SubjectPreset;
  glossary: GlossaryEntry[];
  fileName: string;
  page: number;
}

export interface FastTranslateResponse {
  ok: boolean;
  text: string;
  latencyMs: number;
  modelUsed: string;
  error?: string;
  errorCode?: 'vision_unsupported' | 'not_configured' | 'api_error';
}

/**
 * Determine whether the configured fast LLM natively supports image/vision input.
 * Text-only models (e.g. deepseek-chat, DeepSeek-V3/R1, qwen-turbo) must NEVER receive
 * raw image_url payloads or blank placeholder prompts that trigger surrounding-text hallucinations.
 */
export function supportsVisionModel(cfg: FastLlmConfig): boolean {
  if (!cfg || cfg.provider === 'disabled') return false;
  if (cfg.provider === 'gemini') return true;

  const model = (cfg.model || '').trim().toLowerCase();
  if (!model) return false;

  if (cfg.provider === 'ollama') {
    return (
      /qwen[0-9.]*-?vl/i.test(model) ||
      /(?:^|[-_/:])(vl|vision|llava|bakllava|minicpm-v|moondream|pixtral|internvl|gemma3|llama3\.2-vision)(?:$|[-_/:0-9.])/i.test(
        model
      )
    );
  }

  // OpenAI-compatible endpoints (OpenAI, SiliconFlow, OpenRouter, DeepSeek, etc.)
  const visionPatterns = [
    /\bgpt-4o\b/i,
    /\bgpt-4\.1\b/i,
    /\bgpt-4-vision\b/i,
    /\bgpt-5\b/i,
    /\bclaude-(?:3|4|sonnet|opus|haiku)/i,
    /\bgemini/i,
    /(?:^|[-_/])vl(?:$|[-_/0-9.])/i,
    /qwen[0-9.]*-?vl/i,
    /vision/i,
    /glm-4(?:\.\d)?v/i,
    /internvl/i,
    /pixtral/i,
    /step-1v/i,
    /llava/i,
    /minicpm-v/i,
  ];
  return visionPatterns.some((re) => re.test(model));
}

/**
 * Detect whether the selected text is a single word or short term/phrase (1-3 words)
 * so translation stays laser-focused and never leaks surrounding slide sentences.
 */
export function isShortTermSelection(text: string): boolean {
  const clean = text.trim();
  if (!clean || clean.includes('\n')) return false;
  if (clean.length > 48) return false;
  if (/[.!?。！？;；]/.test(clean)) return false;
  const words = clean.split(/\s+/).filter(Boolean);
  return words.length >= 1 && words.length <= 4;
}

/**
 * Build a current-page-first disambiguation context window centered around the selected term,
 * preventing previous-page text from pushing out the current page when sliced.
 */
export function buildFocusedSlideContext(
  currentText: string,
  currentNotes: string,
  prevText: string,
  selectedText: string,
  maxChars = 650
): string {
  const cleanCur = sanitizeSlideInputText(currentText || '');
  const cleanNotes = sanitizeSlideInputText(currentNotes || '');
  const cleanPrev = sanitizeSlideInputText(prevText || '');
  const needle = sanitizeSlideInputText(selectedText || '');

  const parts: string[] = [];
  let remaining = maxChars;

  if (cleanCur) {
    let excerpt = cleanCur;
    if (cleanCur.length > remaining - 30) {
      let hitIdx = -1;
      if (needle.length >= 2) {
        const lowerCur = cleanCur.toLowerCase();
        hitIdx = lowerCur.indexOf(needle.toLowerCase());
        if (hitIdx < 0) {
          const firstToken = needle.split(/\s+/).find((w) => w.length >= 3);
          if (firstToken) hitIdx = lowerCur.indexOf(firstToken.toLowerCase());
        }
      }
      if (hitIdx >= 0) {
        const half = Math.floor((remaining - 30) / 2);
        const start = Math.max(0, hitIdx - half);
        const end = Math.min(cleanCur.length, start + (remaining - 30));
        excerpt = (start > 0 ? '…' : '') + cleanCur.slice(start, end) + (end < cleanCur.length ? '…' : '');
      } else {
        excerpt = cleanCur.slice(0, remaining - 30) + '…';
      }
    }
    const block = `【当前页参考】\n${excerpt}`;
    parts.push(block);
    remaining -= block.length + 2;
  }

  if (cleanNotes && remaining > 90) {
    const notesSlice = cleanNotes.slice(0, Math.min(cleanNotes.length, remaining - 20));
    const block = `【本页备注】\n${notesSlice}`;
    parts.push(block);
    remaining -= block.length + 2;
  }

  // Only fall back to previous page if current page has very sparse text (e.g. pure diagram slide)
  if (cleanCur.length < 160 && cleanPrev && remaining > 90) {
    const prevSlice = cleanPrev.slice(0, Math.min(cleanPrev.length, remaining - 20));
    parts.push(`【上一页背景】\n${prevSlice}`);
  }

  return parts.join('\n\n');
}

function stripDataUrl(raw: string): string {
  const idx = raw.indexOf(',');
  return raw.startsWith('data:') && idx !== -1 ? raw.slice(idx + 1) : raw;
}

/**
 * Clean common PDF text-layer artifacts (ligatures, PUA glyph garbage, control chars)
 * before sending to fast LLM so dirty PDF extraction never leaks weird symbols into output.
 */
export function sanitizeSlideInputText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/\uFB00/g, 'ff')
    .replace(/\uFB01/g, 'fi')
    .replace(/\uFB02/g, 'fl')
    .replace(/\uFB03/g, 'ffi')
    .replace(/\uFB04/g, 'ffl')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\uE000-\uF8FF]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cleanFastResponseText(raw: string): string {
  let out = raw.replace(/\r\n?/g, '\n');
  out = out.replace(/<think>[\s\S]*?<\/think>/gi, '');
  out = out.replace(/<think>[\s\S]*$/gi, '');
  out = out.trim();
  const outerFence = out.match(/^```(?:markdown|md|text|txt)?\s*\n([\s\S]*?)\n```$/i);
  if (outerFence) {
    out = outerFence[1].trim();
  }
  return out;
}

function buildFastMessages(req: FastTranslateRequest): { system: string; userText: string } {
  const system = [
    `你是服务理工科学生的英文课件极速伴读助手。学科：${req.preset.subject}。`,
    req.preset.instruction,
    '核心铁律：严格只翻译或解读用户【待翻译/解读目标】里的内容本身；提供的语境片段仅用于术语消歧，绝禁止翻译或复述参考语境中的其他文字。',
  ].join('\n');

  if (req.renderedPrompt && req.renderedPrompt.trim()) {
    return { system, userText: req.renderedPrompt.trim() };
  }

  const glossaryLines =
    req.glossary.length > 0
      ? req.glossary
          .slice(0, 50)
          .map((g) => `${g.term} => ${g.translation}`)
          .join('；')
      : '暂无';

  const userParts = [
    `位置：${req.fileName} 第 ${req.page} 页`,
    `本课术语参考：${glossaryLines}`,
    req.slideContext ? `本页语境片段：\n${req.slideContext.slice(0, 1200)}` : '',
    req.kind === 'selection' && req.selectedText
      ? `请${req.mode === 'translate' ? '翻译' : '精简讲解'}以下选中内容：\n${req.selectedText}`
      : `请查看附图并${req.mode === 'translate' ? '按结构翻译图中内容（含表格/列表/标注）' : '精简解读图中公式或图表'}。`,
  ].filter(Boolean);

  return { system, userText: userParts.join('\n\n') };
}

async function callOpenAiCompatible(
  cfg: FastLlmConfig,
  system: string,
  userText: string,
  cropPngBase64?: string,
  maxTokens = 900,
  timeoutMs = 25_000
): Promise<string> {
  const base = (cfg.baseUrl || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
  const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;

  const userContent = cropPngBase64
    ? [
        { type: 'text', text: userText },
        {
          type: 'image_url',
          image_url: {
            url: cropPngBase64.startsWith('data:')
              ? cropPngBase64
              : `data:image/png;base64,${cropPngBase64}`,
          },
        },
      ]
    : userText;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const cleanKey = cfg.apiKey.trim().replace(/^['"]|['"]$/g, '').replace(/^Bearer\s+/i, '').trim();
  if (cleanKey) {
    headers.Authorization = `Bearer ${cleanKey}`;
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: cfg.model || 'deepseek-chat',
      temperature: 0.2,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: userContent },
      ],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}: ${errText.slice(0, 260)}`);
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const out = json.choices?.[0]?.message?.content?.trim();
  if (!out) throw new Error('模型返回内容为空');
  return out;
}

async function callGeminiApi(
  cfg: FastLlmConfig,
  system: string,
  userText: string,
  cropPngBase64?: string,
  maxTokens = 900,
  timeoutMs = 25_000
): Promise<string> {
  const apiKey = cfg.apiKey.trim();
  if (!apiKey) throw new Error('请先填写 Gemini API Key');

  const model = (cfg.model || 'gemini-2.5-flash').trim();
  const base = (cfg.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(
    /\/+$/,
    ''
  );
  const url = `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const parts: Array<Record<string, unknown>> = [{ text: userText }];
  if (cropPngBase64) {
    parts.push({
      inline_data: {
        mime_type: 'image/png',
        data: stripDataUrl(cropPngBase64),
      },
    });
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: maxTokens,
      },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 260)}`);
  }

  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const out = json.candidates?.[0]?.content?.parts
    ?.map((p) => p.text || '')
    .join('')
    .trim();
  if (!out) throw new Error('Gemini 返回内容为空');
  return out;
}

async function callOllamaApi(
  cfg: FastLlmConfig,
  system: string,
  userText: string,
  cropPngBase64?: string,
  timeoutMs = 30_000
): Promise<string> {
  const base = (cfg.baseUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const url = `${base}/api/chat`;

  const userMsg: Record<string, unknown> = {
    role: 'user',
    content: userText,
  };
  if (cropPngBase64) {
    userMsg.images = [stripDataUrl(cropPngBase64)];
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: cfg.model || 'qwen2.5:7b',
      stream: false,
      options: { temperature: 0.2 },
      messages: [{ role: 'system', content: system }, userMsg],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Ollama HTTP ${res.status}: ${errText.slice(0, 260)}`);
  }

  const json = (await res.json()) as { message?: { content?: string } };
  const out = json.message?.content?.trim();
  if (!out) throw new Error('Ollama 返回内容为空');
  return out;
}

export async function runFastTranslate(req: FastTranslateRequest): Promise<FastTranslateResponse> {
  const start = Date.now();
  const cfg = req.config;
  if (!cfg || cfg.provider === 'disabled') {
    return {
      ok: false,
      text: '',
      latencyMs: 0,
      modelUsed: '',
      error: '尚未配置极速翻译通道',
      errorCode: 'not_configured',
    };
  }

  // Vision capability guard: never send raw images to text-only models (e.g. deepseek-chat)
  const canSeeImage = supportsVisionModel(cfg);
  let effectiveCrop = req.cropPngBase64;
  if (req.kind === 'region' && !canSeeImage) {
    if (req.selectedText && req.selectedText.trim()) {
      // Fall back seamlessly to pure-text translation of the exact text extracted inside the snipped box
      effectiveCrop = undefined;
    } else {
      return {
        ok: false,
        text: '',
        latencyMs: 0,
        modelUsed: cfg.model || cfg.provider,
        errorCode: 'vision_unsupported',
        error: `当前极速模型（${cfg.model || cfg.provider}）为纯文本模型，无法直接识别无文字层的纯图/公式截图。请点击下方「转给智能体精译」，或在设置中切换到支持识图的模型（如 Gemini Flash / Qwen-VL）。`,
      };
    }
  }

  const { system, userText } = buildFastMessages(req);
  const maxTokens = req.mode === 'translate' ? 680 : 750;

  try {
    let text = '';
    if (cfg.provider === 'openai-compatible') {
      text = await callOpenAiCompatible(cfg, system, userText, effectiveCrop, maxTokens);
    } else if (cfg.provider === 'gemini') {
      text = await callGeminiApi(cfg, system, userText, effectiveCrop, maxTokens);
    } else if (cfg.provider === 'ollama') {
      text = await callOllamaApi(cfg, system, userText, effectiveCrop);
    }
    return {
      ok: true,
      text: cleanFastResponseText(text),
      latencyMs: Date.now() - start,
      modelUsed: cfg.model || cfg.provider,
    };
  } catch (err) {
    return {
      ok: false,
      text: '',
      latencyMs: Date.now() - start,
      modelUsed: cfg.model || cfg.provider,
      error: err instanceof Error ? err.message : String(err),
      errorCode: 'api_error',
    };
  }
}

export async function testFastLlmConnection(cfg: FastLlmConfig): Promise<FastTranslateResponse> {
  return runFastTranslate({
    config: cfg,
    mode: 'translate',
    kind: 'selection',
    selectedText: 'Gradient Descent',
    slideContext: 'Optimization in Machine Learning',
    preset: {
      id: 'test',
      name: '测试',
      subject: '机器学习',
      instruction: '简洁准确翻译',
    },
    glossary: [],
    fileName: 'test.pdf',
    page: 1,
  });
}

export interface FastGlossaryExtractionResult {
  ok: boolean;
  presetId?: string;
  terms: GlossaryEntry[];
  latencyMs: number;
  error?: string;
}

export async function runFastGlossaryExtraction(input: {
  config: FastLlmConfig;
  courseName: string;
  outlineText: string;
  existingTerms: GlossaryEntry[];
  presets: SubjectPreset[];
  incremental: boolean;
}): Promise<FastGlossaryExtractionResult> {
  const start = Date.now();
  const cfg = input.config;
  if (!cfg || cfg.provider === 'disabled') {
    return { ok: false, terms: [], latencyMs: 0, error: '尚未配置极速翻译通道' };
  }

  const presetList = input.presets
    .map((p) => `- "${p.id}": ${p.name}（${p.subject}）`)
    .join('\n');
  const existingList =
    input.existingTerms.length > 0
      ? input.existingTerms
          .slice(0, 60)
          .map((g) => g.term)
          .join(', ')
      : '无';

  const system =
    '你是理工科英文课件术语整理专家。请严格只输出一个合法 JSON 对象，不要包含任何解释性文字或 Markdown 说明。';
  const userText = [
    `课程名称：${input.courseName}`,
    `模式：${input.incremental ? '增量补充（仅针对新增/变更课件提炼尚未收录的核心专业术语）' : '全课建库（提炼 20~30 个最核心专业英文术语）'}`,
    `可选学科预设：\n${presetList}`,
    `当前已收录术语（避免重复）：${existingList}`,
    `课件大纲：\n${input.outlineText.slice(0, 14_000)}`,
    `请严格返回如下 JSON 格式：
{
  "presetId": "最匹配的预设ID",
  "terms": [
    {"term": "English Term", "translation": "规范中文译名", "note": "一句话精简释义", "firstSeenPage": "文件名 P.页码"}
  ]
}`,
  ].join('\n\n');

  try {
    let raw = '';
    if (cfg.provider === 'openai-compatible') {
      raw = await callOpenAiCompatible(cfg, system, userText, undefined, 2200, 45_000);
    } else if (cfg.provider === 'gemini') {
      raw = await callGeminiApi(cfg, system, userText, undefined, 2200, 45_000);
    } else if (cfg.provider === 'ollama') {
      raw = await callOllamaApi(cfg, system, userText, undefined, 60_000);
    }

    const cleaned = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    const jsonSlice =
      firstBrace !== -1 && lastBrace > firstBrace
        ? cleaned.slice(firstBrace, lastBrace + 1)
        : cleaned;

    const parsed = JSON.parse(jsonSlice) as {
      presetId?: string;
      terms?: Array<{
        term?: string;
        translation?: string;
        note?: string;
        firstSeenPage?: string;
      }>;
    };

    const terms: GlossaryEntry[] = (Array.isArray(parsed.terms) ? parsed.terms : [])
      .filter((t) => t && typeof t.term === 'string' && typeof t.translation === 'string')
      .map((t) => ({
        term: t.term!.trim(),
        translation: t.translation!.trim(),
        note: t.note?.trim() || undefined,
        firstSeenPage: t.firstSeenPage?.trim() || undefined,
      }))
      .filter((t) => t.term && t.translation);

    return {
      ok: true,
      presetId: typeof parsed.presetId === 'string' ? parsed.presetId.trim() : undefined,
      terms,
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    return {
      ok: false,
      terms: [],
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
