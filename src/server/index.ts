import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// CRITICAL for MCP stdio transport: redirect all console output away from stdout
// so third-party libraries (e.g. pdfjs-dist "Warning: ...") can NEVER corrupt JSON-RPC.
const stderrLog = (...args: unknown[]) => {
  console.error(...args);
};
console.log = stderrLog;
console.info = stderrLog;
console.warn = stderrLog;
console.debug = stderrLog;
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import type {
  FastLlmConfig,
  GlossaryEntry,
  HighlightColor,
  OpenSlideReaderPayload,
  PingResult,
  PromptTemplateKey,
  SlideFileEntry,
  SlideTutorConfigPayload,
  SubjectPreset,
} from '../shared/types.js';
import {
  DEFAULT_PDF_CHUNK_SIZE,
  prepareDocument,
  readPdfChunkBase64,
} from './converter.js';
import {
  buildFocusedSlideContext,
  isShortTermSelection,
  runFastGlossaryExtraction,
  runFastTranslate,
  sanitizeSlideInputText,
  supportsVisionModel,
  testFastLlmConnection,
} from './fast-translate.js';
import { getOrBuildFileIndex, searchCourseSlides } from './indexer.js';
import { PROMPT_KEYS, PromptEngine } from './prompt-engine.js';
import {
  computeWorkspaceHash,
  resolveSlidePath,
  scanWorkspaceSlides,
} from './scanner.js';
import { PluginStorage } from './storage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

declare const __APP_VERSION__: string | undefined;

const APP_URI = 'ui://slide-tutor/app.html';
const SERVER_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '1.0.0';

function parseArgValue(prefix: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

const DATA_DIR =
  parseArgValue('--data_dir=') ||
  process.env.SLIDE_TUTOR_DATA_DIR ||
  path.join(process.env.USERPROFILE || process.cwd(), '.gemini', 'config', 'plugin-data', 'slide-tutor');

const storage = new PluginStorage(DATA_DIR);
const promptEngine = new PromptEngine(storage.promptsDir);

type AgentTaskMode = 'multimodal' | 'overview';
type AgentTaskPhase = 'waiting_context' | 'context_loaded' | 'overview_running' | 'done';

interface CaptureProgressState {
  captureId: string;
  mode: AgentTaskMode;
  workspacePath: string;
  phase: AgentTaskPhase;
  startedAt: number;
  updatedAt: number;
  label: string;
  detail?: string;
}

const captureProgressMap = new Map<string, CaptureProgressState>();

function pruneProgressMap(): void {
  while (captureProgressMap.size > 40) {
    const oldest = captureProgressMap.keys().next().value;
    if (!oldest) break;
    captureProgressMap.delete(oldest);
  }
}

function updateActiveOverviewTask(
  workspacePath: string,
  patch: Partial<Pick<CaptureProgressState, 'phase' | 'detail'>>
): void {
  const norm = path.resolve(workspacePath).toLowerCase();
  const now = Date.now();
  let target: CaptureProgressState | null = null;
  for (const state of captureProgressMap.values()) {
    if (
      state.mode === 'overview' &&
      state.phase !== 'done' &&
      path.resolve(state.workspacePath).toLowerCase() === norm &&
      now - state.startedAt < 10 * 60 * 1000
    ) {
      target = state;
    }
  }
  if (!target) return;
  if (patch.phase) target.phase = patch.phase;
  if (patch.detail) target.detail = patch.detail;
  target.updatedAt = now;
}

let lastActiveWorkspace: string | undefined;

function isInternalPluginDir(dirPath: string): boolean {
  const norm = path.resolve(dirPath).toLowerCase();
  return norm.includes(path.join('.gemini', 'config', 'plugins').toLowerCase());
}

function getEffectivePresetId(workspacePath: string): string {
  const pref = storage.getWorkspacePref(workspacePath);
  return pref.presetId || 'stem-general';
}

function resolveWorkspacePath(explicit?: string): string {
  if (explicit && fs.existsSync(explicit)) {
    lastActiveWorkspace = path.resolve(explicit);
    if (!isInternalPluginDir(lastActiveWorkspace)) {
      storage.rememberWorkspace(lastActiveWorkspace);
    }
    return lastActiveWorkspace;
  }
  if (lastActiveWorkspace && fs.existsSync(lastActiveWorkspace)) {
    return lastActiveWorkspace;
  }
  const savedLast = storage.getLastWorkspace();
  if (savedLast && fs.existsSync(savedLast)) {
    lastActiveWorkspace = savedLast;
    return savedLast;
  }
  const envWorkspace =
    process.env.SLIDE_TUTOR_WORKSPACE ||
    process.env.ANTIGRAVITY_WORKSPACE ||
    process.env.WORKSPACE_FOLDER;
  if (envWorkspace && fs.existsSync(envWorkspace)) {
    return path.resolve(envWorkspace);
  }
  return process.cwd();
}

function findPickFolderScriptPath(): string {
  const candidates = [
    path.join(__dirname, '..', 'scripts', 'pick-folder.ps1'),
    path.join(__dirname, 'scripts', 'pick-folder.ps1'),
    path.join(process.cwd(), 'scripts', 'pick-folder.ps1'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error(`pick-folder.ps1 not found. Searched: ${candidates.join(', ')}`);
}

function openNativeFolderPicker(
  initialDir?: string
): Promise<{ cancelled: boolean; folderPath?: string }> {
  return new Promise((resolve, reject) => {
    const scriptPath = findPickFolderScriptPath();
    const args = [
      '-STA',
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      scriptPath,
    ];
    if (initialDir && fs.existsSync(initialDir) && !isInternalPluginDir(initialDir)) {
      args.push('-InitialDirectory', initialDir);
    }

    const child = spawn('powershell.exe', args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    const timeout = setTimeout(() => {
      child.kill();
      resolve({ cancelled: true });
    }, 180_000);

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d: string) => {
      stdout += d;
    });
    child.stderr.on('data', (d: string) => {
      stderr += d;
    });

    child.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });

    child.on('close', () => {
      clearTimeout(timeout);
      const lines = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const lastLine = lines[lines.length - 1] || '';
      try {
        const parsed = JSON.parse(lastLine) as {
          ok?: boolean;
          cancelled?: boolean;
          folderPath?: string;
        };
        if (parsed.cancelled || !parsed.folderPath) {
          resolve({ cancelled: true });
        } else {
          resolve({ cancelled: false, folderPath: parsed.folderPath });
        }
      } catch {
        reject(new Error(stderr || stdout || '文件夹选择器未能正常返回结果'));
      }
    });
  });
}

interface CachedScanEntry {
  ts: number;
  files: SlideFileEntry[];
}
const workspaceScanCache = new Map<string, CachedScanEntry>();
const preparedPdfPathCache = new Map<string, string>();
const inFlightBgIndex = new Set<string>();
let cachedAppHtml: { path: string; mtimeMs: number; html: string } | null = null;

function scanWorkspaceSlidesCached(workspacePath: string, forceRefresh = false): SlideFileEntry[] {
  const key = path.resolve(workspacePath).toLowerCase();
  const now = Date.now();
  if (!forceRefresh) {
    const hit = workspaceScanCache.get(key);
    if (hit && now - hit.ts < 2500) {
      return hit.files;
    }
  }
  const files = scanWorkspaceSlides(workspacePath);
  workspaceScanCache.set(key, { ts: now, files });
  if (workspaceScanCache.size > 24) {
    const oldest = workspaceScanCache.keys().next().value;
    if (oldest) workspaceScanCache.delete(oldest);
  }
  return files;
}

function scheduleBackgroundIndex(file: SlideFileEntry, workspacePath: string): void {
  if (inFlightBgIndex.has(file.fileHash)) return;
  if (storage.readCachedPageCount(file.fileHash, workspacePath) !== undefined) return;
  inFlightBgIndex.add(file.fileHash);
  setImmediate(() => {
    getOrBuildFileIndex(file, storage, false, workspacePath)
      .catch(() => {
        // Non-fatal; will retry on demand if search/context needs it
      })
      .finally(() => {
        inFlightBgIndex.delete(file.fileHash);
      });
  });
}

