import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import type { FileTextIndex, SlideFileEntry, SlidePageIndex } from '../shared/types.js';
import type { PluginStorage } from './storage.js';
import { ensurePdfForSlide } from './converter.js';

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(parseInt(num, 10)));
}

function extractParagraphsFromSlideXml(xml: string): string[] {
  const paragraphs: string[] = [];
  const pRegex = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g;
  let pMatch: RegExpExecArray | null;

  while ((pMatch = pRegex.exec(xml)) !== null) {
    const pBody = pMatch[1];
    const runs: string[] = [];
    const tRegex = /<(?:a:t|m:t)\b[^>]*>([\s\S]*?)<\/(?:a:t|m:t)>/g;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(pBody)) !== null) {
      runs.push(decodeXmlEntities(tMatch[1]));
    }
    const line = runs.join('').replace(/\s+/g, ' ').trim();
    if (line) paragraphs.push(line);
  }

  return paragraphs;
}

async function indexPptxFile(file: SlideFileEntry): Promise<FileTextIndex> {
  const data = fs.readFileSync(file.absolutePath);
  const zip = await JSZip.loadAsync(data);

  const slideEntries = Object.keys(zip.files)
    .map((name) => {
      const m = /^ppt\/slides\/slide(\d+)\.xml$/i.exec(name);
      return m ? { name, page: parseInt(m[1], 10) } : null;
    })
    .filter((x): x is { name: string; page: number } => Boolean(x))
    .sort((a, b) => a.page - b.page);

  const pages: SlidePageIndex[] = [];

  for (const slide of slideEntries) {
    const xml = await zip.file(slide.name)!.async('string');
    const paragraphs = extractParagraphsFromSlideXml(xml);

    // Resolve linked speaker notes via slide .rels first
    let notes = '';
    const relsPath = `ppt/slides/_rels/slide${slide.page}.xml.rels`;
    const relsFile = zip.file(relsPath);
    let notesZipPath: string | null = null;

    if (relsFile) {
      const relsXml = await relsFile.async('string');
      const relMatch = /Target="([^"]*notesSlides\/notesSlide\d+\.xml)"/i.exec(relsXml);
      if (relMatch) {
        const normalized = path.posix.normalize(path.posix.join('ppt/slides', relMatch[1]));
        notesZipPath = normalized;
      }
    }

    if (!notesZipPath) {
      const fallback = `ppt/notesSlides/notesSlide${slide.page}.xml`;
      if (zip.file(fallback)) notesZipPath = fallback;
    }

    if (notesZipPath && zip.file(notesZipPath)) {
      const notesXml = await zip.file(notesZipPath)!.async('string');
      const notesLines = extractParagraphsFromSlideXml(notesXml).filter(
        (l) => l !== String(slide.page)
      );
      notes = notesLines.join('\n');
    }

    pages.push({
      page: slide.page,
      title: paragraphs[0]?.slice(0, 120) || `Slide ${slide.page}`,
      text: paragraphs.join('\n'),
      notes,
    });
  }

  return {
    fileHash: file.fileHash,
    relativePath: file.relativePath,
    absolutePath: file.absolutePath,
    kind: file.kind,
    pageCount: pages.length,
    pages,
    indexedAt: Date.now(),
  };
}

import { fileURLToPath, pathToFileURL } from 'node:url';

const __indexerDir = path.dirname(fileURLToPath(import.meta.url));
let cachedPdfjs: typeof import('pdfjs-dist/legacy/build/pdf.mjs') | null = null;

async function loadNodePdfjs() {
  if (!cachedPdfjs) {
    const localPdfjs = path.join(__indexerDir, 'pdfjs', 'pdf.mjs');
    if (fs.existsSync(localPdfjs)) {
      cachedPdfjs = (await import(pathToFileURL(localPdfjs).href)) as typeof import('pdfjs-dist/legacy/build/pdf.mjs');
    } else {
      cachedPdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    }
  }
  return cachedPdfjs;
}

