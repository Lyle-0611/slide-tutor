import React, { useEffect, useState } from 'react';
import type {
  CourseLibrarySummary,
  FastLlmConfig,
  FastLlmProvider,
  GlossaryEntry,
  PromptTemplateKey,
  SlideTutorConfigPayload,
  SubjectPreset,
} from '../../shared/types';
import {
  IconBolt,
  IconBook,
  IconCheck,
  IconCheckCircle,
  IconClose,
  IconCopy,
  IconEdit,
  IconFileText,
  IconFolder,
  IconLayers,
  IconLink,
  IconMerge,
  IconMonitor,
  IconMoon,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconSparkles,
  IconSpinner,
  IconSun,
  IconTerminal,
  IconTrash,
} from './Icons';
import type { ThemeMode } from './Toolbar';

export type SettingsTab = 'prompts' | 'presets' | 'glossary' | 'fast-llm';

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  config: SlideTutorConfigPayload | null;
  canMessage: boolean;
  hasFastLlm: boolean;
  onClose: () => void;
  onSavePrompt: (key: PromptTemplateKey, content: string) => Promise<void>;
  onResetPrompt: (key: PromptTemplateKey) => Promise<void>;
  onSavePresets: (activePresetId: string, presets: SubjectPreset[]) => Promise<void>;
  onSaveGlossary: (entries: GlossaryEntry[]) => Promise<void>;
  onSetGlossarySource: (sourceLibId: string | null) => Promise<void>;
  onPickStorageRoot: () => Promise<void>;
  onRevealInExplorer: (targetPath: string) => Promise<void>;
  onLoadLibraryGlossary: (
    libId: string
  ) => Promise<{ entries: GlossaryEntry[]; filePath: string }>;
  onSaveLibraryGlossary: (libId: string, entries: GlossaryEntry[]) => Promise<void>;
  onMergeLibraryGlossary: (sourceLibId: string) => Promise<{ added: number; total: number }>;
  onDeleteLibraryGlossary: (libId: string) => Promise<void>;
  onSaveFastLlm: (cfg: FastLlmConfig) => Promise<void>;
  onTestFastLlm: (
    cfg: FastLlmConfig
  ) => Promise<{ ok: boolean; text: string; latencyMs: number; error?: string }>;
  onAutoGenerateGlossary: (incremental?: boolean) => void;
  onFastGenerateGlossary: (incremental?: boolean) => void;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
}

const LIB_DOT_COLORS = [
  '#3b82f6',
  '#10b981',
  '#8b5cf6',
  '#f59e0b',
  '#ec4899',
  '#06b6d4',
  '#f97316',
  '#6366f1',
];

function getLibAccentColor(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return LIB_DOT_COLORS[Math.abs(h) % LIB_DOT_COLORS.length];
}