function findSlideEntry(workspacePath: string, filePathOrHash: string): SlideFileEntry | null {
  const matchFrom = (files: SlideFileEntry[]): SlideFileEntry | null => {
    const byHash = files.find((f) => f.fileHash === filePathOrHash);
    if (byHash) return byHash;

    const resolved = resolveSlidePath(workspacePath, filePathOrHash);
    if (!resolved) return null;
    const norm = path.resolve(resolved).toLowerCase();
    return files.find((f) => path.resolve(f.absolutePath).toLowerCase() === norm) || null;
  };

  const cached = matchFrom(scanWorkspaceSlidesCached(workspacePath, false));
  if (cached) return cached;
  return matchFrom(scanWorkspaceSlidesCached(workspacePath, true));
}

function loadAppHtml(): string {
  const overridePath = process.env.SLIDE_TUTOR_APP_HTML;
  const candidates = [
    overridePath,
    path.join(__dirname, 'app.html'),
    path.join(__dirname, '..', 'dist', 'app.html'),
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      try {
        const mtimeMs = fs.statSync(candidate).mtimeMs;
        if (cachedAppHtml && cachedAppHtml.path === candidate && cachedAppHtml.mtimeMs === mtimeMs) {
          return cachedAppHtml.html;
        }
        const html = fs.readFileSync(candidate, 'utf8');
        cachedAppHtml = { path: candidate, mtimeMs, html };
        return html;
      } catch {
        return fs.readFileSync(candidate, 'utf8');
      }
    }
  }
  return `<!doctype html><html><body><h3>Slide Tutor UI bundle not found</h3></body></html>`;
}

async function buildSlideNeighborContext(
  file: SlideFileEntry,
  page: number,
  workspacePath?: string
): Promise<{
  prevText: string;
  currentText: string;
  currentNotes: string;
  nextText: string;
  formatted: string;
}> {
  try {
    const idx = await getOrBuildFileIndex(file, storage, false, workspacePath);
    const prev = idx.pages.find((p) => p.page === page - 1);
    const cur = idx.pages.find((p) => p.page === page);
    const next = idx.pages.find((p) => p.page === page + 1);

    const prevText = prev ? `[第 ${prev.page} 页] ${prev.text.slice(0, 600)}` : '';
    const currentText = cur ? cur.text : '';
    const currentNotes = cur ? cur.notes : '';
    const nextText = next ? `[第 ${next.page} 页] ${next.text.slice(0, 600)}` : '';

    const parts: string[] = [];
    if (prevText) parts.push(`【上一页摘要】\n${prevText}`);
    if (currentText) parts.push(`【当前第 ${page} 页正文】\n${currentText}`);
    if (currentNotes) parts.push(`【当前页演讲者备注】\n${currentNotes}`);
    if (nextText) parts.push(`【下一页摘要】\n${nextText}`);

    return {
      prevText,
      currentText,
      currentNotes,
      nextText,
      formatted: parts.join('\n\n') || `（第 ${page} 页暂无可提取文本，请优先查看页面视觉截图）`,
    };
  } catch {
    return {
      prevText: '',
      currentText: '',
      currentNotes: '',
      nextText: '',
      formatted: `（第 ${page} 页文本索引暂不可用，请优先查看视觉截图）`,
    };
  }
}

const server = new McpServer(
  {
    name: 'slide-tutor',
    version: SERVER_VERSION,
  },
  {
    capabilities: {
      resources: {},
      tools: {},
    },
  }
);

// --- Resources ---

server.registerResource(
  'slide-tutor-app',
  APP_URI,
  {
    title: '课件学习助手 UI',
    description: 'Interactive STEM lecture slide reader (PPTX/PPT/PDF) for Antigravity',
    mimeType: 'text/html;profile=mcp-app',
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => ({
    contents: [
      {
        uri: APP_URI,
        mimeType: 'text/html;profile=mcp-app',
        text: loadAppHtml(),
      },
    ],
  })
);

server.registerResource(
  'slide-tutor-capture',
  new ResourceTemplate('slide-tutor://capture/{captureId}', { list: undefined }),
  {
    title: 'Slide Tutor Selection Capture',
    description: 'Contextual text and slide metadata for a captured slide selection or region.',
    mimeType: 'text/plain',
  },
  async (uri, variables) => {
    const captureId = String(variables.captureId || '');
    const record = storage.getCapture(captureId);
    if (!record) {
      return {
        contents: [{ uri: uri.href, mimeType: 'text/plain', text: `Capture ${captureId} not found.` }],
      };
    }

    const file = findSlideEntry(record.workspacePath, record.fileHash);
    const neighbor = file
      ? await buildSlideNeighborContext(file, record.page, record.workspacePath)
      : { formatted: '' };
    const glossary = storage.getGlossary(record.workspacePath);
    const preset = promptEngine.getActivePreset(getEffectivePresetId(record.workspacePath));

    const text = [
      `Slide Tutor Capture: ${record.captureId}`,
      `Course Subject: ${preset.subject}`,
      `File: ${record.relativePath} (Page ${record.page})`,
      `Kind: ${record.kind}`,
      record.selectedText ? `Selected Text:\n${record.selectedText}` : '',
      `Tip: Call get_capture_context("${record.captureId}") to inspect high-res cropped & full-page images.`,
      neighbor.formatted,
      glossary.length > 0
        ? `【本课术语表】\n${glossary
            .slice(0, 60)
            .map((g) => `- ${g.term} => ${g.translation}`)
            .join('\n')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    return {
      contents: [{ uri: uri.href, mimeType: 'text/plain', text }],
    };
  }
);

// --- Model + App Tools ---

server.registerTool(
  'open_slide_reader',
  {
    title: '课件学习助手',
    description:
      'Open or navigate the 课件学习助手 (Slide Tutor) interactive STEM lecture slide reader. Can open a course workspace or jump the user directly to a specific slide file and page.',
    inputSchema: {
      workspacePath: z.string().optional().describe('Course workspace directory containing slides'),
      filePath: z.string().optional().describe('Relative or absolute path to a PPTX/PPT/PDF slide file'),
      page: z.number().int().min(1).optional().describe('1-based page number to navigate to'),
      highlightText: z.string().optional().describe('Optional text snippet to emphasize on target page'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: '课件学习助手', hideFloatingComposer: true },
          { type: 'global', title: '课件学习助手' },
        ],
      },
    },
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    let resolvedRelPath = args.filePath;
    if (args.filePath) {
      const entry = findSlideEntry(workspacePath, args.filePath);
      if (entry) resolvedRelPath = entry.relativePath;
    }

    const payload: OpenSlideReaderPayload = {
      workspacePath,
      filePath: resolvedRelPath,
      page: args.page,
      highlightText: args.highlightText,
    };

    const summary = resolvedRelPath
      ? `Slide Tutor navigated to ${resolvedRelPath}${args.page ? ` (page ${args.page})` : ''}.`
      : `Opened Slide Tutor for workspace: ${workspacePath}`;

    return {
      content: [{ type: 'text', text: summary }],
      structuredContent: payload as unknown as Record<string, unknown>,
    };
  }
);

server.registerTool(
  'list_course_files',
  {
    title: 'List Course Slides',
    description:
      'List all PPTX, PPT, and PDF lecture slide files in the current course workspace with page counts.',
    inputSchema: {
      workspacePath: z.string().optional().describe('Optional workspace directory path'),
    },
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const files = scanWorkspaceSlides(workspacePath);
    const enriched = await Promise.all(
      files.map(async (f) => {
        try {
          const idx = await getOrBuildFileIndex(f, storage, false, workspacePath);
          return { ...f, pageCount: idx.pageCount };
        } catch {
          return f;
        }
      })
    );

    const lines =
      enriched.length === 0
        ? [`No .pptx / .ppt / .pdf slide files found under: ${workspacePath}`]
        : [
            `Workspace: ${workspacePath} (${enriched.length} slide decks)`,
            ...enriched.map(
              (f, i) =>
                `${i + 1}. ${f.relativePath} [${f.kind.toUpperCase()}, ${f.pageCount ?? '?'} pages]`
            ),
          ];

    return {
      content: [{ type: 'text', text: lines.join('\n') }],
      structuredContent: { workspacePath, files: enriched },
    };
  }
);

server.registerTool(
  'get_course_outline',
  {
    title: 'Get Course Outline',
    description:
      'Get the structured slide-by-slide title outline across all lecture decks in the course workspace so the agent can understand the whole course rapidly.',
    inputSchema: {
      workspacePath: z.string().optional(),
      filePath: z.string().optional().describe('Optional single file relative/absolute path to inspect'),
    },
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    updateActiveOverviewTask(workspacePath, {
      detail: '智能体正在通读课件大纲与核心主题…',
    });
    const allFiles = scanWorkspaceSlides(workspacePath);
    const targetFiles = args.filePath
      ? allFiles.filter((f) => {
          const entry = findSlideEntry(workspacePath, args.filePath!);
          return entry && f.fileHash === entry.fileHash;
        })
      : allFiles;

    if (targetFiles.length === 0) {
      return {
        content: [{ type: 'text', text: `No matching slide files found in ${workspacePath}.` }],
      };
    }

    const sections: string[] = [];
    for (const file of targetFiles) {
      try {
        const idx = await getOrBuildFileIndex(file, storage, false, workspacePath);
        const pageLines = idx.pages.map(
          (p) => `  - P.${p.page}: ${p.title}${p.notes ? ' [含备注]' : ''}`
        );
        sections.push(`### ${file.relativePath} (${idx.pageCount} pages)\n${pageLines.join('\n')}`);
      } catch (e) {
        sections.push(`### ${file.relativePath}\n  (Failed to index: ${e instanceof Error ? e.message : String(e)})`);
      }
    }

    return {
      content: [{ type: 'text', text: sections.join('\n\n') }],
    };
  }
);

