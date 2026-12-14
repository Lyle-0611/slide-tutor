import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CourseLibrarySummary,
  FastLlmConfig,
  FileTextIndex,
  GlossaryEntry,
  GlossaryGenerationMeta,
  GlossaryStatusInfo,
  HighlightColor,
  NormalizedRect,
  ReadingState,
  SlideFileEntry,
  SlideHighlight,
} from '../shared/types.js';
import { computeWorkspaceHash } from './scanner.js';

export interface CaptureRecord {
  captureId: string;
  workspacePath: string;
  relativePath: string;
  absolutePath: string;
  fileHash: string;
  page: number;
  kind: 'selection' | 'region' | 'page';
  selectedText?: string;
  rect?: NormalizedRect;
  cropImagePath?: string;
  fullPageImagePath?: string;
  createdAt: number;
}

interface CourseMetaFile {
  workspacePath: string;
  courseName: string;
  presetId?: string;
  glossaryFileName?: string;
  glossarySourceLibId?: string | null;
  glossaryGenMeta?: GlossaryGenerationMeta | null;
  onboardingDismissed: boolean;
  readingState?: ReadingState | null;
  updatedAt: number;
}

const GLOSSARY_DIR_NAME = '热词库';
const GLOSSARY_INDEX_FILENAME = '_总览索引.md';
const CACHE_DIR_NAME = '.cache';

function sanitizeSegment(raw: string): string {
  return raw
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '');
}

function buildCourseFolderSlug(workspacePath: string): { slug: string; courseName: string } {
  const resolved = path.resolve(workspacePath);
  const parts = resolved
    .replace(/^[a-zA-Z]:[\\/]+/, '')
    .split(/[\\/]+/)
    .filter(Boolean);

  const tail = parts.slice(-2);
  const courseName = tail.join(' / ') || 'Course';
  const rawSlug = sanitizeSegment(tail.join('_') || 'course').slice(0, 36);
  return {
    slug: rawSlug || 'course',
    courseName,
  };
}

function formatLocalTimestamp(ms: number): string {
  const d = new Date(ms || Date.now());
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function detectDefaultStorageRoot(legacyDataDir: string): string {
  // Prefer dedicated library folder on D:\ if D drive exists and is writable
  try {
    if (fs.existsSync('D:\\')) {
      const candidate = 'D:\\SlideTutorData';
      fs.mkdirSync(candidate, { recursive: true });
      return candidate;
    }
  } catch {
    // Fallback to legacy plugin data dir
  }
  return path.resolve(legacyDataDir);
}

function moveEntrySafe(src: string, dst: string): void {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const child of fs.readdirSync(src)) {
      moveEntrySafe(path.join(src, child), path.join(dst, child));
    }
    try {
      if (fs.readdirSync(src).length === 0) {
        fs.rmdirSync(src);
      }
    } catch {
      // ignore if locked
    }
    return;
  }

  if (fs.existsSync(dst)) {
    // Preserve newer destination file if already present
    try {
      fs.rmSync(src, { force: true });
    } catch {
      // ignore
    }
    return;
  }

  fs.mkdirSync(path.dirname(dst), { recursive: true });
  try {
    fs.renameSync(src, dst);
  } catch {
    try {
      fs.copyFileSync(src, dst);
      fs.rmSync(src, { force: true });
    } catch {
      // best-effort
    }
  }
}

function escapeMdCell(raw: string): string {
  return raw.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
}

function splitMdTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '\\' && i + 1 < trimmed.length && trimmed[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (ch === '|') {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function isMdSeparatorRow(cells: string[]): boolean {
  return (
    cells.length >= 2 &&
    cells.every((c) => /^:?-{2,}:?$/.test(c.replace(/\s+/g, '')) || c === '')
  );
}

function isMdHeaderRow(cells: string[]): boolean {
  if (cells.length < 2) return false;
  const c0 = cells[0].toLowerCase();
  const c1 = cells[1].toLowerCase();
  const termHeaders = ['英文术语', '术语', '英文', 'term', 'english', 'english term'];
  const transHeaders = ['中文译名', '译名', '中文', '翻译', 'translation', 'chinese'];
  return termHeaders.includes(c0) && transHeaders.includes(c1);
}

export function serializeGlossaryMarkdown(
  entries: GlossaryEntry[],
  meta: {
    courseName: string;
    workspacePath: string;
    presetId?: string;
    updatedAt?: number;
  }
): string {
  const ts = formatLocalTimestamp(meta.updatedAt || Date.now());
  const headerMeta = JSON.stringify({
    courseName: meta.courseName,
    workspacePath: meta.workspacePath,
    presetId: meta.presetId || 'stem-general',
    updatedAt: ts,
  });

  const hasFirstSeen = entries.some((e) => Boolean(e.firstSeenPage && e.firstSeenPage.trim()));

  const lines: string[] = [
    `<!-- slide-tutor-glossary: ${headerMeta} -->`,
    `# ${meta.courseName} · 课程热词库`,
    '',
    `> 课件目录：\`${meta.workspacePath}\` · 共 **${entries.length}** 条术语 · 更新于 ${ts}  `,
    `> 提示：可直接用 Typora / VS Code / 记事本修改下方表格，保存后插件自动热生效。`,
    '',
  ];

  if (hasFirstSeen) {
    lines.push('| 英文术语 | 中文译名 | 备注 / 语境 | 首次出现 |');
    lines.push('| --- | --- | --- | --- |');
    for (const e of entries) {
      lines.push(
        `| ${escapeMdCell(e.term)} | ${escapeMdCell(e.translation)} | ${escapeMdCell(e.note || '')} | ${escapeMdCell(e.firstSeenPage || '')} |`
      );
    }
  } else {
    lines.push('| 英文术语 | 中文译名 | 备注 / 语境 |');
    lines.push('| --- | --- | --- |');
    for (const e of entries) {
      lines.push(
        `| ${escapeMdCell(e.term)} | ${escapeMdCell(e.translation)} | ${escapeMdCell(e.note || '')} |`
      );
    }
  }

  lines.push('');
  return lines.join('\n');
}

export function parseGlossaryMarkdown(markdown: string): GlossaryEntry[] {
  const entries: GlossaryEntry[] = [];
  const lines = markdown.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || !line.includes('|')) continue;
    if (line.startsWith('<!--') || line.startsWith('#') || line.startsWith('>')) continue;

    const cells = splitMdTableRow(line);
    if (cells.length < 2) continue;
    if (isMdSeparatorRow(cells) || isMdHeaderRow(cells)) continue;

    const term = cells[0].trim();
    const translation = cells[1].trim();
    if (!term || !translation) continue;

    const note = cells[2]?.trim() || undefined;
    const firstSeenPage = cells[3]?.trim() || undefined;
    entries.push({ term, translation, note, firstSeenPage });
  }

  return deduplicateGlossary(entries);
}

