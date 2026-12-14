import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SlideFileEntry, SlideFileKind } from '../shared/types.js';

const IGNORED_DIRS = new Set([
  '.git',
  '.svn',
  '.hg',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.vite',
  '.venv',
  'venv',
  '__pycache__',
  '.idea',
  '.vscode',
]);

const EXT_TO_KIND: Record<string, SlideFileKind> = {
  '.pptx': 'pptx',
  '.ppt': 'ppt',
  '.pdf': 'pdf',
};

export function computeWorkspaceHash(workspacePath: string): string {
  const normalized = path.resolve(workspacePath).toLowerCase();
  return crypto.createHash('sha1').update(normalized).digest('hex').slice(0, 12);
}

export function computeFileHash(absolutePath: string, size: number, mtimeMs: number): string {
  const key = `${path.resolve(absolutePath).toLowerCase()}|${size}|${Math.floor(mtimeMs)}`;
  return crypto.createHash('sha1').update(key).digest('hex').slice(0, 16);
}

export function scanWorkspaceSlides(workspacePath: string): SlideFileEntry[] {
  const root = path.resolve(workspacePath);
  if (!fs.existsSync(root)) return [];

  const results: SlideFileEntry[] = [];

  function walk(dir: string) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const name = entry.name;
      if (name.startsWith('~$') || name.startsWith('.~')) continue;

      const fullPath = path.join(dir, name);
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(name) || name.startsWith('.')) continue;
        walk(fullPath);
      } else if (entry.isFile()) {
        const ext = path.extname(name).toLowerCase();
        const kind = EXT_TO_KIND[ext];
        if (!kind) continue;

        try {
          const stat = fs.statSync(fullPath);
          const relativePath = path.relative(root, fullPath).replace(/\\/g, '/');
          const folder = path.dirname(relativePath).replace(/\\/g, '/');
          const fileHash = computeFileHash(fullPath, stat.size, stat.mtimeMs);
          results.push({
            id: fileHash,
            name,
            relativePath,
            absolutePath: fullPath,
            folder: folder === '.' ? '' : folder,
            kind,
            size: stat.size,
            mtimeMs: stat.mtimeMs,
            fileHash,
          });
        } catch {
          // Skip unreadable files
        }
      }
    }
  }

  walk(root);

  results.sort((a, b) =>
    a.relativePath.localeCompare(b.relativePath, undefined, { numeric: true, sensitivity: 'base' })
  );

  return results;
}

export function resolveSlidePath(workspacePath: string, inputPath: string): string | null {
  const root = path.resolve(workspacePath);
  const candidates = [
    path.isAbsolute(inputPath) ? inputPath : path.resolve(root, inputPath),
    path.resolve(root, inputPath.replace(/\//g, path.sep)),
  ];

  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) {
      return c;
    }
  }

  // Fallback: match by basename or normalized relativePath inside workspace
  const targetNorm = inputPath.replace(/\\/g, '/').toLowerCase();
  const files = scanWorkspaceSlides(root);
  const exactRel = files.find((f) => f.relativePath.toLowerCase() === targetNorm);
  if (exactRel) return exactRel.absolutePath;
  const byName = files.find((f) => f.name.toLowerCase() === path.basename(targetNorm));
  return byName ? byName.absolutePath : null;
}