server.registerTool(
  'read_slides',
  {
    title: 'Read Slide Pages Text',
    description:
      'Read extracted slide text and speaker notes for a range of pages in a specific slide file.',
    inputSchema: {
      filePath: z.string().describe('Relative or absolute path of the slide file'),
      startPage: z.number().int().min(1).default(1),
      endPage: z.number().int().min(1).optional(),
      workspacePath: z.string().optional(),
    },
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const file = findSlideEntry(workspacePath, args.filePath);
    if (!file) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Slide file not found: ${args.filePath}` }],
      };
    }

    const idx = await getOrBuildFileIndex(file, storage, true, workspacePath);
    const start = Math.max(1, args.startPage);
    const end = Math.min(idx.pageCount || start, args.endPage ?? start + 9);
    const selected = idx.pages.filter((p) => p.page >= start && p.page <= end);

    const blocks = selected.map((p) => {
      const notesBlock = p.notes ? `\n[Speaker Notes]\n${p.notes}` : '';
      return `=== ${file.relativePath} | Page ${p.page}/${idx.pageCount} ===\n${p.text}${notesBlock}`;
    });

    const output = blocks.join('\n\n').slice(0, 32_000);
    return {
      content: [{ type: 'text', text: output || 'No text extracted for the requested page range.' }],
    };
  }
);

server.registerTool(
  'search_course',
  {
    title: 'Search Across All Course Slides',
    description:
      'Search keywords, symbols, theorems, or concepts across all slide files and speaker notes in the course workspace.',
    inputSchema: {
      query: z.string().min(1).describe('Search query (terms, symbol name, theorem name)'),
      workspacePath: z.string().optional(),
      maxHits: z.number().int().min(1).max(40).default(15),
    },
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const files = scanWorkspaceSlides(workspacePath);
    const hits = await searchCourseSlides(files, storage, args.query, args.maxHits, workspacePath);

    if (hits.length === 0) {
      return {
        content: [{ type: 'text', text: `No matches for "${args.query}" in ${workspacePath}.` }],
      };
    }

    const lines = hits.map(
      (h, i) => `${i + 1}. [${h.relativePath} P.${h.page}] ${h.title}\n   ${h.snippet}`
    );
    return {
      content: [{ type: 'text', text: lines.join('\n\n') }],
      structuredContent: { query: args.query, hits },
    };
  }
);

server.registerTool(
  'get_capture_context',
  {
    title: 'Get Captured Slide Region & Context',
    description:
      'Retrieve the multimodal visual captures (high-res cropped region image + full slide preview image), surrounding slide text, speaker notes, and course glossary for a Slide Tutor captureId.',
    inputSchema: {
      captureId: z.string().describe('Capture ID from [capture:<id>]'),
    },
  },
  async (args) => {
    const record = storage.getCapture(args.captureId);
    if (!record) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Capture not found: ${args.captureId}` }],
      };
    }

    // Real tool callback: Agent has fetched the multimodal capture & context!
    const existingProg = captureProgressMap.get(args.captureId);
    if (existingProg) {
      existingProg.phase = 'context_loaded';
      existingProg.detail = '已读取高清截图与前后页语境，正在左侧对话栏实时生成回答';
      existingProg.updatedAt = Date.now();
    } else {
      captureProgressMap.set(args.captureId, {
        captureId: args.captureId,
        mode: 'multimodal',
        workspacePath: record.workspacePath,
        phase: 'context_loaded',
        startedAt: record.createdAt,
        updatedAt: Date.now(),
        label: `图文分析（P.${record.page}）`,
        detail: '已读取高清截图与前后页语境，正在左侧对话栏实时生成回答',
      });
      pruneProgressMap();
    }

    const file = findSlideEntry(record.workspacePath, record.fileHash);
    const neighbor = file
      ? await buildSlideNeighborContext(file, record.page, record.workspacePath)
      : { formatted: '' };
    const glossary = storage.getGlossary(record.workspacePath);
    const preset = promptEngine.getActivePreset(getEffectivePresetId(record.workspacePath));

    const textParts = [
      `【课件定位】${record.relativePath} 第 ${record.page} 页（类型：${record.kind}）`,
      `【课程学科预设】${preset.name} — ${preset.subject}\n${preset.instruction}`,
      record.selectedText ? `【用户选中文本】\n${record.selectedText}` : '',
      neighbor.formatted,
      glossary.length > 0
        ? `【当前课程术语表（翻译与讲解请保持一致）】\n${glossary
            .slice(0, 80)
            .map((g) => `- ${g.term} => ${g.translation}${g.note ? `（${g.note}）` : ''}`)
            .join('\n')}`
        : '【当前课程术语表】暂无条目',
    ].filter(Boolean);

    const content: Array<
      { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
    > = [{ type: 'text', text: textParts.join('\n\n') }];

    if (record.cropImagePath && fs.existsSync(record.cropImagePath)) {
      content.push({
        type: 'text',
        text: '【附图 1：用户框选的高清目标区域（请严格只翻译/讲解此裁剪框内出现的内容，严禁扩译框外文字）】',
      });
      content.push({
        type: 'image',
        data: fs.readFileSync(record.cropImagePath).toString('base64'),
        mimeType: 'image/png',
      });
    }

    if (record.fullPageImagePath && fs.existsSync(record.fullPageImagePath)) {
      content.push({
        type: 'text',
        text: record.cropImagePath
          ? `【附图 2：第 ${record.page} 页整页视觉预览（仅用于上下文与符号消歧参考，严禁把框外周围文字一起翻译）】`
          : `【附图 1：第 ${record.page} 页整页视觉预览】`,
      });
      content.push({
        type: 'image',
        data: fs.readFileSync(record.fullPageImagePath).toString('base64'),
        mimeType: 'image/png',
      });
    }

    return { content };
  }
);

server.registerTool(
  'list_course_highlights',
  {
    title: 'List Course Highlights',
    description:
      'Retrieve text passages highlighted by the student with the Slide Tutor highlighter across the current course workspace.',
    inputSchema: {
      workspacePath: z.string().optional(),
      filePath: z.string().optional().describe('Optional filter by a specific slide file'),
      color: z.enum(['yellow', 'green', 'pink', 'blue']).optional(),
    },
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const files = scanWorkspaceSlides(workspacePath);
    const targetFiles = args.filePath
      ? files.filter((f) => {
          const hit = findSlideEntry(workspacePath, args.filePath!);
          return hit && f.fileHash === hit.fileHash;
        })
      : files;

    const allHighlights = targetFiles.flatMap((f) =>
      storage
        .getHighlights(f.fileHash, workspacePath)
        .filter((h) => (!args.color ? true : h.color === args.color))
    );

    allHighlights.sort(
      (a, b) => a.relativePath.localeCompare(b.relativePath) || a.page - b.page || a.createdAt - b.createdAt
    );

    if (allHighlights.length === 0) {
      return {
        content: [{ type: 'text', text: 'No highlights found for the specified scope.' }],
        structuredContent: { highlights: [] },
      };
    }

    const lines = allHighlights.map(
      (h, i) => `${i + 1}. [${h.relativePath} P.${h.page} | ${h.color}] ${h.text}`
    );

    return {
      content: [{ type: 'text', text: lines.join('\n') }],
      structuredContent: { highlights: allHighlights },
    };
  }
);