export class PluginStorage {
  /** Legacy plugin data dir (keeps global prompts, fast-llm key, recent workspaces, storage pointer) */
  readonly dataDir: string;
  readonly promptsDir: string;

  /** Active course libraries & heavy cache root (defaults to D:\SlideTutorData) */
  private _storageRoot: string;

  constructor(dataDir: string) {
    this.dataDir = path.resolve(dataDir);
    this.promptsDir = path.join(this.dataDir, 'prompts');

    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(this.promptsDir, { recursive: true });

    this._storageRoot = this.loadConfiguredStorageRoot();
    this.ensureRootDirs();
    this.migrateLegacyRootLayout();
  }

  get storageRoot(): string {
    return this._storageRoot;
  }

  /** Clean, human-facing folder containing all readable Markdown glossaries + _总览索引.md */
  get glossariesDir(): string {
    return path.join(this._storageRoot, GLOSSARY_DIR_NAME);
  }

  /** Machine cache root keeping pdf-cache, index, highlights, captures & course.json out of sight */
  get cacheRootDir(): string {
    return path.join(this._storageRoot, CACHE_DIR_NAME);
  }

  get coursesDir(): string {
    return path.join(this.cacheRootDir, 'courses');
  }

  get capturesDir(): string {
    return path.join(this.cacheRootDir, 'captures');
  }

  private get sharedIndexDir(): string {
    return path.join(this.cacheRootDir, 'shared-index');
  }

  private get sharedPdfCacheDir(): string {
    return path.join(this.cacheRootDir, 'shared-pdf-cache');
  }

  private get sharedHighlightsDir(): string {
    return path.join(this.cacheRootDir, 'shared-highlights');
  }

  private getStorageRootConfigPath(): string {
    return path.join(this.dataDir, 'storage-root.json');
  }

  private loadConfiguredStorageRoot(): string {
    if (process.env.SLIDE_TUTOR_STORAGE_ROOT && process.env.SLIDE_TUTOR_STORAGE_ROOT.trim()) {
      const envRoot = path.resolve(process.env.SLIDE_TUTOR_STORAGE_ROOT.trim());
      fs.mkdirSync(envRoot, { recursive: true });
      return envRoot;
    }
    const cfgPath = this.getStorageRootConfigPath();
    if (fs.existsSync(cfgPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { storageRoot?: string };
        if (parsed.storageRoot && parsed.storageRoot.trim()) {
          const target = path.resolve(parsed.storageRoot.trim());
          fs.mkdirSync(target, { recursive: true });
          return target;
        }
      } catch {
        // fallback below
      }
    }
    const autoRoot = detectDefaultStorageRoot(this.dataDir);
    try {
      fs.writeFileSync(cfgPath, JSON.stringify({ storageRoot: autoRoot }, null, 2), 'utf8');
    } catch {
      // best-effort
    }
    return autoRoot;
  }

  setStorageRoot(newRoot: string): string {
    const resolved = path.resolve(newRoot);
    const lower = resolved.toLowerCase();
    // Prevent accidentally nesting storageRoot inside an existing .cache / courses / 热词库 subfolder
    const nestedMarkers = [
      `${path.sep}.cache${path.sep}`,
      `${path.sep}courses${path.sep}`,
      `${path.sep}${GLOSSARY_DIR_NAME.toLowerCase()}`,
    ];
    if (
      nestedMarkers.some((m) => lower.includes(m)) ||
      lower.endsWith(`${path.sep}.cache`) ||
      lower.endsWith(`${path.sep}courses`)
    ) {
      throw new Error('不能选择热词库或 .cache / courses 内部子目录作为数据总库根目录，请选择顶层目录（如 D:\\SlideTutorData）。');
    }
    fs.mkdirSync(resolved, { recursive: true });
    this._storageRoot = resolved;
    this.ensureRootDirs();
    this.migrateLegacyRootLayout();
    fs.writeFileSync(
      this.getStorageRootConfigPath(),
      JSON.stringify({ storageRoot: resolved }, null, 2),
      'utf8'
    );
    return resolved;
  }

  private ensureRootDirs(): void {
    for (const dir of [
      this._storageRoot,
      this.glossariesDir,
      this.cacheRootDir,
      this.coursesDir,
      this.capturesDir,
      this.sharedIndexDir,
      this.sharedPdfCacheDir,
      this.sharedHighlightsDir,
    ]) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  /**
   * Seamless one-time migration from legacy flat layout:
   *   <root>/courses/<slug>_<hash>/glossary.json  -->  <root>/热词库/<slug>.md
   *   <root>/{courses,captures,shared-*}          -->  <root>/.cache/{...}
   */
  private migrateLegacyRootLayout(): void {
    const legacyFolders: Array<{ legacy: string; target: string }> = [
      { legacy: path.join(this._storageRoot, 'courses'), target: this.coursesDir },
      { legacy: path.join(this._storageRoot, 'captures'), target: this.capturesDir },
      { legacy: path.join(this._storageRoot, 'shared-index'), target: this.sharedIndexDir },
      { legacy: path.join(this._storageRoot, 'shared-pdf-cache'), target: this.sharedPdfCacheDir },
      { legacy: path.join(this._storageRoot, 'shared-highlights'), target: this.sharedHighlightsDir },
    ];

    for (const pair of legacyFolders) {
      if (fs.existsSync(pair.legacy)) {
        try {
          moveEntrySafe(pair.legacy, pair.target);
        } catch {
          // best-effort
        }
      }
    }

    // Migrate each course's legacy glossary.json into 热词库/<cleanName>.md
    let migratedAny = false;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(this.coursesDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const d of entries) {
      if (!d.isDirectory()) continue;
      const libId = d.name;
      const dirPath = path.join(this.coursesDir, libId);
      const legacyJsonPath = path.join(dirPath, 'glossary.json');
      const meta = this.readCourseMetaByLibId(libId);

      // Ensure every existing course has a clean glossaryFileName assigned
      let metaDirty = false;
      if (!meta.glossaryFileName) {
        const baseSlug = buildCourseFolderSlug(meta.workspacePath || libId).slug;
        meta.glossaryFileName = this.allocateGlossaryFileName(baseSlug, libId);
        metaDirty = true;
      }

      if (fs.existsSync(legacyJsonPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(legacyJsonPath, 'utf8'));
          const terms = Array.isArray(parsed) ? deduplicateGlossary(parsed as GlossaryEntry[]) : [];
          const mdPath = path.join(this.glossariesDir, meta.glossaryFileName);
          if (!fs.existsSync(mdPath) && terms.length > 0) {
            const md = serializeGlossaryMarkdown(terms, {
              courseName: meta.courseName || libId,
              workspacePath: meta.workspacePath || '',
              presetId: meta.presetId,
              updatedAt: meta.updatedAt || Date.now(),
            });
            fs.writeFileSync(mdPath, md, 'utf8');
            migratedAny = true;
          }
          // Preserve a silent backup inside .cache so nothing is ever lost
          const bakPath = path.join(dirPath, 'glossary.json.bak');
          if (!fs.existsSync(bakPath)) {
            fs.renameSync(legacyJsonPath, bakPath);
          } else {
            fs.rmSync(legacyJsonPath, { force: true });
          }
        } catch {
          // leave untouched on parse error
        }
      }

      if (metaDirty) {
        this.writeCourseMetaByLibId(libId, meta);
      }
    }

    const indexPath = path.join(this.glossariesDir, GLOSSARY_INDEX_FILENAME);
    if (migratedAny || !fs.existsSync(indexPath)) {
      this.rebuildGlossaryIndexMarkdown();
    }
  }

