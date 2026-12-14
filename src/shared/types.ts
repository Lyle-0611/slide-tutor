export type SlideFileKind = 'pptx' | 'ppt' | 'pdf';

export interface SlideFileEntry {
  id: string;
  name: string;
  relativePath: string;
  absolutePath: string;
  folder: string;
  kind: SlideFileKind;
  size: number;
  mtimeMs: number;
  fileHash: string;
  pageCount?: number;
}

export interface SlidePageIndex {
  page: number;
  title: string;
  text: string;
  notes: string;
}

export interface FileTextIndex {
  fileHash: string;
  relativePath: string;
  absolutePath: string;
  kind: SlideFileKind;
  pageCount: number;
  pages: SlidePageIndex[];
  indexedAt: number;
}

export interface PreparedDocumentInfo {
  fileHash: string;
  relativePath: string;
  absolutePath: string;
  kind: SlideFileKind;
  pdfSize: number;
  chunkSize: number;
  totalChunks: number;
  pageCount?: number;
  converterUsed?: 'native-pdf' | 'wps-com' | 'powerpoint-com' | 'libreoffice' | 'cache';
  firstChunkBase64?: string;
}

export type HighlightColor = 'yellow' | 'green' | 'pink' | 'blue';

export interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SlideHighlight {
  id: string;
  fileHash: string;
  relativePath: string;
  page: number;
  color: HighlightColor;
  text: string;
  rects: NormalizedRect[];
  createdAt: number;
}

export interface GlossaryEntry {
  term: string;
  translation: string;
  note?: string;
  firstSeenPage?: string;
}

export interface SubjectPreset {
  id: string;
  name: string;
  subject: string;
  instruction: string;
}

export type PromptTemplateKey =
  | 'fast-translate'
  | 'fast-explain'
  | 'translate-selection'
  | 'translate-region'
  | 'translate-page'
  | 'explain-selection'
  | 'explain-region'
  | 'course-overview';

export interface PromptTemplateInfo {
  key: PromptTemplateKey;
  label: string;
  description: string;
  filePath: string;
  content: string;
}

export type FastLlmProvider = 'disabled' | 'openai-compatible' | 'gemini' | 'ollama';

export interface FastLlmConfig {
  provider: FastLlmProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface ReadingState {
  relativePath: string;
  page: number;
  updatedAt: number;
}

export interface CourseLibrarySummary {
  libId: string;
  courseName: string;
  workspacePath: string;
  presetId?: string;
  glossaryCount: number;
  glossaryFileName: string;
  glossaryFilePath: string;
  glossaryFileExists: boolean;
  glossarySourceLibId?: string | null;
  sharedFromCourseName?: string | null;
  updatedAt: number;
  isCurrent: boolean;
  isSiblingOrParent: boolean;
}

export type GlossaryGenStatus = 'not_generated' | 'stale' | 'ready';

export interface GlossaryGenerationMeta {
  generatedAt: number;
  indexedFileHashes: string[];
  fileCount: number;
  termCount: number;
  source: 'agent' | 'fast-llm' | 'shared';
}

export interface GlossaryStatusInfo {
  status: GlossaryGenStatus;
  termCount: number;
  changedFileCount: number;
  changedFiles: string[];
  generatedAt?: number;
  source?: 'agent' | 'fast-llm' | 'shared' | 'manual';
}

export interface SlideTutorConfigPayload {
  workspacePath: string;
  workspaceHash: string;
  currentLibId: string;
  activePresetId: string;
  hasWorkspacePreset: boolean;
  onboardingDismissed: boolean;
  presets: SubjectPreset[];
  prompts: PromptTemplateInfo[];
  glossary: GlossaryEntry[];
  glossaryStatus: GlossaryStatusInfo;
  promptsDir: string;
  glossariesDir: string;
  glossaryFilePath: string;
  glossarySourceLibId: string | null;
  availableLibraries: CourseLibrarySummary[];
  allLibraries: CourseLibrarySummary[];
  suggestedSharedLibrary: CourseLibrarySummary | null;
  storageRoot: string;
  courseLibraryDir: string;
  fastLlm: FastLlmConfig;
}

export interface OpenSlideReaderPayload {
  workspacePath: string;
  filePath?: string;
  page?: number;
  highlightText?: string;
}

export interface PingResult {
  ok: boolean;
  serverVersion: string;
  workspacePath: string;
  dataDir: string;
  timestamp: string;
}