server.registerTool(
  'get_glossary',
  {
    title: 'Get Course Glossary',
    description: 'Read the workspace-scoped bilingual terminology glossary for the current course.',
    inputSchema: {
      workspacePath: z.string().optional(),
    },
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const glossary = storage.getGlossary(workspacePath);
    const text =
      glossary.length === 0
        ? `Glossary is currently empty for workspace: ${workspacePath}`
        : glossary
            .map(
              (g) =>
                `- ${g.term} => ${g.translation}${g.note ? ` (${g.note})` : ''}${
                  g.firstSeenPage ? ` [${g.firstSeenPage}]` : ''
                }`
            )
            .join('\n');
    return {
      content: [{ type: 'text', text }],
      structuredContent: { workspacePath, glossary },
    };
  }
);

server.registerTool(
  'upsert_glossary_terms',
  {
    title: 'Upsert Course Glossary Terms',
    description:
      'Add or update bilingual technical terms in the current course workspace glossary so future translations stay domain-consistent.',
    inputSchema: {
      workspacePath: z.string().optional(),
      terms: z
        .array(
          z.object({
            term: z.string().min(1),
            translation: z.string().min(1),
            note: z.string().optional(),
            firstSeenPage: z.string().optional(),
          })
        )
        .min(1),
    },
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const updated = storage.upsertGlossaryTerms(workspacePath, args.terms as GlossaryEntry[]);
    // Record generation snapshot whenever Agent populates terms in batch
    if (args.terms.length >= 5) {
      const files = scanWorkspaceSlides(workspacePath);
      storage.recordGlossaryGenerated(
        workspacePath,
        files.map((f) => f.fileHash),
        updated.length,
        'agent'
      );
    }
    updateActiveOverviewTask(workspacePath, {
      phase: 'done',
      detail: `已写入 ${args.terms.length} 条术语，当前热词库共 ${updated.length} 词`,
    });
    return {
      content: [
        {
          type: 'text',
          text: `Saved ${args.terms.length} term(s). Course glossary now has ${updated.length} total entries.`,
        },
      ],
      structuredContent: { workspacePath, total: updated.length, glossary: updated },
    };
  }
);

server.registerTool(
  'set_workspace_preset',
  {
    title: 'Set Course Subject Preset',
    description:
      'Bind the current course workspace folder to a matching subject preset (e.g. stem-general, math-theory, cs-systems, ee-physics) or create a tailored preset for this course.',
    inputSchema: {
      workspacePath: z.string().optional(),
      presetId: z.string().min(1).describe('Existing preset ID or new kebab-case preset ID'),
      customName: z.string().optional().describe('Optional display name when creating/updating a custom preset'),
      customSubject: z.string().optional().describe('Optional course subject description'),
      customInstruction: z.string().optional().describe('Optional tailored translation/explanation instruction'),
    },
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    let preset: SubjectPreset;

    if (args.customName || args.customSubject || args.customInstruction) {
      const existing = promptEngine
        .getPresetsFile()
        .presets.find((p) => p.id === args.presetId);
      preset = promptEngine.upsertPreset({
        id: args.presetId,
        name: args.customName || existing?.name || args.presetId,
        subject: args.customSubject || existing?.subject || args.presetId,
        instruction:
          args.customInstruction ||
          existing?.instruction ||
          '保持学术严谨与中文流畅，专业术语首次保留英文原文，公式规范使用 LaTeX。',
      });
    } else {
      preset = promptEngine.getActivePreset(args.presetId);
    }

    storage.setWorkspacePresetId(workspacePath, preset.id);
    updateActiveOverviewTask(workspacePath, {
      detail: `已自动匹配学科「${preset.name}」，正在整理热词库…`,
    });

    return {
      content: [
        {
          type: 'text',
          text: `Bound workspace "${workspacePath}" to subject preset: ${preset.name} (${preset.id} — ${preset.subject}).`,
        },
      ],
      structuredContent: { workspacePath, preset },
    };
  }
);

// --- App-Only Tools (hidden from model) ---

const APP_ONLY_META = { ui: { visibility: ['app'] as ('app' | 'model')[] } };

server.registerTool(
  'app_ping',
  {
    title: 'Slide Tutor Health Ping',
    description: 'App-only ping.',
    inputSchema: { workspacePath: z.string().optional() },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const result: PingResult = {
      ok: true,
      serverVersion: SERVER_VERSION,
      workspacePath: resolveWorkspacePath(args.workspacePath),
      dataDir: DATA_DIR,
      timestamp: new Date().toISOString(),
    };
    return {
      content: [{ type: 'text', text: JSON.stringify(result) }],
      structuredContent: result as unknown as Record<string, unknown>,
    };
  }
);