  private allocateGlossaryFileName(baseSlug: string, ownLibId: string): string {
    const cleanBase = sanitizeSegment(baseSlug).slice(0, 40) || 'course';
    const taken = new Set<string>([GLOSSARY_INDEX_FILENAME.toLowerCase()]);

    // Collect filenames claimed by other courses in course.json
    try {
      for (const d of fs.readdirSync(this.coursesDir, { withFileTypes: true })) {
        if (!d.isDirectory() || d.name === ownLibId) continue;
        const metaPath = path.join(this.coursesDir, d.name, 'course.json');
        if (!fs.existsSync(metaPath)) continue;
        try {
          const other = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as CourseMetaFile;
          if (other.glossaryFileName) {
            taken.add(other.glossaryFileName.toLowerCase());
          }
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }

    let candidate = `${cleanBase}.md`;
    let idx = 2;
    while (taken.has(candidate.toLowerCase())) {
      candidate = `${cleanBase}_${idx}.md`;
      idx++;
    }
    return candidate;
  }

  private resolveSafeLibDir(libId: string): string {
    const safeName = path.basename(libId);
    if (!safeName || safeName !== libId || safeName === '.' || safeName === '..') {
      throw new Error(`Invalid course library ID: ${libId}`);
    }
    const dir = path.join(this.coursesDir, safeName);
    if (!fs.existsSync(dir)) {
      throw new Error(`Course library not found: ${libId}`);
    }
    return dir;
  }

  private readCourseMetaByLibId(libId: string): CourseMetaFile {
    const dir = path.join(this.coursesDir, path.basename(libId));
    const metaPath = path.join(dir, 'course.json');
    try {
      return JSON.parse(fs.readFileSync(metaPath, 'utf8')) as CourseMetaFile;
    } catch {
      return {
        workspacePath: '',
        courseName: libId,
        onboardingDismissed: false,
        readingState: null,
        updatedAt: Date.now(),
      };
    }
  }

  private writeCourseMetaByLibId(libId: string, meta: CourseMetaFile): void {
    const dir = path.join(this.coursesDir, path.basename(libId));
    fs.mkdirSync(dir, { recursive: true });
    meta.updatedAt = Date.now();
    fs.writeFileSync(path.join(dir, 'course.json'), JSON.stringify(meta, null, 2), 'utf8');
  }

  private ensureGlossaryFileNameForLib(libId: string): { fileName: string; meta: CourseMetaFile } {
    const meta = this.readCourseMetaByLibId(libId);
    if (meta.glossaryFileName) {
      return { fileName: meta.glossaryFileName, meta };
    }
    const baseSlug = buildCourseFolderSlug(meta.workspacePath || libId).slug;
    meta.glossaryFileName = this.allocateGlossaryFileName(baseSlug, libId);
    this.writeCourseMetaByLibId(libId, meta);
    return { fileName: meta.glossaryFileName, meta };
  }

  /**
   * Resolves (and creates on demand) the per-course internal cache directory:
   *   D:\SlideTutorData\.cache\courses\<readable_name>_<wsHash>\
   */
  getCourseLibraryDir(workspacePath: string): string {
    const wsHash = computeWorkspaceHash(workspacePath);
    const suffix = `_${wsHash}`;

    // Reuse existing library directory matching this workspace hash
    try {
      const existing = fs
        .readdirSync(this.coursesDir, { withFileTypes: true })
        .find((d) => d.isDirectory() && d.name.endsWith(suffix));
      if (existing) {
        return path.join(this.coursesDir, existing.name);
      }
    } catch {
      // ignore
    }

    const { slug, courseName } = buildCourseFolderSlug(workspacePath);
    const libId = `${slug}${suffix}`;
    const libDir = path.join(this.coursesDir, libId);
    fs.mkdirSync(libDir, { recursive: true });
    fs.mkdirSync(path.join(libDir, 'index'), { recursive: true });
    fs.mkdirSync(path.join(libDir, 'pdf-cache'), { recursive: true });
    fs.mkdirSync(path.join(libDir, 'highlights'), { recursive: true });

    const metaPath = path.join(libDir, 'course.json');
    const glossaryFileName = this.allocateGlossaryFileName(slug, libId);
    if (!fs.existsSync(metaPath)) {
      const legacyPref = this.readLegacyWorkspacePref(wsHash);
      const legacyReading = this.readLegacyReadingState(wsHash);
      const meta: CourseMetaFile = {
        workspacePath: path.resolve(workspacePath),
        courseName,
        presetId: legacyPref.presetId,
        glossaryFileName,
        onboardingDismissed: legacyPref.onboardingDismissed,
        readingState: legacyReading,
        updatedAt: Date.now(),
      };
      fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');
    }

    // One-time seamless migration of legacy C-drive glossary if present
    const legacyGlossary = path.join(this.dataDir, 'glossaries', `${wsHash}.json`);
    const mdDst = path.join(this.glossariesDir, glossaryFileName);
    if (!fs.existsSync(mdDst) && fs.existsSync(legacyGlossary)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(legacyGlossary, 'utf8'));
        const terms = Array.isArray(parsed) ? deduplicateGlossary(parsed as GlossaryEntry[]) : [];
        if (terms.length > 0) {
          fs.writeFileSync(
            mdDst,
            serializeGlossaryMarkdown(terms, {
              courseName,
              workspacePath: path.resolve(workspacePath),
            }),
            'utf8'
          );
          this.rebuildGlossaryIndexMarkdown();
        }
      } catch {
        // best-effort
      }
    }

    return libDir;
  }