async function extractPdfPages(pdfPath: string): Promise<SlidePageIndex[]> {
  const pdfjs = await loadNodePdfjs();
  const bytes = new Uint8Array(fs.readFileSync(pdfPath));
  const loadingTask = pdfjs.getDocument({
    data: bytes,
    useSystemFonts: true,
    disableFontFace: true,
    isEvalSupported: false,
    verbosity: 0,
  });

  const doc = await loadingTask.promise;
  const pages: SlidePageIndex[] = [];

  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const lines: string[] = [];
      let currentLine = '';

      for (const item of tc.items) {
        if (!('str' in item)) continue;
        const str = item.str;
        currentLine += str;
        if ('hasEOL' in item && item.hasEOL) {
          const clean = currentLine.replace(/\s+/g, ' ').trim();
          if (clean) lines.push(clean);
          currentLine = '';
        } else if (str && !str.endsWith(' ')) {
          currentLine += ' ';
        }
      }
      const tail = currentLine.replace(/\s+/g, ' ').trim();
      if (tail) lines.push(tail);

      pages.push({
        page: p,
        title: lines[0]?.slice(0, 120) || `Page ${p}`,
        text: lines.join('\n'),
        notes: '',
      });
    }
  } finally {
    await doc.destroy();
  }

  return pages;
}

export async function getOrBuildFileIndex(
  file: SlideFileEntry,
  storage: PluginStorage,
  allowLegacyPptConversion = false,
  workspacePath?: string
): Promise<FileTextIndex> {
  const cached = storage.readFileIndex(file.fileHash, workspacePath);
  if (cached) return cached;

  let index: FileTextIndex;
  if (file.kind === 'pptx') {
    index = await indexPptxFile(file);
  } else if (file.kind === 'pdf') {
    const pages = await extractPdfPages(file.absolutePath);
    index = {
      fileHash: file.fileHash,
      relativePath: file.relativePath,
      absolutePath: file.absolutePath,
      kind: 'pdf',
      pageCount: pages.length,
      pages,
      indexedAt: Date.now(),
    };
  } else {
    // Legacy binary .ppt: use cached converted PDF if available (or convert when explicitly requested)
    const cachedPdf = storage.getCachedPdfPath(file.fileHash, workspacePath);
    let pdfPath: string | null = fs.existsSync(cachedPdf) ? cachedPdf : null;
    if (!pdfPath && allowLegacyPptConversion) {
      const conv = await ensurePdfForSlide(file, storage, workspacePath);
      pdfPath = conv.pdfPath;
    }
    const pages = pdfPath ? await extractPdfPages(pdfPath) : [];
    index = {
      fileHash: file.fileHash,
      relativePath: file.relativePath,
      absolutePath: file.absolutePath,
      kind: 'ppt',
      pageCount: pages.length,
      pages,
      indexedAt: Date.now(),
    };
  }

  // Only persist non-empty or non-legacy indices so .ppt gets indexed once converted
  if (index.pageCount > 0 || file.kind !== 'ppt') {
    storage.writeFileIndex(index, workspacePath);
  }
  return index;
}

export interface CourseSearchHit {
  relativePath: string;
  page: number;
  title: string;
  snippet: string;
  score: number;
}

export async function searchCourseSlides(
  files: SlideFileEntry[],
  storage: PluginStorage,
  query: string,
  maxHits = 15,
  workspacePath?: string
): Promise<CourseSearchHit[]> {
  const terms = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (terms.length === 0) return [];

  const hits: CourseSearchHit[] = [];

  for (const file of files) {
    let idx: FileTextIndex;
    try {
      idx = await getOrBuildFileIndex(file, storage, false, workspacePath);
    } catch {
      continue;
    }

    for (const page of idx.pages) {
      const combined = `${page.title}\n${page.text}\n${page.notes}`;
      const lower = combined.toLowerCase();
      let score = 0;

      for (const term of terms) {
        let pos = 0;
        let matches = 0;
        while ((pos = lower.indexOf(term, pos)) !== -1) {
          matches++;
          pos += term.length;
        }
        if (matches > 0) {
          score += matches;
          if (page.title.toLowerCase().includes(term)) score += 3;
        }
      }

      if (score > 0) {
        const firstPos = lower.indexOf(terms[0]);
        const start = Math.max(0, firstPos - 80);
        const end = Math.min(combined.length, firstPos + 220);
        const snippet = combined.slice(start, end).replace(/\s+/g, ' ').trim();
        hits.push({
          relativePath: file.relativePath,
          page: page.page,
          title: page.title,
          snippet: (start > 0 ? '…' : '') + snippet + (end < combined.length ? '…' : ''),
          score,
        });
      }
    }
  }

  hits.sort((a, b) => b.score - a.score || a.page - b.page);
  return hits.slice(0, maxHits);
}