server.registerTool(
  'app_list_files',
  {
    title: 'App List Slide Files',
    description: 'Scan workspace slides and return instant cached page counts without blocking on indexing.',
    inputSchema: {
      workspacePath: z.string().optional(),
      refresh: z.boolean().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const files = scanWorkspaceSlidesCached(workspacePath, Boolean(args.refresh));
    const enriched = files.map((f) => {
      const pageCount = storage.readCachedPageCount(f.fileHash, workspacePath);
      return pageCount !== undefined ? { ...f, pageCount } : f;
    });
    return {
      content: [{ type: 'text', text: `Found ${enriched.length} files` }],
      structuredContent: {
        workspacePath,
        isInternalDefault: isInternalPluginDir(workspacePath),
        recentWorkspaces: storage.getRecentWorkspaces(),
        readingState: storage.getReadingState(workspacePath),
        files: enriched,
      },
    };
  }
);

server.registerTool(
  'app_pick_folder',
  {
    title: 'App Pick Course Folder',
    description: 'Open a native Windows folder picker dialog to choose a course slides folder.',
    inputSchema: {
      initialDirectory: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const picked = await openNativeFolderPicker(args.initialDirectory || lastActiveWorkspace);
    if (picked.cancelled || !picked.folderPath) {
      return {
        content: [{ type: 'text', text: 'cancelled' }],
        structuredContent: {
          cancelled: true,
          recentWorkspaces: storage.getRecentWorkspaces(),
        },
      };
    }

    const folderPath = path.resolve(picked.folderPath);
    lastActiveWorkspace = folderPath;
    const recentWorkspaces = storage.rememberWorkspace(folderPath);
    return {
      content: [{ type: 'text', text: folderPath }],
      structuredContent: {
        cancelled: false,
        folderPath,
        recentWorkspaces,
      },
    };
  }
);

server.registerTool(
  'app_remove_recent_workspace',
  {
    title: 'App Remove Recent Course Folder',
    description: 'Remove a folder from the recent course workspaces list.',
    inputSchema: {
      workspacePath: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const recentWorkspaces = storage.removeRecentWorkspace(args.workspacePath);
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: { recentWorkspaces },
    };
  }
);

server.registerTool(
  'app_prepare_document',
  {
    title: 'App Prepare Slide PDF',
    description:
      'Convert PPTX/PPT via WPS/PowerPoint/LibreOffice if needed, return chunk metadata + first chunk immediately, and build text index asynchronously in background.',
    inputSchema: {
      workspacePath: z.string().optional(),
      filePath: z.string(),
      fileHash: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const file = findSlideEntry(workspacePath, args.fileHash || args.filePath);
    if (!file) {
      return {
        isError: true,
        content: [{ type: 'text', text: `找不到课件文件：${args.filePath}` }],
      };
    }

    const cachedPageCount = storage.readCachedPageCount(file.fileHash, workspacePath);
    const { info, pdfPath } = await prepareDocument(file, storage, cachedPageCount, workspacePath);

    // Cache resolved PDF path so concurrent app_get_pdf_chunk calls read directly with 0 directory scans
    preparedPdfPathCache.set(file.fileHash, pdfPath);
    if (preparedPdfPathCache.size > 64) {
      const oldest = preparedPdfPathCache.keys().next().value;
      if (oldest) preparedPdfPathCache.delete(oldest);
    }

    // Inline chunk 0 so small/medium slides load in a single RPC round-trip!
    try {
      const chunk0 = readPdfChunkBase64(pdfPath, 0, info.chunkSize);
      info.firstChunkBase64 = chunk0.base64;
    } catch {
      // Fallback: client fetches chunk 0 normally
    }

    // Build text index asynchronously in background so opening large PDFs is never blocked
    scheduleBackgroundIndex(file, workspacePath);

    return {
      content: [{ type: 'text', text: `prepared ${info.relativePath} (${info.totalChunks} chunks)` }],
      structuredContent: info as unknown as Record<string, unknown>,
    };
  }
);

server.registerTool(
  'app_get_pdf_chunk',
  {
    title: 'App Get PDF Chunk',
    description: 'Fetch a base64 chunk of the prepared PDF (<= 682KB base64 per call).',
    inputSchema: {
      workspacePath: z.string().optional(),
      filePath: z.string(),
      fileHash: z.string().optional(),
      chunkIndex: z.number().int().min(0),
      chunkSize: z.number().int().min(65536).max(524288).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    let pdfPath = args.fileHash ? preparedPdfPathCache.get(args.fileHash) : undefined;
    if (!pdfPath || !fs.existsSync(pdfPath)) {
      const workspacePath = resolveWorkspacePath(args.workspacePath);
      const file = findSlideEntry(workspacePath, args.fileHash || args.filePath);
      if (!file) {
        return { isError: true, content: [{ type: 'text', text: 'Slide file not found.' }] };
      }
      const prepared = await prepareDocument(file, storage, undefined, workspacePath);
      pdfPath = prepared.pdfPath;
      preparedPdfPathCache.set(file.fileHash, pdfPath);
    }
    const chunk = readPdfChunkBase64(pdfPath, args.chunkIndex, args.chunkSize || DEFAULT_PDF_CHUNK_SIZE);
    return {
      content: [{ type: 'text', text: `chunk ${chunk.chunkIndex}/${chunk.totalChunks}` }],
      structuredContent: chunk as unknown as Record<string, unknown>,
    };
  }
);

server.registerTool(
  'app_save_capture',
  {
    title: 'App Save Multimodal Capture & Render Prompt',
    description:
      'Persist cropped/full-page PNGs and selection text, and render the hot-reloaded prompt template.',
    inputSchema: {
      workspacePath: z.string().optional(),
      filePath: z.string(),
      page: z.number().int().min(1),
      kind: z.enum(['selection', 'region', 'page']),
      templateKey: z.enum(PROMPT_KEYS as [PromptTemplateKey, ...PromptTemplateKey[]]),
      selectedText: z.string().optional(),
      customQuestion: z.string().optional(),
      rect: z
        .object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })
        .optional(),
      cropPngBase64: z.string().optional(),
      fullPagePngBase64: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const file = findSlideEntry(workspacePath, args.filePath);
    if (!file) {
      return { isError: true, content: [{ type: 'text', text: 'Slide file not found.' }] };
    }

    const record = storage.saveCapture({
      workspacePath,
      relativePath: file.relativePath,
      absolutePath: file.absolutePath,
      fileHash: file.fileHash,
      page: args.page,
      kind: args.kind,
      selectedText: args.selectedText,
      rect: args.rect,
      cropPngBase64: args.cropPngBase64,
      fullPagePngBase64: args.fullPagePngBase64,
    });

    const neighbor = await buildSlideNeighborContext(file, args.page, workspacePath);
    const glossary = storage.getGlossary(workspacePath);
    const presetId = getEffectivePresetId(workspacePath);
    const preset = promptEngine.getActivePreset(presetId);
    const cleanSelected = sanitizeSlideInputText(args.selectedText || '');
    const focusedContext = buildFocusedSlideContext(
      neighbor.currentText,
      neighbor.currentNotes,
      neighbor.prevText,
      cleanSelected,
      1200
    );

    let renderedPrompt: string;
    if (args.customQuestion && args.customQuestion.trim()) {
      const hasImage = Boolean(args.cropPngBase64 || args.fullPagePngBase64);
      const glossarySnippet =
        glossary.length > 0
          ? glossary
              .slice(0, 60)
              .map((g) => `- ${g.term} => ${g.translation}`)
              .join('\n')
          : '（暂无）';
      renderedPrompt = [
        hasImage
          ? `请结合我框选的课件视觉内容 [capture:${record.captureId}] 回答我的追问：`
          : `请结合下方已提供的课件语境直接回答我的追问（**纯文字追问无需调用 get_capture_context，直接单回合清晰作答**）：`,
        `【我的追问】${args.customQuestion.trim()}`,
        `【学科】${preset.subject}｜【位置】${file.relativePath} 第 ${args.page} 页`,
        cleanSelected ? `【选中原文】\n${cleanSelected}` : '',
        hasImage
          ? `请先调用 \`get_capture_context("${record.captureId}")\` 查看高清截图、前后页语境与课程术语表，再精准回答我的问题。`
          : `【本页与前后页语境（仅供消歧参考）】\n${focusedContext}\n\n【本课术语表参考】\n${glossarySnippet}`,
      ]
        .filter(Boolean)
        .join('\n\n');
    } else {
      renderedPrompt = promptEngine.render(args.templateKey, {
        presetId,
        captureId: record.captureId,
        fileName: file.relativePath,
        page: args.page,
        selectedText: cleanSelected || args.selectedText,
        slideContext: focusedContext,
        glossary,
      });
    }

    const hasImage = Boolean(args.cropPngBase64 || args.fullPagePngBase64);
    const actionLabel = args.customQuestion?.trim()
      ? hasImage
        ? `框图追问（P.${args.page}）`
        : `追问（P.${args.page}）`
      : args.templateKey === 'translate-page'
        ? `整页翻译（P.${args.page}）`
        : args.templateKey === 'translate-region'
          ? `框选翻译（P.${args.page}）`
          : args.templateKey === 'translate-selection'
            ? `精准翻译（P.${args.page}）`
            : hasImage
              ? `深度图文讲解（P.${args.page}）`
              : `深度讲解（P.${args.page}）`;

    // Only track backend tool-callback progress for multimodal requests that actually invoke get_capture_context
    if (hasImage) {
      captureProgressMap.set(record.captureId, {
        captureId: record.captureId,
        mode: 'multimodal',
        workspacePath,
        phase: 'waiting_context',
        startedAt: Date.now(),
        updatedAt: Date.now(),
        label: actionLabel,
        detail: '等待智能体拉取高清截图与上下文…',
      });
      pruneProgressMap();
    }

    const captureUri = `slide-tutor://capture/${record.captureId}`;
    const shortContext = [
      `Slide Tutor 引用：${file.relativePath} 第 ${args.page} 页 [capture:${record.captureId}]`,
      args.selectedText ? `选中原文：${args.selectedText.slice(0, 400)}` : '（已附带框选区域高清截图与整页参考）',
      `请先调用 get_capture_context("${record.captureId}") 获取完整视觉截图、前后页语境与课程术语表。`,
    ].join('\n');

    return {
      content: [{ type: 'text', text: record.captureId }],
      structuredContent: {
        captureId: record.captureId,
        captureUri,
        renderedPrompt,
        shortContext,
        expectsToolCallback: hasImage,
        actionLabel,
      },
    };
  }
);

server.registerTool(
  'app_get_agent_progress',
  {
    title: 'App Poll Agent Progress',
    description: 'Check real event-driven tool callback progress for a multimodal capture or course overview task.',
    inputSchema: {
      captureId: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const state = captureProgressMap.get(args.captureId);
    const now = Date.now();

    if (!state) {
      return {
        content: [{ type: 'text', text: 'unknown' }],
        structuredContent: {
          captureId: args.captureId,
          phase: 'done',
          elapsedMs: 0,
          label: '',
          detail: '',
        },
      };
    }

    return {
      content: [{ type: 'text', text: state.phase }],
      structuredContent: {
        captureId: state.captureId,
        mode: state.mode,
        phase: state.phase,
        elapsedMs: now - state.startedAt,
        label: state.label,
        detail: state.detail || '',
      },
    };
  }
);

server.registerTool(
  'app_render_course_overview',
  {
    title: 'App Render Course Overview Prompt',
    description: 'Render the hot-reloaded course overview prompt template (supports incremental mode for newly added slides).',
    inputSchema: {
      workspacePath: z.string().optional(),
      incrementalOnly: z.boolean().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const glossary = storage.getGlossary(workspacePath);
    const presetId = getEffectivePresetId(workspacePath);
    const files = scanWorkspaceSlides(workspacePath);
    const status = storage.computeGlossaryStatus(workspacePath, files);

    let renderedPrompt: string;
    const isIncremental = Boolean(
      args.incrementalOnly && status.status === 'stale' && status.changedFiles.length > 0
    );
    if (isIncremental) {
      const preset = promptEngine.getActivePreset(presetId);
      renderedPrompt = [
        `请针对当前课程目录中**新增/变动的 ${status.changedFiles.length} 份课件**做增量通读，并补充更新热词库（无需重复重读旧课件，节省 Token）：`,
        `【当前学科】${preset.name}（${preset.subject}）`,
        `【新增/变动课件列表】\n${status.changedFiles.map((f, i) => `${i + 1}. ${f}`).join('\n')}`,
        `请按以下步骤执行：\n1. 仅对以上新增/变动课件调用 \`get_course_outline(filePath=...)\`（必要时少量抽读）；\n2. 简明总结这些新课件的核心主题；\n3. 提炼新课件中尚未收录的核心专业英文术语及规范中文译法，调用 \`upsert_glossary_terms\` 增量追加至本课热词库（保留已有 ${status.termCount} 条术语）。`,
      ].join('\n\n');
    } else {
      renderedPrompt = promptEngine.render('course-overview', { presetId, glossary });
    }

    const taskId = `overview_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    captureProgressMap.set(taskId, {
      captureId: taskId,
      mode: 'overview',
      workspacePath,
      phase: 'overview_running',
      startedAt: Date.now(),
      updatedAt: Date.now(),
      label: isIncremental ? '增量通读新增课件并更新热词库' : '通读全课大纲并生成热词库',
      detail: '已发送给左侧智能体，等待开始读取课件大纲…',
    });
    pruneProgressMap();

    return {
      content: [{ type: 'text', text: renderedPrompt }],
      structuredContent: { renderedPrompt, status, taskId },
    };
  }
);

server.registerTool(
  'app_fast_generate_glossary',
  {
    title: 'App Fast Generate Course Glossary',
    description:
      'Directly read course outlines and generate/incrementally update the course glossary & subject preset using the configured fast LLM (works in both global and aux_pane views).',
    inputSchema: {
      workspacePath: z.string().optional(),
      incrementalOnly: z.boolean().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const fastCfg = storage.getFastLlmConfig();
    if (!fastCfg || fastCfg.provider === 'disabled') {
      return {
        content: [{ type: 'text', text: 'fast-llm-disabled' }],
        structuredContent: {
          ok: false,
          error: '尚未配置极速翻译通道，请在右侧分屏使用智能体生成，或先配置极速模型。',
        },
      };
    }

    const allFiles = scanWorkspaceSlides(workspacePath);
    if (allFiles.length === 0) {
      return {
        content: [{ type: 'text', text: 'no-files' }],
        structuredContent: { ok: false, error: '当前文件夹未发现 PPTX / PPT / PDF 课件。' },
      };
    }

    const prevStatus = storage.computeGlossaryStatus(workspacePath, allFiles);
    const isIncremental = Boolean(
      args.incrementalOnly && prevStatus.status === 'stale' && prevStatus.changedFiles.length > 0
    );
    const changedSet = new Set(prevStatus.changedFiles);
    const targetFiles = isIncremental
      ? allFiles.filter((f) => changedSet.has(f.relativePath))
      : allFiles;

    const sections: string[] = [];
    for (const file of targetFiles) {
      try {
        const idx = await getOrBuildFileIndex(file, storage, false, workspacePath);
        const pageLines = idx.pages
          .slice(0, 80)
          .map((p) => `  - P.${p.page}: ${p.title}`);
        sections.push(`### ${file.relativePath} (${idx.pageCount}p)\n${pageLines.join('\n')}`);
      } catch {
        sections.push(`### ${file.relativePath}`);
      }
    }

    const existingTerms = storage.getGlossary(workspacePath);
    const presets = promptEngine.getPresetsFile().presets;
    const courseName = path.basename(workspacePath) || workspacePath;

    const res = await runFastGlossaryExtraction({
      config: fastCfg,
      courseName,
      outlineText: sections.join('\n\n'),
      existingTerms,
      presets,
      incremental: isIncremental,
    });

    if (!res.ok) {
      return {
        content: [{ type: 'text', text: res.error || 'failed' }],
        structuredContent: { ok: false, error: res.error || '极速生成热词库失败' },
      };
    }

    const updated =
      res.terms.length > 0
        ? storage.upsertGlossaryTerms(workspacePath, res.terms)
        : existingTerms;

    // Auto-bind subject preset if this workspace has no preset bound yet
    const wsPref = storage.getWorkspacePref(workspacePath);
    let boundPresetId = wsPref.presetId;
    if (!wsPref.presetId && res.presetId && presets.some((p) => p.id === res.presetId)) {
      storage.setWorkspacePresetId(workspacePath, res.presetId);
      boundPresetId = res.presetId;
    }

    storage.recordGlossaryGenerated(
      workspacePath,
      allFiles.map((f) => f.fileHash),
      updated.length,
      'fast-llm'
    );

    const nextStatus = storage.computeGlossaryStatus(workspacePath, allFiles);
    return {
      content: [{ type: 'text', text: `Generated ${res.terms.length} terms (total ${updated.length})` }],
      structuredContent: {
        ok: true,
        addedCount: res.terms.length,
        totalCount: updated.length,
        presetId: boundPresetId,
        incremental: isIncremental,
        latencyMs: res.latencyMs,
        glossaryStatus: nextStatus,
      },
    };
  }
);

// --- App-Only Highlights Tools ---

server.registerTool(
  'app_get_highlights',
  {
    title: 'App Get Highlights',
    description: 'Get all highlights for a slide file.',
    inputSchema: { fileHash: z.string(), workspacePath: z.string().optional() },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const highlights = storage.getHighlights(args.fileHash, workspacePath);
    return {
      content: [{ type: 'text', text: `${highlights.length} highlights` }],
      structuredContent: { highlights },
    };
  }
);

server.registerTool(
  'app_add_highlight',
  {
    title: 'App Add Highlight',
    description: 'Add a persistent normalized-coordinate highlight.',
    inputSchema: {
      workspacePath: z.string().optional(),
      fileHash: z.string(),
      relativePath: z.string(),
      page: z.number().int().min(1),
      color: z.enum(['yellow', 'green', 'pink', 'blue']),
      text: z.string(),
      rects: z.array(z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const highlight = storage.addHighlight({
      workspacePath,
      fileHash: args.fileHash,
      relativePath: args.relativePath,
      page: args.page,
      color: args.color as HighlightColor,
      text: args.text,
      rects: args.rects,
    });
    return {
      content: [{ type: 'text', text: highlight.id }],
      structuredContent: { highlight },
    };
  }
);

server.registerTool(
  'app_update_highlight_color',
  {
    title: 'App Update Highlight Color',
    description: 'Change the color of an existing highlight.',
    inputSchema: {
      workspacePath: z.string().optional(),
      fileHash: z.string(),
      id: z.string(),
      color: z.enum(['yellow', 'green', 'pink', 'blue']),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const updated = storage.updateHighlightColor(
      args.fileHash,
      args.id,
      args.color as HighlightColor,
      workspacePath
    );
    return {
      content: [{ type: 'text', text: updated ? updated.id : 'not found' }],
      structuredContent: { highlight: updated },
    };
  }
);

server.registerTool(
  'app_delete_highlight',
  {
    title: 'App Delete Highlight',
    description: 'Delete a highlight by ID.',
    inputSchema: { workspacePath: z.string().optional(), fileHash: z.string(), id: z.string() },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const deleted = storage.deleteHighlight(args.fileHash, args.id, workspacePath);
    return {
      content: [{ type: 'text', text: String(deleted) }],
      structuredContent: { deleted },
    };
  }
);

// --- App-Only Config, Hot Prompts & Glossary Tools ---

function buildConfigPayload(workspacePath: string, lite = false): SlideTutorConfigPayload {
  const pf = promptEngine.getPresetsFile();
  const wsPref = storage.getWorkspacePref(workspacePath);
  const effectivePresetId = wsPref.presetId || 'stem-general';
  const currentLibId = storage.getCourseLibId(workspacePath);
  const glossarySourceLibId = storage.getGlossarySourceLibId(workspacePath);
  const glossary = storage.getGlossary(workspacePath);
  const currentFiles = scanWorkspaceSlidesCached(workspacePath, false);
  const glossaryStatus = storage.computeGlossaryStatus(workspacePath, currentFiles);

  // In lite startup mode, skip scanning all other courses & reading 8 prompt templates
  // unless we need sibling-library recommendation for an empty unbound course.
  const needLibraries = !lite || (!glossarySourceLibId && glossary.length === 0);
  const rawAllLibraries = needLibraries ? storage.listAllCourseLibraries(workspacePath) : [];
  const allLibraries = rawAllLibraries.filter(
    (lib) =>
      lib.isCurrent ||
      lib.glossaryCount > 0 ||
      lib.glossaryFileExists ||
      (lib.workspacePath && !isInternalPluginDir(lib.workspacePath))
  );
  const availableLibraries = allLibraries.filter(
    (lib) => !lib.isCurrent && !lib.glossarySourceLibId
  );
  const suggestedSharedLibrary =
    !glossarySourceLibId
      ? availableLibraries.find((lib) => lib.isSiblingOrParent && lib.glossaryCount > 0) || null
      : null;

  return {
    workspacePath,
    workspaceHash: computeWorkspaceHash(workspacePath),
    currentLibId,
    activePresetId: effectivePresetId,
    hasWorkspacePreset: Boolean(wsPref.presetId),
    onboardingDismissed: wsPref.onboardingDismissed,
    presets: pf.presets,
    prompts: lite ? [] : promptEngine.listTemplates(),
    glossary,
    glossaryStatus,
    promptsDir: promptEngine.promptsDir,
    glossariesDir: storage.glossariesDir,
    glossaryFilePath: storage.getGlossaryFilePath(workspacePath),
    glossarySourceLibId,
    availableLibraries,
    allLibraries,
    suggestedSharedLibrary,
    storageRoot: storage.storageRoot,
    courseLibraryDir: storage.getCourseLibraryDir(workspacePath),
    fastLlm: storage.getFastLlmConfig(),
  };
}

server.registerTool(
  'app_set_glossary_source',
  {
    title: 'App Bind Shared Course Glossary',
    description:
      'Bind the current course folder to share an existing course library glossary (or reset to independent glossary).',
    inputSchema: {
      workspacePath: z.string().optional(),
      sourceLibId: z.string().nullable(),
      alsoCopyPreset: z.boolean().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const result = storage.setGlossarySource(
      workspacePath,
      args.sourceLibId,
      Boolean(args.alsoCopyPreset)
    );
    return {
      content: [{ type: 'text', text: result.glossarySourceLibId || 'independent' }],
      structuredContent: result as unknown as Record<string, unknown>,
    };
  }
);

server.registerTool(
  'app_pick_storage_root',
  {
    title: 'App Pick Storage Root Directory',
    description: 'Open native folder picker to customize the D-drive/partition course library root.',
    inputSchema: {},
    _meta: APP_ONLY_META,
  },
  async () => {
    const picked = await openNativeFolderPicker(storage.storageRoot);
    if (picked.cancelled || !picked.folderPath) {
      return {
        content: [{ type: 'text', text: 'cancelled' }],
        structuredContent: { cancelled: true, storageRoot: storage.storageRoot },
      };
    }
    const nextRoot = storage.setStorageRoot(picked.folderPath);
    return {
      content: [{ type: 'text', text: nextRoot }],
      structuredContent: { cancelled: false, storageRoot: nextRoot },
    };
  }
);

server.registerTool(
  'app_get_config',
  {
    title: 'App Get Config',
    description: 'Read hot-reloadable prompt templates, presets, and workspace glossary.',
    inputSchema: {
      workspacePath: z.string().optional(),
      lite: z.boolean().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const config = buildConfigPayload(workspacePath, Boolean(args.lite));
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: config as unknown as Record<string, unknown>,
    };
  }
);

server.registerTool(
  'app_save_prompt',
  {
    title: 'App Save Prompt Template',
    description: 'Save an edited prompt template to disk for immediate hot-reload.',
    inputSchema: {
      key: z.enum(PROMPT_KEYS as [PromptTemplateKey, ...PromptTemplateKey[]]),
      content: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const info = promptEngine.saveTemplate(args.key, args.content);
    return {
      content: [{ type: 'text', text: info.filePath }],
      structuredContent: { prompt: info },
    };
  }
);

server.registerTool(
  'app_reset_prompt',
  {
    title: 'App Reset Prompt Template',
    description: 'Reset a prompt template back to its default content.',
    inputSchema: {
      key: z.enum(PROMPT_KEYS as [PromptTemplateKey, ...PromptTemplateKey[]]),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const info = promptEngine.resetTemplate(args.key);
    return {
      content: [{ type: 'text', text: info.filePath }],
      structuredContent: { prompt: info },
    };
  }
);

server.registerTool(
  'app_save_presets',
  {
    title: 'App Save Subject Presets',
    description: 'Save subject preset definitions and bind active preset to the current workspace.',
    inputSchema: {
      workspacePath: z.string().optional(),
      activePresetId: z.string(),
      presets: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          subject: z.string(),
          instruction: z.string(),
        })
      ),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const saved = promptEngine.savePresetsFile({
      activePresetId: args.activePresetId,
      presets: args.presets as SubjectPreset[],
    });
    storage.setWorkspacePresetId(workspacePath, args.activePresetId);
    return {
      content: [{ type: 'text', text: saved.activePresetId }],
      structuredContent: saved as unknown as Record<string, unknown>,
    };
  }
);

server.registerTool(
  'app_set_workspace_preset',
  {
    title: 'App Bind Workspace Preset',
    description: 'Quickly bind a subject preset ID to the current course workspace.',
    inputSchema: {
      workspacePath: z.string().optional(),
      presetId: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    storage.setWorkspacePresetId(workspacePath, args.presetId);
    return {
      content: [{ type: 'text', text: args.presetId }],
      structuredContent: { ok: true, presetId: args.presetId },
    };
  }
);

server.registerTool(
  'app_dismiss_onboarding',
  {
    title: 'App Dismiss Course Onboarding Banner',
    description: 'Remember that the user dismissed the new-course preset/glossary banner for this workspace.',
    inputSchema: {
      workspacePath: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    storage.dismissWorkspaceOnboarding(workspacePath);
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: { ok: true },
    };
  }
);

server.registerTool(
  'app_save_glossary',
  {
    title: 'App Save Workspace Glossary',
    description: 'Replace and persist the current workspace glossary entries.',
    inputSchema: {
      workspacePath: z.string().optional(),
      entries: z.array(
        z.object({
          term: z.string(),
          translation: z.string(),
          note: z.string().optional(),
          firstSeenPage: z.string().optional(),
        })
      ),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const glossary = storage.saveGlossary(workspacePath, args.entries as GlossaryEntry[]);
    return {
      content: [{ type: 'text', text: `${glossary.length} entries` }],
      structuredContent: { glossary },
    };
  }
);

server.registerTool(
  'app_get_library_glossary',
  {
    title: 'App Get Glossary by Course Library ID',
    description: 'Read any course library Markdown glossary for inspection or editing in the overview manager.',
    inputSchema: {
      libId: z.string().min(1),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const entries = storage.getGlossaryByLibId(args.libId);
    const filePath = storage.getGlossaryFilePathByLibId(args.libId);
    return {
      content: [{ type: 'text', text: `${entries.length} entries` }],
      structuredContent: { libId: args.libId, entries, filePath },
    };
  }
);

server.registerTool(
  'app_save_library_glossary',
  {
    title: 'App Save Glossary by Course Library ID',
    description: 'Write edited glossary entries directly back to a specific course library Markdown file.',
    inputSchema: {
      libId: z.string().min(1),
      entries: z.array(
        z.object({
          term: z.string(),
          translation: z.string(),
          note: z.string().optional(),
          firstSeenPage: z.string().optional(),
        })
      ),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const entries = storage.saveGlossaryByLibId(args.libId, args.entries as GlossaryEntry[]);
    const filePath = storage.getGlossaryFilePathByLibId(args.libId);
    return {
      content: [{ type: 'text', text: `${entries.length} entries` }],
      structuredContent: { libId: args.libId, entries, filePath },
    };
  }
);

server.registerTool(
  'app_merge_library_glossary',
  {
    title: 'App Merge Another Library Glossary Into Current Course',
    description: 'Copy/merge terms from another course library into the current course glossary.',
    inputSchema: {
      workspacePath: z.string().optional(),
      sourceLibId: z.string().min(1),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const result = storage.mergeGlossaryFromLib(workspacePath, args.sourceLibId);
    return {
      content: [{ type: 'text', text: `Merged ${result.added} new terms (${result.total} total)` }],
      structuredContent: result as unknown as Record<string, unknown>,
    };
  }
);

server.registerTool(
  'app_delete_library_glossary',
  {
    title: 'App Clear/Delete Course Library Glossary File',
    description: 'Remove the Markdown glossary file for a specific course library.',
    inputSchema: {
      libId: z.string().min(1),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const removed = storage.deleteGlossaryByLibId(args.libId);
    return {
      content: [{ type: 'text', text: removed ? 'deleted' : 'already empty' }],
      structuredContent: { ok: true, removed },
    };
  }
);

server.registerTool(
  'app_reveal_in_explorer',
  {
    title: 'App Reveal Glossary File or Folder in Windows Explorer',
    description: 'Open Windows Explorer at the glossary folder or highlight a specific Markdown glossary file.',
    inputSchema: {
      targetPath: z.string().min(1),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const resolved = path.resolve(args.targetPath);
    if (!storage.isAllowedRevealPath(resolved)) {
      return {
        isError: true,
        content: [{ type: 'text', text: '不允许打开热词库/插件数据目录之外的路径。' }],
      };
    }

    let openTarget = resolved;
    let selectFile = false;
    if (fs.existsSync(resolved)) {
      const st = fs.statSync(resolved);
      selectFile = st.isFile();
    } else {
      // File not materialized yet -> open glossaries folder instead
      const parent = path.dirname(resolved);
      openTarget = fs.existsSync(parent) ? parent : storage.glossariesDir;
      fs.mkdirSync(openTarget, { recursive: true });
    }

    const safeQuoted = openTarget.replace(/"/g, '');
    const explorerArgs = selectFile ? [`/select,"${safeQuoted}"`] : [`"${safeQuoted}"`];
    const child = spawn('explorer.exe', explorerArgs, {
      detached: true,
      stdio: 'ignore',
      windowsVerbatimArguments: true,
    });
    child.unref();

    return {
      content: [{ type: 'text', text: openTarget }],
      structuredContent: { ok: true, openedPath: openTarget, selectedFile: selectFile },
    };
  }
);

server.registerTool(
  'app_save_fast_llm',
  {
    title: 'App Save Fast LLM Config',
    description: 'Persist fast bubble translation API settings (app-only, hidden from model).',
    inputSchema: {
      provider: z.enum(['disabled', 'openai-compatible', 'gemini', 'ollama']),
      baseUrl: z.string().default(''),
      apiKey: z.string().default(''),
      model: z.string().default(''),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const saved = storage.saveFastLlmConfig(args as FastLlmConfig);
    return {
      content: [{ type: 'text', text: saved.provider }],
      structuredContent: { fastLlm: saved },
    };
  }
);

server.registerTool(
  'app_test_fast_llm',
  {
    title: 'App Test Fast LLM Connection',
    description: 'Test connectivity and latency of the configured fast translation provider.',
    inputSchema: {
      provider: z.enum(['disabled', 'openai-compatible', 'gemini', 'ollama']),
      baseUrl: z.string().default(''),
      apiKey: z.string().default(''),
      model: z.string().default(''),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const result = await testFastLlmConnection(args as FastLlmConfig);
    return {
      content: [{ type: 'text', text: result.ok ? result.text : result.error || 'failed' }],
      structuredContent: result as unknown as Record<string, unknown>,
    };
  }
);

server.registerTool(
  'app_fast_translate',
  {
    title: 'App Fast Bubble Translate / Explain',
    description:
      'Execute ultra-fast in-reader translation or quick explanation via the configured lightweight LLM.',
    inputSchema: {
      workspacePath: z.string().optional(),
      filePath: z.string(),
      page: z.number().int().min(1),
      mode: z.enum(['translate', 'explain']),
      kind: z.enum(['selection', 'region']),
      selectedText: z.string().optional(),
      cropPngBase64: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    const file = findSlideEntry(workspacePath, args.filePath);
    if (!file) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Slide file not found.' }],
      };
    }

    const neighbor = await buildSlideNeighborContext(file, args.page, workspacePath);
    const glossary = storage.getGlossary(workspacePath);
    const presetId = getEffectivePresetId(workspacePath);
    const preset = promptEngine.getActivePreset(presetId);
    const fastCfg = storage.getFastLlmConfig();

    const cleanSelected = sanitizeSlideInputText(args.selectedText || '');
    const cleanContext = buildFocusedSlideContext(
      neighbor.currentText,
      neighbor.currentNotes,
      neighbor.prevText,
      cleanSelected,
      650
    );

    const canSeeImage = supportsVisionModel(fastCfg);
    const useVisualRegion = args.kind === 'region' && canSeeImage;
    const isSingleTerm = !useVisualRegion && isShortTermSelection(cleanSelected);

    let targetForPrompt: string;
    if (useVisualRegion) {
      targetForPrompt = cleanSelected
        ? `（请严格只${args.mode === 'translate' ? '翻译' : '解读'}附图裁剪框内出现的内容，严禁扩译框外文字。框内提取文字参考：${cleanSelected}）`
        : `（请严格只${args.mode === 'translate' ? '翻译' : '解读'}附图裁剪框内出现的内容，严禁扩译框外或参考语境中的文字）`;
    } else if (isSingleTerm && args.mode === 'translate') {
      targetForPrompt = `${cleanSelected}\n（注意：这是单个词/短语，请只给出该词在当前学科语境下的精准中文译名及最多半句简注，严禁翻译参考语境里的其他句子！）`;
    } else {
      targetForPrompt = cleanSelected;
    }

    const templateKey: PromptTemplateKey =
      args.mode === 'translate' ? 'fast-translate' : 'fast-explain';
    const renderedPrompt = promptEngine.render(templateKey, {
      presetId,
      fileName: file.relativePath,
      page: args.page,
      selectedText: targetForPrompt,
      slideContext: cleanContext,
      glossary,
    });

    const result = await runFastTranslate({
      config: fastCfg,
      mode: args.mode,
      kind: args.kind,
      selectedText: cleanSelected,
      renderedPrompt,
      cropPngBase64: useVisualRegion ? args.cropPngBase64 : undefined,
      slideContext: cleanContext,
      preset,
      glossary,
      fileName: file.relativePath,
      page: args.page,
    });

    return {
      content: [{ type: 'text', text: result.ok ? result.text : result.error || 'error' }],
      structuredContent: result as unknown as Record<string, unknown>,
    };
  }
);

server.registerTool(
  'app_save_reading_state',
  {
    title: 'App Save Reading State',
    description: 'Persist current slide file and page per workspace so global and aux_pane stay synced.',
    inputSchema: {
      workspacePath: z.string().optional(),
      relativePath: z.string(),
      page: z.number().int().min(1),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    storage.saveReadingState(workspacePath, args.relativePath, args.page);
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: { ok: true },
    };
  }
);

server.registerTool(
  'app_clear_reading_state',
  {
    title: 'App Clear Reading State',
    description: 'Clear saved reading position when user explicitly closes the current slide.',
    inputSchema: {
      workspacePath: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const workspacePath = resolveWorkspacePath(args.workspacePath);
    storage.clearReadingState(workspacePath);
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: { ok: true },
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[slide-tutor] Fatal server error:', err);
  process.exit(1);
});