  getCourseLibId(workspacePath: string): string {
    return path.basename(this.getCourseLibraryDir(workspacePath));
  }

  private readLegacyWorkspacePref(wsHash: string): {
    presetId?: string;
    onboardingDismissed: boolean;
  } {
    const p = path.join(this.dataDir, 'workspace-prefs.json');
    if (!fs.existsSync(p)) return { onboardingDismissed: false };
    try {
      const all = JSON.parse(fs.readFileSync(p, 'utf8')) as Record<
        string,
        { presetId?: string; onboardingDismissed?: boolean }
      >;
      const entry = all[wsHash] || {};
      return {
        presetId: entry.presetId,
        onboardingDismissed: Boolean(entry.onboardingDismissed),
      };
    } catch {
      return { onboardingDismissed: false };
    }
  }

  private readLegacyReadingState(wsHash: string): ReadingState | null {
    const p = path.join(this.dataDir, 'index', `reading_${wsHash}.json`);
    if (!fs.existsSync(p)) return null;
    try {
      return JSON.parse(fs.readFileSync(p, 'utf8')) as ReadingState;
    } catch {
      return null;
    }
  }

  private readCourseMeta(workspacePath: string): CourseMetaFile {
    const libId = this.getCourseLibId(workspacePath);
    return this.readCourseMetaByLibId(libId);
  }

  private writeCourseMeta(workspacePath: string, meta: CourseMetaFile): void {
    const libId = this.getCourseLibId(workspacePath);
    this.writeCourseMetaByLibId(libId, meta);
  }

  // --- Text index cache (stored in .cache/courses/<libId>/index) ---
  getIndexCachePath(fileHash: string, workspacePath?: string): string {
    if (workspacePath) {
      const dir = path.join(this.getCourseLibraryDir(workspacePath), 'index');
      fs.mkdirSync(dir, { recursive: true });
      return path.join(dir, `${fileHash}.json`);
    }
    return path.join(this.sharedIndexDir, `${fileHash}.json`);
  }

  /**
   * Ultra-fast O(1) header peek for cached pageCount without JSON.parse()-ing
   * multi-hundred-KB page text arrays on every startup file listing.
   */
  readCachedPageCount(fileHash: string, workspacePath?: string): number | undefined {
    const primary = this.getIndexCachePath(fileHash, workspacePath);
    if (!fs.existsSync(primary)) return undefined;
    try {
      const buf = Buffer.alloc(512);
      const fd = fs.openSync(primary, 'r');
      let bytesRead = 0;
      try {
        bytesRead = fs.readSync(fd, buf, 0, 512, 0);
      } finally {
        fs.closeSync(fd);
      }
      const head = buf.subarray(0, bytesRead).toString('utf8');
      const m = /"pageCount"\s*:\s*(\d+)/.exec(head);
      if (m) {
        const n = parseInt(m[1], 10);
        return Number.isFinite(n) && n > 0 ? n : undefined;
      }
    } catch {
      // ignore
    }
    return undefined;
  }