function buildClipboardMarkdown(courseName: string, entries: GlossaryEntry[]): string {
  const lines = [
    `# ${courseName} · 课程热词库（共 ${entries.length} 词）`,
    '',
    '| 英文术语 | 中文译名 | 备注 / 语境 |',
    '| --- | --- | --- |',
  ];
  for (const e of entries) {
    const clean = (s: string) => s.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
    lines.push(`| ${clean(e.term)} | ${clean(e.translation)} | ${clean(e.note || '')} |`);
  }
  return lines.join('\n');
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

const VARS = [
  '{{subject}}',
  '{{preset_instruction}}',
  '{{glossary}}',
  '{{file_name}}',
  '{{page}}',
  '{{slide_context}}',
  '{{selected_text}}',
  '{{capture_id}}',
];

const FAST_PRESETS: Array<{
  id: string;
  title: string;
  sub: string;
  cfg: Partial<FastLlmConfig>;
}> = [
  {
    id: 'deepseek',
    title: 'DeepSeek 官方',
    sub: '快且便宜 · deepseek-chat',
    cfg: {
      provider: 'openai-compatible',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
    },
  },
  {
    id: 'siliconflow',
    title: '硅基流动',
    sub: '国内直连 · DeepSeek-V3',
    cfg: {
      provider: 'openai-compatible',
      baseUrl: 'https://api.siliconflow.cn/v1',
      model: 'deepseek-ai/DeepSeek-V3',
    },
  },
  {
    id: 'gemini',
    title: 'Gemini Flash',
    sub: '原生支持框图 · 2.5-flash',
    cfg: {
      provider: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'ollama',
    title: '本地 Ollama',
    sub: '零费用离线 · qwen2.5:7b',
    cfg: {
      provider: 'ollama',
      baseUrl: 'http://127.0.0.1:11434',
      model: 'qwen2.5:7b',
      apiKey: '',
    },
  },
  {
    id: 'disabled',
    title: '关闭极速气泡',
    sub: '仅用 Antigravity 智能体',
    cfg: {
      provider: 'disabled',
    },
  },
];

export function SettingsModal({
  open,
  initialTab = 'prompts',
  config,
  canMessage,
  hasFastLlm,
  onClose,
  onSavePrompt,
  onResetPrompt,
  onSavePresets,
  onSaveGlossary,
  onSetGlossarySource,
  onPickStorageRoot,
  onRevealInExplorer,
  onLoadLibraryGlossary,
  onSaveLibraryGlossary,
  onMergeLibraryGlossary,
  onDeleteLibraryGlossary,
  onSaveFastLlm,
  onTestFastLlm,
  onAutoGenerateGlossary,
  onFastGenerateGlossary,
  themeMode,
  onChangeThemeMode,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [selectedPromptKey, setSelectedPromptKey] =
    useState<PromptTemplateKey>('fast-translate');
  const [promptDraft, setPromptDraft] = useState('');
  const [presetDrafts, setPresetDrafts] = useState<SubjectPreset[]>([]);
  const [activePresetDraft, setActivePresetDraft] = useState('');
  const [glossaryDraft, setGlossaryDraft] = useState<GlossaryEntry[]>([]);
  const [selectedLibId, setSelectedLibId] = useState<string>('');
  const [loadingLibGlossary, setLoadingLibGlossary] = useState(false);
  const [glossarySearch, setGlossarySearch] = useState('');
  const [glossarySort, setGlossarySort] = useState<'asc' | 'desc'>('asc');
  const [newTerm, setNewTerm] = useState('');
  const [newTrans, setNewTrans] = useState('');
  const [newNote, setNewNote] = useState('');
  const [editingTermKey, setEditingTermKey] = useState<string | null>(null);
  const [editTerm, setEditTerm] = useState('');
  const [editTrans, setEditTrans] = useState('');
  const [editNote, setEditNote] = useState('');
  const [confirmClearLibId, setConfirmClearLibId] = useState<string | null>(null);

  const [fastDraft, setFastDraft] = useState<FastLlmConfig>({
    provider: 'disabled',
    baseUrl: '',
    apiKey: '',
    model: '',
  });
  const [testingFast, setTestingFast] = useState(false);
  const [fastTestResult, setFastTestResult] = useState<{
    kind: 'info' | 'ok' | 'err';
    text: string;
  } | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      if (config?.currentLibId) {
        setSelectedLibId(config.currentLibId);
      }
      setEditingTermKey(null);
      setConfirmClearLibId(null);
    }
  }, [open, initialTab, config?.currentLibId]);

  useEffect(() => {
    if (!config) return;
    setPresetDrafts(config.presets);
    setActivePresetDraft(config.activePresetId);
    if (!selectedLibId || selectedLibId === config.currentLibId) {
      setGlossaryDraft(config.glossary);
    }
    if (config.fastLlm) setFastDraft(config.fastLlm);
    const activeTpl =
      config.prompts.find((p) => p.key === selectedPromptKey) || config.prompts[0];
    if (activeTpl) {
      setPromptDraft(activeTpl.content);
    }
  }, [config, selectedPromptKey, open, selectedLibId]);

  if (!open || !config) return null;

  const activeTemplate = config.prompts.find((p) => p.key === selectedPromptKey);

  const flashStatus = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 2600);
  };

  const allLibraries: CourseLibrarySummary[] =
    config.allLibraries && config.allLibraries.length > 0
      ? config.allLibraries
      : [
          {
            libId: config.currentLibId || 'current',
            courseName: config.workspacePath.split(/[\\/]/).slice(-2).join(' / ') || '当前课程',
            workspacePath: config.workspacePath,
            presetId: config.activePresetId,
            glossaryCount: config.glossary.length,
            glossaryFileName: config.glossaryFilePath.split(/[\\/]/).pop() || 'glossary.md',
            glossaryFilePath: config.glossaryFilePath,
            glossaryFileExists: config.glossary.length > 0,
            glossarySourceLibId: config.glossarySourceLibId,
            sharedFromCourseName: null,
            updatedAt: Date.now(),
            isCurrent: true,
            isSiblingOrParent: false,
          },
        ];

  const activeLibId = selectedLibId || config.currentLibId || allLibraries[0]?.libId || '';
  const selectedLib =
    allLibraries.find((l) => l.libId === activeLibId) || allLibraries[0];
  const isViewingCurrentLib = Boolean(selectedLib?.isCurrent);

  const selectLibrary = async (lib: CourseLibrarySummary) => {
    setSelectedLibId(lib.libId);
    setEditingTermKey(null);
    setConfirmClearLibId(null);
    setGlossarySearch('');
    if (lib.isCurrent) {
      setGlossaryDraft(config.glossary);
      return;
    }
    setLoadingLibGlossary(true);
    try {
      const res = await onLoadLibraryGlossary(lib.libId);
      setGlossaryDraft(res.entries || []);
    } catch {
      setGlossaryDraft([]);
    } finally {
      setLoadingLibGlossary(false);
    }
  };

  const persistSelectedGlossary = async (next: GlossaryEntry[], toast: string) => {
    setGlossaryDraft(next);
    if (isViewingCurrentLib || !selectedLib) {
      await onSaveGlossary(next);
    } else {
      await onSaveLibraryGlossary(selectedLib.libId, next);
    }
    flashStatus(toast);
  };

  const filteredGlossary = (
    glossarySearch.trim()
      ? glossaryDraft.filter((g) => {
          const q = glossarySearch.toLowerCase();
          return (
            g.term.toLowerCase().includes(q) ||
            g.translation.toLowerCase().includes(q) ||
            (g.note || '').toLowerCase().includes(q)
          );
        })
      : glossaryDraft
  )
    .slice()
    .sort((a, b) =>
      glossarySort === 'asc'
        ? a.term.localeCompare(b.term, undefined, { sensitivity: 'base' })
        : b.term.localeCompare(a.term, undefined, { sensitivity: 'base' })
    );

  const presetNameMap = new Map(config.presets.map((p) => [p.id, p.name]));

  const isFastPresetSelected = (p: (typeof FAST_PRESETS)[number]) => {
    if (p.cfg.provider === 'disabled') return fastDraft.provider === 'disabled';
    return (
      fastDraft.provider === p.cfg.provider &&
      (p.cfg.baseUrl ? fastDraft.baseUrl.includes(new URL(p.cfg.baseUrl).host) : true)
    );
  };

  return (
    <div className="st-modal-backdrop" onMouseDown={onClose}>
      <div className="st-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="st-modal-header">
          <div className="st-modal-tabs" role="tablist">
            <button
              role="tab"
              aria-selected={tab === 'fast-llm'}
              className={`st-tab-btn ${tab === 'fast-llm' ? 'is-active' : ''}`}
              onClick={() => setTab('fast-llm')}
            >
              <IconBolt size={13.5} className="st-tab-icon" />
              <span>极速气泡翻译</span>
            </button>
            <button
              role="tab"
              aria-selected={tab === 'prompts'}
              className={`st-tab-btn ${tab === 'prompts' ? 'is-active' : ''}`}
              onClick={() => setTab('prompts')}
            >
              <IconTerminal size={13.5} className="st-tab-icon" />
              <span>提示词热编辑</span>
            </button>
            <button
              role="tab"
              aria-selected={tab === 'presets'}
              className={`st-tab-btn ${tab === 'presets' ? 'is-active' : ''}`}
              onClick={() => setTab('presets')}
            >
              <IconLayers size={13.5} className="st-tab-icon" />
              <span>学科预设</span>
            </button>
            <button
              role="tab"
              aria-selected={tab === 'glossary'}
              className={`st-tab-btn ${tab === 'glossary' ? 'is-active' : ''}`}
              onClick={() => setTab('glossary')}
            >
              <IconBook size={13.5} className="st-tab-icon" />
              <span>热词库总览</span>
              <span className="st-tab-count">{config.glossary.length}</span>
            </button>
          </div>
          <div className="st-modal-header-right">
            {statusMsg && (
              <span className="st-save-toast">
                <IconCheckCircle size={12.5} />
                <span>{statusMsg}</span>
              </span>
            )}
            <div className="st-theme-seg" role="group" aria-label="界面外观主题">
              <button
                className={`st-theme-seg-btn ${themeMode === 'system' ? 'is-active' : ''}`}
                onClick={() => onChangeThemeMode('system')}
                title="跟随系统主题"
                aria-label="跟随系统主题"
              >
                <IconMonitor size={13} />
              </button>
              <button
                className={`st-theme-seg-btn ${themeMode === 'light' ? 'is-active' : ''}`}
                onClick={() => onChangeThemeMode('light')}
                title="浅色模式"
                aria-label="浅色模式"
              >
                <IconSun size={13} />
              </button>
              <button
                className={`st-theme-seg-btn ${themeMode === 'dark' ? 'is-active' : ''}`}
                onClick={() => onChangeThemeMode('dark')}
                title="深色模式"
                aria-label="深色模式"
              >
                <IconMoon size={13} />
              </button>
            </div>
            <button className="st-icon-btn" onClick={onClose} title="关闭" aria-label="关闭设置">
              <IconClose size={15} />
            </button>
          </div>
        </div>

        <div className="st-modal-body">
          {tab === 'fast-llm' && (
            <div className="st-panel-shell">
              <div className="st-fast-panel">
                <p className="st-panel-tip">
                  配置轻量快速模型后，划词或框图点击 <strong>秒译</strong> 可在 0.5~1.5
                  秒内就地弹出 KaTeX 公式译文气泡（实时读取当前课程学科预设与术语表，全屏居中模式可用）。API
                  Key 仅存储于本地插件数据目录，绝不暴露给对话模型。
                </p>

                <div className="st-fast-section-title">快捷服务商预设</div>
                <div className="st-provider-cards">
                  {FAST_PRESETS.map((p) => {
                    const selected = isFastPresetSelected(p);
                    return (
                      <button
                        key={p.id}
                        className={`st-provider-card ${selected ? 'is-active' : ''}`}
                        onClick={() => {
                          setFastDraft((prev) => ({
                            ...prev,
                            ...p.cfg,
                            provider: (p.cfg.provider || prev.provider) as FastLlmProvider,
                          }));
                          setFastTestResult(null);
                        }}
                      >
                        {selected && (
                          <span className="st-provider-check" aria-hidden="true">
                            <IconCheck size={10} strokeWidth={2.6} />
                          </span>
                        )}
                        <span className="st-provider-title">{p.title}</span>
                        <span className="st-provider-sub">{p.sub}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="st-fast-section-title">接口参数配置</div>
                <div className="st-section-card">
                  <div className="st-fast-grid">
                    <label className="st-field">
                      <span>接口类型</span>
                      <select
                        className="st-input st-input-lg"
                        value={fastDraft.provider}
                        onChange={(e) =>
                          setFastDraft((prev) => ({
                            ...prev,
                            provider: e.target.value as FastLlmProvider,
                          }))
                        }
                      >
                        <option value="disabled">关闭（默认走 Antigravity 单回合极速直出）</option>
                        <option value="openai-compatible">
                          OpenAI 兼容接口（DeepSeek / 硅基流动 / OpenAI 等）
                        </option>
                        <option value="gemini">Google Gemini REST API（支持框选图片）</option>
                        <option value="ollama">本地 Ollama（离线免费）</option>
                      </select>
                    </label>

                    {fastDraft.provider !== 'disabled' && (
                      <>
                        <label className="st-field">
                          <span>模型名称（Model）</span>
                          <input
                            className="st-input st-input-lg st-mono"
                            value={fastDraft.model}
                            placeholder={
                              fastDraft.provider === 'gemini'
                                ? 'gemini-2.5-flash'
                                : fastDraft.provider === 'ollama'
                                  ? 'qwen2.5:7b'
                                  : 'deepseek-chat'
                            }
                            onChange={(e) =>
                              setFastDraft((prev) => ({ ...prev, model: e.target.value }))
                            }
                          />
                        </label>

                        <label className="st-field">
                          <span>接口地址（Base URL）</span>
                          <input
                            className="st-input st-input-lg st-mono"
                            value={fastDraft.baseUrl}
                            placeholder={
                              fastDraft.provider === 'gemini'
                                ? 'https://generativelanguage.googleapis.com/v1beta'
                                : fastDraft.provider === 'ollama'
                                  ? 'http://127.0.0.1:11434'
                                  : 'https://api.deepseek.com/v1'
                            }
                            onChange={(e) =>
                              setFastDraft((prev) => ({ ...prev, baseUrl: e.target.value }))
                            }
                          />
                        </label>

                        {fastDraft.provider !== 'ollama' && (
                          <label className="st-field">
                            <span>API Key（仅填纯 Key，无需 Bearer 前缀）</span>
                            <input
                              className="st-input st-input-lg st-mono"
                              type="password"
                              value={fastDraft.apiKey}
                              placeholder="sk-... / AIza..."
                              onChange={(e) =>
                                setFastDraft((prev) => ({ ...prev, apiKey: e.target.value }))
                              }
                            />
                          </label>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {fastTestResult && (
                  <div
                    className={`st-fast-test-box ${
                      fastTestResult.kind === 'ok'
                        ? 'is-ok'
                        : fastTestResult.kind === 'err'
                          ? 'is-err'
                          : ''
                    }`}
                  >
                    {fastTestResult.text}
                  </div>
                )}
              </div>

              <div className="st-sticky-footer">
                {fastDraft.provider !== 'disabled' && (
                  <button
                    className="st-btn st-btn-lg"
                    disabled={testingFast}
                    onClick={async () => {
                      setTestingFast(true);
                      setFastTestResult({ kind: 'info', text: '正在测试连接与响应速度…' });
                      try {
                        const r = await onTestFastLlm(fastDraft);
                        if (r.ok) {
                          setFastTestResult({
                            kind: 'ok',
                            text: `连通成功 (${(r.latencyMs / 1000).toFixed(2)}s)：${r.text.slice(0, 140)}`,
                          });
                        } else {
                          setFastTestResult({
                            kind: 'err',
                            text: `测试失败：${r.error || '未知错误'}`,
                          });
                        }
                      } catch (e) {
                        setFastTestResult({
                          kind: 'err',
                          text: `测试失败：${e instanceof Error ? e.message : String(e)}`,
                        });
                      } finally {
                        setTestingFast(false);
                      }
                    }}
                  >
                    {testingFast && <IconSpinner size={13} />}
                    <span>{testingFast ? '测试中…' : '测试连通性与速度'}</span>
                  </button>
                )}
                <button
                  className="st-btn st-btn-lg st-btn-primary"
                  onClick={async () => {
                    await onSaveFastLlm(fastDraft);
                    flashStatus('极速翻译通道配置已生效');
                  }}
                >
                  保存并立即生效
                </button>
              </div>
            </div>
          )}

          {tab === 'prompts' && (
            <div className="st-prompts-layout">
              <div className="st-prompts-sidebar">
                {config.prompts.map((p) => (
                  <button
                    key={p.key}
                    className={`st-prompt-nav ${p.key === selectedPromptKey ? 'is-active' : ''}`}
                    onClick={() => {
                      setSelectedPromptKey(p.key);
                      setPromptDraft(p.content);
                    }}
                  >
                    <div className="st-prompt-nav-title">{p.label}</div>
                    <div className="st-prompt-nav-desc">{p.description}</div>
                  </button>
                ))}
              </div>
              <div className="st-prompts-editor">
                {activeTemplate && (
                  <>
                    <div className="st-path-hint" title={activeTemplate.filePath}>
                      本地模板文件（支持外部编辑器热修改）：{activeTemplate.filePath}
                    </div>
                    <div className="st-var-pills">
                      <span className="st-var-label">可用变量：</span>
                      {VARS.map((v) => (
                        <button
                          key={v}
                          className="st-var-pill"
                          onClick={() => setPromptDraft((prev) => `${prev}${v}`)}
                          title="点击插入到末尾"
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                    <textarea
                      className="st-textarea"
                      value={promptDraft}
                      onChange={(e) => setPromptDraft(e.target.value)}
                      spellCheck={false}
                    />
                    <div className="st-editor-footer">
                      <button
                        className="st-btn st-btn-lg"
                        onClick={async () => {
                          await onResetPrompt(selectedPromptKey);
                          flashStatus('已恢复默认模板');
                        }}
                      >
                        恢复默认
                      </button>
                      <button
                        className="st-btn st-btn-lg st-btn-primary"
                        onClick={async () => {
                          await onSavePrompt(selectedPromptKey, promptDraft);
                          flashStatus('已保存并立即热生效');
                        }}
                      >
                        保存并立即生效
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {tab === 'presets' && (
            <div className="st-panel-shell">
              <div className="st-presets-panel">
                <p className="st-panel-tip">
                  学科预设按<strong>当前课程文件夹</strong>独立绑定（互不串味）。未指定的新文件夹默认使用「通用理工科」，也可以点击「生成热词库」自动识别归类。
                </p>
                <div className="st-preset-list">
                  {presetDrafts.map((preset, idx) => {
                    const isActive = preset.id === activePresetDraft;
                    return (
                      <div key={preset.id} className={`st-preset-card ${isActive ? 'is-active' : ''}`}>
                        <div className="st-preset-card-head">
                          <label className="st-radio-label">
                            <input
                              type="radio"
                              name="activePreset"
                              checked={isActive}
                              onChange={() => setActivePresetDraft(preset.id)}
                            />
                            <strong>{preset.name}</strong>
                          </label>
                          {isActive && <span className="st-active-pill">当前绑定</span>}
                        </div>
                        <input
                          className="st-input st-input-lg"
                          value={preset.subject}
                          placeholder="学科名称"
                          onChange={(e) => {
                            const next = [...presetDrafts];
                            next[idx] = { ...preset, subject: e.target.value };
                            setPresetDrafts(next);
                          }}
                        />
                        <textarea
                          className="st-textarea st-textarea-sm"
                          value={preset.instruction}
                          placeholder="学科专属翻译与讲解偏好..."
                          onChange={(e) => {
                            const next = [...presetDrafts];
                            next[idx] = { ...preset, instruction: e.target.value };
                            setPresetDrafts(next);
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="st-sticky-footer">
                <button
                  className="st-btn st-btn-lg"
                  onClick={() => {
                    const id = `custom-${Date.now().toString(36)}`;
                    setPresetDrafts((prev) => [
                      ...prev,
                      {
                        id,
                        name: '自定义学科',
                        subject: '请填写你的课程名称',
                        instruction: '请填写该课程的翻译与讲解要求。',
                      },
                    ]);
                    setActivePresetDraft(id);
                  }}
                >
                  <IconPlus size={13.5} />
                  <span>新增预设</span>
                </button>
                <button
                  className="st-btn st-btn-lg st-btn-primary"
                  onClick={async () => {
                    await onSavePresets(activePresetDraft, presetDrafts);
                    flashStatus('已绑定到当前课程文件夹');
                  }}
                >
                  保存并绑定当前课程
                </button>
              </div>
            </div>
          )}

          {tab === 'glossary' && (
            <div className="st-gl-shell">
              {/* Top storage strip: clean path + one-click Explorer open */}
              <div className="st-gl-topbar">
                <div className="st-gl-topbar-info">
                  <span className="st-gl-dir-badge" title={config.glossariesDir}>
                    <IconFolder size={14} />
                    <span>{config.glossariesDir || config.storageRoot}</span>
                  </span>
                  <span className="st-gl-dir-sub">
                    共 {allLibraries.length} 门课程 · 人类可读 Markdown 表格（外部编辑自动热生效）
                  </span>
                </div>
                <div className="st-gl-topbar-actions">
                  <button
                    className="st-btn st-btn-primary"
                    onClick={async () => {
                      await onRevealInExplorer(config.glossariesDir || config.storageRoot);
                      flashStatus('已在资源管理器中打开热词库文件夹');
                    }}
                  >
                    <IconFolder size={13.5} />
                    <span>打开热词库文件夹</span>
                  </button>
                  <button
                    className="st-btn"
                    onClick={async () => {
                      await onPickStorageRoot();
                      flashStatus('数据盘目录已更新');
                    }}
                  >
                    更改数据盘
                  </button>
                </div>
              </div>

              {/* Two-column body: All Course Libraries sidebar + Selected Library Term Table */}
              <div className="st-gl-layout">
                <aside className="st-gl-sidebar">
                  <div className="st-gl-sidebar-title">全部课程热词库</div>
                  <div className="st-gl-lib-list">
                    {allLibraries.map((lib) => {
                      const active = selectedLib?.libId === lib.libId;
                      const dotColor = getLibAccentColor(lib.workspacePath || lib.libId);
                      const presetLabel = lib.presetId
                        ? presetNameMap.get(lib.presetId) || lib.presetId
                        : '通用理工科';
                      return (
                        <button
                          key={lib.libId}
                          className={`st-gl-lib-card ${active ? 'is-active' : ''}`}
                          onClick={() => selectLibrary(lib)}
                          title={`${lib.courseName}\n${lib.glossaryFilePath}`}
                        >
                          <div className="st-gl-lib-head">
                            <span
                              className="st-gl-lib-dot"
                              style={{ background: dotColor }}
                            />
                            <span className="st-gl-lib-name">{lib.courseName}</span>
                            {lib.isCurrent && <span className="st-gl-tag-cur">当前</span>}
                          </div>
                          <div className="st-gl-lib-meta">
                            <span
                              className={`st-gl-count-pill ${lib.glossaryCount > 0 ? 'has-terms' : ''}`}
                            >
                              {lib.glossaryCount} 词
                            </span>
                            <span className="st-gl-preset-chip">· {presetLabel}</span>
                            {lib.glossarySourceLibId && (
                              <span
                                className="st-gl-shared-chip"
                                title={`与「${lib.sharedFromCourseName}」共用`}
                              >
                                <IconLink size={10} />
                                <span>共用</span>
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </aside>

                <section className="st-gl-main">
                  {selectedLib && (
                    <div className="st-gl-detail-head">
                      <div className="st-gl-detail-title-row">
                        <div className="st-gl-detail-title-wrap">
                          <span className="st-gl-detail-name">{selectedLib.courseName}</span>
                          <span className="st-gl-md-pill" title={selectedLib.glossaryFilePath}>
                            {selectedLib.glossaryFileName}
                          </span>
                        </div>
                        <div className="st-gl-detail-actions">
                          <button
                            className="st-btn"
                            title="在 Windows 资源管理器中定位此 .md 文件"
                            onClick={async () => {
                              await onRevealInExplorer(selectedLib.glossaryFilePath);
                              flashStatus(`已定位 ${selectedLib.glossaryFileName}`);
                            }}
                          >
                            <IconFileText size={13} />
                            <span>定位 .md</span>
                          </button>
                          <button
                            className="st-btn"
                            title="复制为 Markdown 表格"
                            disabled={glossaryDraft.length === 0}
                            onClick={async () => {
                              const md = buildClipboardMarkdown(
                                selectedLib.courseName,
                                glossaryDraft
                              );
                              const ok = await copyTextSafe(md);
                              flashStatus(ok ? '已复制 Markdown 表格到剪贴板' : '复制失败');
                            }}
                          >
                            <IconCopy size={13} />
                            <span>复制表格</span>
                          </button>
                          {isViewingCurrentLib && (hasFastLlm || canMessage) && (
                            <button
                              className="st-btn st-btn-accent"
                              onClick={() => {
                                const inc = config.glossaryStatus?.status === 'stale';
                                if (hasFastLlm) {
                                  onFastGenerateGlossary(inc);
                                } else {
                                  onAutoGenerateGlossary(inc);
                                }
                                onClose();
                              }}
                            >
                              {config.glossaryStatus?.status === 'stale' ? (
                                <>
                                  <IconRefresh size={13} />
                                  <span>增量更新 (+{config.glossaryStatus.changedFileCount})</span>
                                </>
                              ) : (
                                <>
                                  <IconSparkles size={13} />
                                  <span>生成/更新热词</span>
                                </>
                              )}
                            </button>
                          )}
                          {!isViewingCurrentLib && !selectedLib.glossarySourceLibId && (
                            <>
                              <button
                                className="st-btn st-btn-primary"
                                onClick={async () => {
                                  await onSetGlossarySource(selectedLib.libId);
                                  setSelectedLibId(config.currentLibId);
                                  flashStatus(`本课已共用「${selectedLib.courseName}」词库`);
                                }}
                              >
                                <IconLink size={13} />
                                <span>设为本课共用</span>
                              </button>
                              <button
                                className="st-btn"
                                disabled={glossaryDraft.length === 0}
                                onClick={async () => {
                                  const res = await onMergeLibraryGlossary(selectedLib.libId);
                                  flashStatus(
                                    `已合并入本课：新增 ${res.added} 词（共 ${res.total} 词）`
                                  );
                                }}
                              >
                                <IconMerge size={13} />
                                <span>合并到本课</span>
                              </button>
                            </>
                          )}
                          {!selectedLib.glossarySourceLibId && glossaryDraft.length > 0 && (
                            <button
                              className={`st-btn ${confirmClearLibId === selectedLib.libId ? 'st-btn-danger' : ''}`}
                              onClick={async () => {
                                if (confirmClearLibId !== selectedLib.libId) {
                                  setConfirmClearLibId(selectedLib.libId);
                                  return;
                                }
                                setConfirmClearLibId(null);
                                await onDeleteLibraryGlossary(selectedLib.libId);
                                setGlossaryDraft([]);
                                flashStatus('已清空该课程热词库文件');
                              }}
                            >
                              <IconTrash size={13} />
                              <span>
                                {confirmClearLibId === selectedLib.libId ? '确认清空?' : '清空'}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="st-gl-detail-path" title={selectedLib.workspacePath}>
                        课件目录：{selectedLib.workspacePath || '（未记录）'}
                      </div>

                      {selectedLib.glossarySourceLibId && (
                        <div className="st-gl-shared-banner">
                          <span className="st-gl-shared-banner-text">
                            <IconLink size={13} />
                            <span>
                              正与「<strong>{selectedLib.sharedFromCourseName}</strong>
                              」共用同一份词库（双向同步，增改自动生效）
                            </span>
                          </span>
                          {isViewingCurrentLib && (
                            <button
                              className="st-btn"
                              onClick={async () => {
                                await onSetGlossarySource(null);
                                flashStatus('已切回本目录独立词库');
                              }}
                            >
                              切回独立词库
                            </button>
                          )}
                        </div>
                      )}

                      {isViewingCurrentLib &&
                        !selectedLib.glossarySourceLibId &&
                        config.availableLibraries.length > 0 && (
                          <div className="st-glossary-source-row">
                            <span className="st-gs-label">共享词库绑定：</span>
                            <select
                              className="st-input"
                              value={config.glossarySourceLibId || ''}
                              onChange={async (e) => {
                                const val = e.target.value || null;
                                await onSetGlossarySource(val);
                                flashStatus(
                                  val ? '已切换为共享词库（双向同步生效）' : '已切回独立词库'
                                );
                              }}
                            >
                              <option value="">本目录独立词库（默认）</option>
                              {config.availableLibraries.map((lib) => (
                                <option key={lib.libId} value={lib.libId}>
                                  {lib.isSiblingOrParent ? '同目录系 · ' : ''}共用：
                                  {lib.courseName}（{lib.glossaryCount} 词）
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                    </div>
                  )}

                  {/* Search + Sort bar */}
                  <div className="st-glossary-bar">
                    <div className="st-search-wrap">
                      <IconSearch size={13.5} className="st-search-icon" />
                      <input
                        className="st-input st-input-lg"
                        placeholder="搜索英文术语、中文译名或备注..."
                        value={glossarySearch}
                        onChange={(e) => setGlossarySearch(e.target.value)}
                      />
                    </div>
                    <button
                      className="st-btn st-btn-lg st-sort-btn"
                      title="切换字母排序"
                      onClick={() => setGlossarySort((s) => (s === 'asc' ? 'desc' : 'asc'))}
                    >
                      {glossarySort === 'asc' ? 'A→Z' : 'Z→A'}
                    </button>
                  </div>

                  {/* Quick Add row */}
                  <form
                    className="st-glossary-add"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!newTerm.trim() || !newTrans.trim()) return;
                      const next = [
                        ...glossaryDraft,
                        {
                          term: newTerm.trim(),
                          translation: newTrans.trim(),
                          note: newNote.trim() || undefined,
                        },
                      ];
                      setNewTerm('');
                      setNewTrans('');
                      setNewNote('');
                      await persistSelectedGlossary(next, '术语已写入 .md 词库');
                    }}
                  >
                    <input
                      className="st-input"
                      placeholder="英文术语（如 Jacobian）"
                      value={newTerm}
                      onChange={(e) => setNewTerm(e.target.value)}
                    />
                    <input
                      className="st-input"
                      placeholder="规范中文译名（如 雅可比矩阵）"
                      value={newTrans}
                      onChange={(e) => setNewTrans(e.target.value)}
                    />
                    <input
                      className="st-input"
                      placeholder="备注 / 语境（可选）"
                      value={newNote}
                      onChange={(e) => setNewNote(e.target.value)}
                    />
                    <button className="st-btn st-btn-primary" type="submit">
                      <IconPlus size={13} />
                      <span>添加</span>
                    </button>
                  </form>

                  {/* Term table with hover-revealed actions & inline editing */}
                  <div className="st-gl-table-wrap">
                    <div className="st-gl-table-head">
                      <span>英文术语</span>
                      <span>规范中文译名</span>
                      <span>备注 / 语境</span>
                      <span className="st-gl-col-ops">操作</span>
                    </div>
                    <div className="st-glossary-list">
                      {loadingLibGlossary ? (
                        <div className="st-empty-hint">正在读取 Markdown 词库…</div>
                      ) : filteredGlossary.length === 0 ? (
                        <div className="st-empty-hint">
                          {glossarySearch.trim()
                            ? '没有匹配的术语条目。'
                            : '当前词库为空。可在上方手动添加、点击「生成/更新热词」，或直接用外部编辑器编辑对应的 .md 文件。'}
                        </div>
                      ) : (
                        filteredGlossary.map((item) => {
                          const key = item.term.toLowerCase();
                          const isEditing = editingTermKey === key;
                          if (isEditing) {
                            const saveInline = async () => {
                              if (!editTerm.trim() || !editTrans.trim()) return;
                              const next = glossaryDraft.map((g) =>
                                g.term.toLowerCase() === key
                                  ? {
                                      ...g,
                                      term: editTerm.trim(),
                                      translation: editTrans.trim(),
                                      note: editNote.trim() || undefined,
                                    }
                                  : g
                              );
                              setEditingTermKey(null);
                              await persistSelectedGlossary(next, '术语修改已同步到 .md');
                            };
                            return (
                              <div
                                key={item.term}
                                className="st-gl-row is-editing"
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    saveInline();
                                  } else if (e.key === 'Escape') {
                                    setEditingTermKey(null);
                                  }
                                }}
                              >
                                <input
                                  className="st-input st-gl-inline-input"
                                  value={editTerm}
                                  onChange={(e) => setEditTerm(e.target.value)}
                                  autoFocus
                                />
                                <input
                                  className="st-input st-gl-inline-input"
                                  value={editTrans}
                                  onChange={(e) => setEditTrans(e.target.value)}
                                />
                                <input
                                  className="st-input st-gl-inline-input"
                                  value={editNote}
                                  placeholder="备注"
                                  onChange={(e) => setEditNote(e.target.value)}
                                />
                                <div className="st-gl-row-ops">
                                  <button
                                    className="st-icon-btn st-gl-save-btn"
                                    title="保存 (Enter)"
                                    onClick={saveInline}
                                    aria-label="保存修改"
                                  >
                                    <IconCheck size={14} />
                                  </button>
                                  <button
                                    className="st-icon-btn"
                                    title="取消 (Esc)"
                                    onClick={() => setEditingTermKey(null)}
                                    aria-label="取消编辑"
                                  >
                                    <IconClose size={13} />
                                  </button>
                                </div>
                              </div>
                            );
                          }

                          return (
                            <div
                              key={item.term}
                              className="st-gl-row"
                              onDoubleClick={() => {
                                setEditingTermKey(key);
                                setEditTerm(item.term);
                                setEditTrans(item.translation);
                                setEditNote(item.note || '');
                              }}
                              title="双击可直接行内编辑"
                            >
                              <span className="st-g-term">{item.term}</span>
                              <span className="st-g-trans">{item.translation}</span>
                              <span className="st-g-note">{item.note || '—'}</span>
                              <div className="st-gl-row-ops">
                                <button
                                  className="st-icon-btn"
                                  title="行内编辑"
                                  onClick={() => {
                                    setEditingTermKey(key);
                                    setEditTerm(item.term);
                                    setEditTrans(item.translation);
                                    setEditNote(item.note || '');
                                  }}
                                  aria-label="编辑术语"
                                >
                                  <IconEdit size={13} />
                                </button>
                                <button
                                  className="st-icon-btn st-gl-del-btn"
                                  title="删除"
                                  onClick={async () => {
                                    const next = glossaryDraft.filter(
                                      (g) => g.term.toLowerCase() !== key
                                    );
                                    await persistSelectedGlossary(next, '术语已删除');
                                  }}
                                  aria-label="删除术语"
                                >
                                  <IconClose size={13} />
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </section>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