  readFileIndex(fileHash: string, workspacePath?: string): FileTextIndex | null {
    const primary = this.getIndexCachePath(fileHash, workspacePath);
    if (fs.existsSync(primary)) {
      try {
        return JSON.parse(fs.readFileSync(primary, 'utf8')) as FileTextIndex;
      } catch {
        return null;
      }
    }
    const legacy = path.join(this.dataDir, 'index', `${fileHash}.json`);
    if (fs.existsSync(legacy)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(legacy, 'utf8')) as FileTextIndex;
        fs.writeFileSync(primary, JSON.stringify(parsed), 'utf8');
        return parsed;
      } catch {
        return null;
      }
    }
    return null;
  }

  writeFileIndex(index: FileTextIndex, workspacePath?: string): void {
    const p = this.getIndexCachePath(index.fileHash, workspacePath);
    fs.writeFileSync(p, JSON.stringify(index), 'utf8');
  }

  // --- PDF conversion cache (stored in .cache/courses/<libId>/pdf-cache) ---
  getCachedPdfPath(fileHash: string, workspacePath?: string): string {
    if (workspacePath) {
      const dir = path.join(this.getCourseLibraryDir(workspacePath), 'pdf-cache');
      fs.mkdirSync(dir, { recursive: true });
      return path.join(dir, `${fileHash}.pdf`);
    }
    return path.join(this.sharedPdfCacheDir, `${fileHash}.pdf`);
  }

  // --- Multimodal capture storage (stored under .cache/captures) ---
  saveCapture(input: {
    workspacePath: string;
    relativePath: string;
    absolutePath: string;
    fileHash: string;
    page: number;
    kind: 'selection' | 'region' | 'page';
    selectedText?: string;
    rect?: NormalizedRect;
    cropPngBase64?: string;
    fullPagePngBase64?: string;
  }): CaptureRecord {
    const captureId = `cap_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;

    let cropImagePath: string | undefined;
    if (input.cropPngBase64) {
      cropImagePath = path.join(this.capturesDir, `${captureId}_crop.png`);
      fs.writeFileSync(cropImagePath, Buffer.from(stripDataUrl(input.cropPngBase64), 'base64'));
    }

    let fullPageImagePath: string | undefined;
    if (input.fullPagePngBase64) {
      fullPageImagePath = path.join(this.capturesDir, `${captureId}_page.png`);
      fs.writeFileSync(
        fullPageImagePath,
        Buffer.from(stripDataUrl(input.fullPagePngBase64), 'base64')
      );
    }

    const record: CaptureRecord = {
      captureId,
      workspacePath: input.workspacePath,
      relativePath: input.relativePath,
      absolutePath: input.absolutePath,
      fileHash: input.fileHash,
      page: input.page,
      kind: input.kind,
      selectedText: input.selectedText,
      rect: input.rect,
      cropImagePath,
      fullPageImagePath,
      createdAt: Date.now(),
    };

    fs.writeFileSync(
      path.join(this.capturesDir, `${captureId}.json`),
      JSON.stringify(record, null, 2),
      'utf8'
    );

    this.pruneOldCaptures(50);
    return record;
  }

  getCapture(captureId: string): CaptureRecord | null {
    const safeId = captureId.replace(/[^a-zA-Z0-9_-]/g, '');
    const metaPath = path.join(this.capturesDir, `${safeId}.json`);
    if (!fs.existsSync(metaPath)) return null;
    try {
      return JSON.parse(fs.readFileSync(metaPath, 'utf8')) as CaptureRecord;
    } catch {
      return null;
    }
  }

  private pruneOldCaptures(maxRecords: number): void {
    try {
      const jsonFiles = fs
        .readdirSync(this.capturesDir)
        .filter((f) => f.endsWith('.json'))
        .map((f) => {
          const full = path.join(this.capturesDir, f);
          return { name: f, full, mtime: fs.statSync(full).mtimeMs };
        })
        .sort((a, b) => b.mtime - a.mtime);

      for (const stale of jsonFiles.slice(maxRecords)) {
        const base = stale.name.replace(/\.json$/, '');
        for (const suffix of ['.json', '_crop.png', '_page.png']) {
          const target = path.join(this.capturesDir, `${base}${suffix}`);
          if (fs.existsSync(target)) {
            fs.rmSync(target, { force: true });
          }
        }
      }
    } catch {
      // Best-effort cleanup
    }
  }

  // --- Highlights storage (per course library + per fileHash) ---
  getHighlightsPath(fileHash: string, workspacePath?: string): string {
    if (workspacePath) {
      const dir = path.join(this.getCourseLibraryDir(workspacePath), 'highlights');
      fs.mkdirSync(dir, { recursive: true });
      return path.join(dir, `${fileHash}.json`);
    }
    return path.join(this.sharedHighlightsDir, `${fileHash}.json`);
  }

  getHighlights(fileHash: string, workspacePath?: string): SlideHighlight[] {
    const primary = this.getHighlightsPath(fileHash, workspacePath);
    if (fs.existsSync(primary)) {
      try {
        return JSON.parse(fs.readFileSync(primary, 'utf8')) as SlideHighlight[];
      } catch {
        return [];
      }
    }
    const legacy = path.join(this.dataDir, 'highlights', `${fileHash}.json`);
    if (fs.existsSync(legacy)) {
      try {
        const items = JSON.parse(fs.readFileSync(legacy, 'utf8')) as SlideHighlight[];
        fs.writeFileSync(primary, JSON.stringify(items, null, 2), 'utf8');
        return items;
      } catch {
        return [];
      }
    }
    return [];
  }

  saveHighlights(fileHash: string, items: SlideHighlight[], workspacePath?: string): void {
    const p = this.getHighlightsPath(fileHash, workspacePath);
    fs.writeFileSync(p, JSON.stringify(items, null, 2), 'utf8');
  }

  addHighlight(input: {
    fileHash: string;
    relativePath: string;
    page: number;
    color: HighlightColor;
    text: string;
    rects: NormalizedRect[];
    workspacePath?: string;
  }): SlideHighlight {
    const existing = this.getHighlights(input.fileHash, input.workspacePath);
    const item: SlideHighlight = {
      id: `hl_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      fileHash: input.fileHash,
      relativePath: input.relativePath,
      page: input.page,
      color: input.color,
      text: input.text,
      rects: input.rects,
      createdAt: Date.now(),
    };
    existing.push(item);
    this.saveHighlights(input.fileHash, existing, input.workspacePath);
    return item;
  }

  updateHighlightColor(
    fileHash: string,
    id: string,
    color: HighlightColor,
    workspacePath?: string
  ): SlideHighlight | null {
    const existing = this.getHighlights(fileHash, workspacePath);
    const target = existing.find((h) => h.id === id);
    if (!target) return null;
    target.color = color;
    this.saveHighlights(fileHash, existing, workspacePath);
    return target;
  }

  deleteHighlight(fileHash: string, id: string, workspacePath?: string): boolean {
    const existing = this.getHighlights(fileHash, workspacePath);
    const next = existing.filter((h) => h.id !== id);
    if (next.length === existing.length) return false;
    this.saveHighlights(fileHash, next, workspacePath);
    return true;
  }

  // --- Human-Readable Markdown Glossary Storage (D:\SlideTutorData\热词库\<课程名>.md) ---

  getGlossarySourceLibId(workspacePath: string): string | null {
    const meta = this.readCourseMeta(workspacePath);
    const src = meta.glossarySourceLibId;
    if (!src) return null;
    const ownId = this.getCourseLibId(workspacePath);
    if (src === ownId) return null;
    const targetDir = path.join(this.coursesDir, src);
    return fs.existsSync(targetDir) ? src : null;
  }

  setGlossarySource(
    workspacePath: string,
    sourceLibId: string | null,
    alsoCopyPreset = false
  ): { glossarySourceLibId: string | null; presetId?: string } {
    const ownId = this.getCourseLibId(workspacePath);
    const meta = this.readCourseMeta(workspacePath);

    if (!sourceLibId || sourceLibId === ownId) {
      meta.glossarySourceLibId = null;
      this.writeCourseMeta(workspacePath, meta);
      this.rebuildGlossaryIndexMarkdown();
      return { glossarySourceLibId: null, presetId: meta.presetId };
    }

    const targetDir = this.resolveSafeLibDir(sourceLibId);

    // Resolve single-hop chain so we point directly at the canonical glossary library
    let canonicalId = sourceLibId;
    let targetPresetId: string | undefined;
    try {
      const targetMeta = JSON.parse(
        fs.readFileSync(path.join(targetDir, 'course.json'), 'utf8')
      ) as CourseMetaFile;
      targetPresetId = targetMeta.presetId;
      if (
        targetMeta.glossarySourceLibId &&
        targetMeta.glossarySourceLibId !== ownId &&
        fs.existsSync(path.join(this.coursesDir, targetMeta.glossarySourceLibId))
      ) {
        canonicalId = targetMeta.glossarySourceLibId;
      }
    } catch {
      // ignore
    }

    meta.glossarySourceLibId = canonicalId;
    meta.onboardingDismissed = true;
    if (alsoCopyPreset && targetPresetId) {
      meta.presetId = targetPresetId;
    }
    this.writeCourseMeta(workspacePath, meta);
    this.rebuildGlossaryIndexMarkdown();
    return { glossarySourceLibId: canonicalId, presetId: meta.presetId };
  }

  getGlossaryFilePathByLibId(libId: string): string {
    const { fileName } = this.ensureGlossaryFileNameForLib(libId);
    return path.join(this.glossariesDir, fileName);
  }

  getGlossaryByLibId(libId: string): GlossaryEntry[] {
    const meta = this.readCourseMetaByLibId(libId);
    const effectiveLibId =
      meta.glossarySourceLibId && fs.existsSync(path.join(this.coursesDir, meta.glossarySourceLibId))
        ? meta.glossarySourceLibId
        : libId;

    const mdPath = this.getGlossaryFilePathByLibId(effectiveLibId);
    if (fs.existsSync(mdPath)) {
      try {
        return parseGlossaryMarkdown(fs.readFileSync(mdPath, 'utf8'));
      } catch {
        return [];
      }
    }

    // Fallback to legacy JSON if somehow still present
    const legacyJson = path.join(this.coursesDir, effectiveLibId, 'glossary.json');
    if (fs.existsSync(legacyJson)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(legacyJson, 'utf8'));
        return Array.isArray(parsed) ? deduplicateGlossary(parsed as GlossaryEntry[]) : [];
      } catch {
        return [];
      }
    }
    return [];
  }

  saveGlossaryByLibId(libId: string, entries: GlossaryEntry[]): GlossaryEntry[] {
    const meta = this.readCourseMetaByLibId(libId);
    const effectiveLibId =
      meta.glossarySourceLibId && fs.existsSync(path.join(this.coursesDir, meta.glossarySourceLibId))
        ? meta.glossarySourceLibId
        : libId;

    const { fileName, meta: targetMeta } = this.ensureGlossaryFileNameForLib(effectiveLibId);
    const normalized = deduplicateGlossary(entries);
    const mdPath = path.join(this.glossariesDir, fileName);
    const now = Date.now();

    const mdContent = serializeGlossaryMarkdown(normalized, {
      courseName: targetMeta.courseName || effectiveLibId,
      workspacePath: targetMeta.workspacePath || '',
      presetId: targetMeta.presetId,
      updatedAt: now,
    });

    fs.mkdirSync(this.glossariesDir, { recursive: true });
    fs.writeFileSync(mdPath, mdContent, 'utf8');
    targetMeta.updatedAt = now;
    this.writeCourseMetaByLibId(effectiveLibId, targetMeta);
    this.rebuildGlossaryIndexMarkdown();
    return normalized;
  }

  deleteGlossaryByLibId(libId: string): boolean {
    this.resolveSafeLibDir(libId);
    const { fileName, meta } = this.ensureGlossaryFileNameForLib(libId);
    const mdPath = path.join(this.glossariesDir, fileName);
    let removed = false;
    if (fs.existsSync(mdPath)) {
      fs.rmSync(mdPath, { force: true });
      removed = true;
    }
    meta.glossaryGenMeta = null;
    this.writeCourseMetaByLibId(libId, meta);
    this.rebuildGlossaryIndexMarkdown();
    return removed;
  }

  mergeGlossaryFromLib(
    workspacePath: string,
    sourceLibId: string
  ): { added: number; total: number; glossary: GlossaryEntry[] } {
    this.resolveSafeLibDir(sourceLibId);
    const incoming = this.getGlossaryByLibId(sourceLibId);
    const current = this.getGlossary(workspacePath);
    const existingKeys = new Set(current.map((e) => e.term.trim().toLowerCase()));
    let added = 0;
    for (const item of incoming) {
      if (!existingKeys.has(item.term.trim().toLowerCase())) {
        added++;
      }
    }
    const merged = this.upsertGlossaryTerms(workspacePath, incoming);
    return { added, total: merged.length, glossary: merged };
  }

  /**
   * Lists ALL course libraries across the storage root (including current & shared courses)
   * for the full-disk Glossary Manager overview.
   */
  listAllCourseLibraries(currentWorkspacePath: string): CourseLibrarySummary[] {
    const ownId = this.getCourseLibId(currentWorkspacePath);
    const curNorm = path.resolve(currentWorkspacePath).toLowerCase();
    const curParent = path.dirname(curNorm);

    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(this.coursesDir, { withFileTypes: true });
    } catch {
      return [];
    }

    // First pass: load all metadata so shared-source names resolve cleanly
    const metaById = new Map<string, CourseMetaFile>();
    for (const d of entries) {
      if (!d.isDirectory()) continue;
      const metaPath = path.join(this.coursesDir, d.name, 'course.json');
      if (!fs.existsSync(metaPath)) continue;
      try {
        metaById.set(d.name, JSON.parse(fs.readFileSync(metaPath, 'utf8')) as CourseMetaFile);
      } catch {
        // skip
      }
    }

    const results: CourseLibrarySummary[] = [];

    for (const [libId, meta] of metaById.entries()) {
      const isCurrent = libId === ownId;
      const sharedLibId =
        meta.glossarySourceLibId && metaById.has(meta.glossarySourceLibId)
          ? meta.glossarySourceLibId
          : null;
      const effectiveLibId = sharedLibId || libId;
      const { fileName } = this.ensureGlossaryFileNameForLib(effectiveLibId);
      const mdPath = path.join(this.glossariesDir, fileName);
      const fileExists = fs.existsSync(mdPath);
      const terms = fileExists ? this.getGlossaryByLibId(effectiveLibId) : [];

      let updatedAt = meta.updatedAt || 0;
      if (fileExists) {
        try {
          updatedAt = Math.max(updatedAt, fs.statSync(mdPath).mtimeMs);
        } catch {
          // ignore
        }
      }

      const otherNorm = path.resolve(meta.workspacePath || '').toLowerCase();
      const otherParent = path.dirname(otherNorm);
      const isSibling =
        !isCurrent && Boolean(curParent && otherParent && curParent === otherParent);
      const isParentOrChild =
        !isCurrent &&
        Boolean(
          otherNorm &&
            (otherNorm.startsWith(curNorm + path.sep) || curNorm.startsWith(otherNorm + path.sep))
        );

      const sharedFromCourseName = sharedLibId
        ? metaById.get(sharedLibId)?.courseName || sharedLibId
        : null;

      results.push({
        libId,
        courseName: meta.courseName || libId,
        workspacePath: meta.workspacePath || '',
        presetId: meta.presetId,
        glossaryCount: terms.length,
        glossaryFileName: fileName,
        glossaryFilePath: mdPath,
        glossaryFileExists: fileExists,
        glossarySourceLibId: sharedLibId,
        sharedFromCourseName,
        updatedAt,
        isCurrent,
        isSiblingOrParent: isSibling || isParentOrChild,
      });
    }

    results.sort((a, b) => {
      if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
      if (a.isSiblingOrParent !== b.isSiblingOrParent) return a.isSiblingOrParent ? -1 : 1;
      if (b.glossaryCount !== a.glossaryCount) return b.glossaryCount - a.glossaryCount;
      return b.updatedAt - a.updatedAt;
    });

    return results;
  }

  /**
   * Lists shareable target libraries (excluding current workspace & forwarding-only libraries).
   */
  listCourseLibraries(currentWorkspacePath: string): CourseLibrarySummary[] {
    return this.listAllCourseLibraries(currentWorkspacePath).filter(
      (lib) => !lib.isCurrent && !lib.glossarySourceLibId
    );
  }

  getGlossaryFilePath(workspacePath: string): string {
    const sharedLibId = this.getGlossarySourceLibId(workspacePath);
    const targetLibId = sharedLibId || this.getCourseLibId(workspacePath);
    return this.getGlossaryFilePathByLibId(targetLibId);
  }

  getGlossary(workspacePath: string): GlossaryEntry[] {
    const targetLibId =
      this.getGlossarySourceLibId(workspacePath) || this.getCourseLibId(workspacePath);
    return this.getGlossaryByLibId(targetLibId);
  }

  saveGlossary(workspacePath: string, entries: GlossaryEntry[]): GlossaryEntry[] {
    const targetLibId =
      this.getGlossarySourceLibId(workspacePath) || this.getCourseLibId(workspacePath);
    return this.saveGlossaryByLibId(targetLibId, entries);
  }

  upsertGlossaryTerms(workspacePath: string, incoming: GlossaryEntry[]): GlossaryEntry[] {
    const current = this.getGlossary(workspacePath);
    const map = new Map<string, GlossaryEntry>();
    for (const item of current) {
      map.set(item.term.trim().toLowerCase(), item);
    }
    for (const item of incoming) {
      const cleanTerm = item.term.trim();
      const cleanTrans = item.translation.trim();
      if (!cleanTerm || !cleanTrans) continue;
      map.set(cleanTerm.toLowerCase(), {
        term: cleanTerm,
        translation: cleanTrans,
        note: item.note?.trim() || undefined,
        firstSeenPage: item.firstSeenPage?.trim() || undefined,
      });
    }
    return this.saveGlossary(workspacePath, Array.from(map.values()));
  }

  /**
   * Auto-generates D:\SlideTutorData\热词库\_总览索引.md so opening the folder
   * gives an instant overview table of every course glossary.
   */
  rebuildGlossaryIndexMarkdown(): string {
    const indexPath = path.join(this.glossariesDir, GLOSSARY_INDEX_FILENAME);
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(this.coursesDir, { withFileTypes: true });
    } catch {
      return indexPath;
    }

    const metaById = new Map<string, CourseMetaFile>();
    for (const d of entries) {
      if (!d.isDirectory()) continue;
      const metaPath = path.join(this.coursesDir, d.name, 'course.json');
      if (!fs.existsSync(metaPath)) continue;
      try {
        metaById.set(d.name, JSON.parse(fs.readFileSync(metaPath, 'utf8')) as CourseMetaFile);
      } catch {
        // skip
      }
    }

    const rows: Array<{
      courseName: string;
      count: number;
      relation: string;
      fileName: string;
      fileExists: boolean;
      workspacePath: string;
      updatedAt: number;
    }> = [];

    for (const [libId, meta] of metaById.entries()) {
      const sharedLibId =
        meta.glossarySourceLibId && metaById.has(meta.glossarySourceLibId)
          ? meta.glossarySourceLibId
          : null;
      const effectiveLibId = sharedLibId || libId;
      const effectiveMeta = metaById.get(effectiveLibId) || meta;
      const fileName = effectiveMeta.glossaryFileName || `${buildCourseFolderSlug(effectiveMeta.workspacePath || effectiveLibId).slug}.md`;
      const mdPath = path.join(this.glossariesDir, fileName);
      const fileExists = fs.existsSync(mdPath);
      const count = fileExists ? this.getGlossaryByLibId(effectiveLibId).length : 0;

      // Only list courses that have an actual glossary file or explicitly share one
      if (!fileExists && !sharedLibId) continue;

      let updatedAt = meta.updatedAt || Date.now();
      if (fileExists) {
        try {
          updatedAt = Math.max(updatedAt, fs.statSync(mdPath).mtimeMs);
        } catch {
          // ignore
        }
      }

      rows.push({
        courseName: meta.courseName || libId,
        count,
        relation: sharedLibId
          ? `共用「${metaById.get(sharedLibId)?.courseName || sharedLibId}」`
          : '独立词库',
        fileName,
        fileExists,
        workspacePath: meta.workspacePath || '',
        updatedAt,
      });
    }

    rows.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return b.updatedAt - a.updatedAt;
    });

    const lines: string[] = [
      '# 课件学习助手 · 热词库总览索引',
      '',
      `> 热词库目录：\`${this.glossariesDir}\` · 已收录 **${rows.length}** 门课程 · 更新于 ${formatLocalTimestamp(Date.now())}`,
      '> 所有机器缓存（PDF 转换、文本索引、截图）已自动收纳至 `.cache/` 目录，本文件夹仅保留人类可读的 Markdown 词库。',
      '',
    ];

    if (rows.length === 0) {
      lines.push('_当前尚未生成任何课程热词库。在插件工具栏点击「✦ 生成热词库」即可自动创建。_');
    } else {
      lines.push('| 课程名称 | 词条数 | 词库关系 | 词库文件 | 更新时间 | 对应课件目录 |');
      lines.push('| --- | ---: | --- | --- | --- | --- |');
      for (const r of rows) {
        const fileCell = r.fileExists
          ? `[${escapeMdCell(r.fileName)}](./${encodeURIComponent(r.fileName)})`
          : `（待生成）`;
        lines.push(
          `| ${escapeMdCell(r.courseName)} | ${r.count} | ${escapeMdCell(r.relation)} | ${fileCell} | ${formatLocalTimestamp(r.updatedAt)} | \`${escapeMdCell(r.workspacePath)}\` |`
        );
      }
    }

    lines.push('');
    try {
      fs.mkdirSync(this.glossariesDir, { recursive: true });
      fs.writeFileSync(indexPath, lines.join('\n'), 'utf8');
    } catch {
      // best-effort
    }
    return indexPath;
  }

  /**
   * Security guard for app_reveal_in_explorer: only permits opening paths under
   * storageRoot or plugin dataDir.
   */
  isAllowedRevealPath(targetPath: string): boolean {
    const resolved = path.resolve(targetPath).toLowerCase();
    const roots = [this._storageRoot, this.dataDir].map((r) => path.resolve(r).toLowerCase());
    return roots.some((root) => resolved === root || resolved.startsWith(root + path.sep));
  }

  // --- Recent course workspaces persistence ---
  private getWorkspacesFilePath(): string {
    return path.join(this.dataDir, 'recent-workspaces.json');
  }

  getRecentWorkspaces(): string[] {
    const p = this.getWorkspacesFilePath();
    if (!fs.existsSync(p)) return [];
    try {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((x): x is string => typeof x === 'string' && fs.existsSync(x));
    } catch {
      return [];
    }
  }

  getLastWorkspace(): string | undefined {
    const list = this.getRecentWorkspaces();
    return list[0];
  }

  rememberWorkspace(workspacePath: string): string[] {
    const resolved = path.resolve(workspacePath);
    if (!fs.existsSync(resolved)) return this.getRecentWorkspaces();
    this.getCourseLibraryDir(resolved);
    const norm = resolved.toLowerCase();
    const current = this.getRecentWorkspaces().filter((x) => path.resolve(x).toLowerCase() !== norm);
    const next = [resolved, ...current].slice(0, 8);
    fs.writeFileSync(this.getWorkspacesFilePath(), JSON.stringify(next, null, 2), 'utf8');
    return next;
  }

  removeRecentWorkspace(workspacePath: string): string[] {
    const norm = path.resolve(workspacePath).toLowerCase();
    const next = this.getRecentWorkspaces().filter((x) => path.resolve(x).toLowerCase() !== norm);
    fs.writeFileSync(this.getWorkspacesFilePath(), JSON.stringify(next, null, 2), 'utf8');
    return next;
  }

  // --- Fast LLM translation config (app-only, never exposed to Antigravity model) ---
  private getFastLlmConfigPath(): string {
    return path.join(this.dataDir, 'fast-llm.json');
  }

  getFastLlmConfig(): FastLlmConfig {
    const p = this.getFastLlmConfigPath();
    if (fs.existsSync(p)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf8')) as Partial<FastLlmConfig>;
        return {
          provider: parsed.provider || 'disabled',
          baseUrl: parsed.baseUrl || '',
          apiKey: parsed.apiKey || '',
          model: parsed.model || '',
        };
      } catch {
        // fallback below
      }
    }
    return {
      provider: 'disabled',
      baseUrl: '',
      apiKey: '',
      model: '',
    };
  }

  saveFastLlmConfig(cfg: FastLlmConfig): FastLlmConfig {
    const clean: FastLlmConfig = {
      provider: cfg.provider,
      baseUrl: (cfg.baseUrl || '').trim(),
      apiKey: (cfg.apiKey || '').trim(),
      model: (cfg.model || '').trim(),
    };
    fs.writeFileSync(this.getFastLlmConfigPath(), JSON.stringify(clean, null, 2), 'utf8');
    return clean;
  }

  // --- Per-workspace reading position (stored in course.json) ---
  getReadingState(workspacePath: string): ReadingState | null {
    return this.readCourseMeta(workspacePath).readingState || null;
  }

  saveReadingState(workspacePath: string, relativePath: string, page: number): void {
    const meta = this.readCourseMeta(workspacePath);
    meta.readingState = { relativePath, page, updatedAt: Date.now() };
    this.writeCourseMeta(workspacePath, meta);
  }

  clearReadingState(workspacePath: string): void {
    const meta = this.readCourseMeta(workspacePath);
    meta.readingState = null;
    this.writeCourseMeta(workspacePath, meta);
  }

  // --- Per-workspace subject preset & onboarding state (stored in course.json) ---
  getWorkspacePref(workspacePath: string): {
    presetId?: string;
    onboardingDismissed: boolean;
  } {
    const meta = this.readCourseMeta(workspacePath);
    return {
      presetId: meta.presetId,
      onboardingDismissed: Boolean(meta.onboardingDismissed),
    };
  }

  setWorkspacePresetId(workspacePath: string, presetId: string): void {
    const meta = this.readCourseMeta(workspacePath);
    meta.presetId = presetId;
    meta.onboardingDismissed = true;
    this.writeCourseMeta(workspacePath, meta);
  }

  dismissWorkspaceOnboarding(workspacePath: string): void {
    const meta = this.readCourseMeta(workspacePath);
    meta.onboardingDismissed = true;
    this.writeCourseMeta(workspacePath, meta);
  }

  // --- Glossary generation snapshot & 4-state status evaluation ---
  recordGlossaryGenerated(
    workspacePath: string,
    indexedFileHashes: string[],
    termCount: number,
    source: 'agent' | 'fast-llm' | 'shared'
  ): GlossaryGenerationMeta {
    const meta = this.readCourseMeta(workspacePath);
    const uniqueSorted = Array.from(new Set(indexedFileHashes)).sort();
    const genMeta: GlossaryGenerationMeta = {
      generatedAt: Date.now(),
      indexedFileHashes: uniqueSorted,
      fileCount: uniqueSorted.length,
      termCount,
      source,
    };
    meta.glossaryGenMeta = genMeta;
    meta.onboardingDismissed = true;
    this.writeCourseMeta(workspacePath, meta);
    return genMeta;
  }

  computeGlossaryStatus(
    workspacePath: string,
    currentFiles: SlideFileEntry[]
  ): GlossaryStatusInfo {
    const glossary = this.getGlossary(workspacePath);
    const termCount = glossary.length;
    const sourceLibId = this.getGlossarySourceLibId(workspacePath);
    const meta = this.readCourseMeta(workspacePath).glossaryGenMeta;

    if (sourceLibId && termCount > 0) {
      return {
        status: 'ready',
        termCount,
        changedFileCount: 0,
        changedFiles: [],
        generatedAt: meta?.generatedAt,
        source: 'shared',
      };
    }

    if (meta && termCount > 0) {
      const prevSet = new Set(meta.indexedFileHashes || []);
      const changedFiles = currentFiles
        .filter((f) => !prevSet.has(f.fileHash))
        .map((f) => f.relativePath);

      if (changedFiles.length > 0) {
        return {
          status: 'stale',
          termCount,
          changedFileCount: changedFiles.length,
          changedFiles,
          generatedAt: meta.generatedAt,
          source: meta.source,
        };
      }

      return {
        status: 'ready',
        termCount,
        changedFileCount: 0,
        changedFiles: [],
        generatedAt: meta.generatedAt,
        source: meta.source,
      };
    }

    if (termCount >= 10) {
      return {
        status: 'ready',
        termCount,
        changedFileCount: 0,
        changedFiles: [],
        source: 'manual',
      };
    }

    return {
      status: 'not_generated',
      termCount,
      changedFileCount: currentFiles.length,
      changedFiles: currentFiles.map((f) => f.relativePath),
    };
  }
}

function stripDataUrl(raw: string): string {
  const idx = raw.indexOf(',');
  return raw.startsWith('data:') && idx !== -1 ? raw.slice(idx + 1) : raw;
}

function deduplicateGlossary(entries: GlossaryEntry[]): GlossaryEntry[] {
  const map = new Map<string, GlossaryEntry>();
  for (const e of entries) {
    const term = e.term.trim();
    const translation = e.translation.trim();
    if (!term || !translation) continue;
    map.set(term.toLowerCase(), {
      term,
      translation,
      note: e.note?.trim() || undefined,
      firstSeenPage: e.firstSeenPage?.trim() || undefined,
    });
  }
  return Array.from(map.values()).sort((a, b) =>
    a.term.localeCompare(b.term, undefined, { sensitivity: 'base' })
  );
}
