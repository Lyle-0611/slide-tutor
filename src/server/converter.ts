import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PreparedDocumentInfo, SlideFileEntry } from '../shared/types.js';
import type { PluginStorage } from './storage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_PDF_CHUNK_SIZE = 512 * 1024; // 512 KB binary -> ~682 KB base64 (< 1 MiB limit)

interface ConvertResult {
  pdfPath: string;
  converterUsed: 'native-pdf' | 'wps-com' | 'powerpoint-com' | 'libreoffice' | 'cache';
}

const inFlightConversions = new Map<string, Promise<ConvertResult>>();

function findConvertScriptPath(): string {
  const candidates = [
    path.join(__dirname, '..', 'scripts', 'convert-ppt.ps1'),
    path.join(__dirname, 'scripts', 'convert-ppt.ps1'),
    path.join(process.cwd(), 'scripts', 'convert-ppt.ps1'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error(`convert-ppt.ps1 not found. Searched: ${candidates.join(', ')}`);
}

function runPowerShellConvert(inputPath: string, outputPdfPath: string): Promise<ConvertResult> {
  return new Promise((resolve, reject) => {
    const scriptPath = findConvertScriptPath();
    const child = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        scriptPath,
        '-InputPath',
        inputPath,
        '-OutputPdfPath',
        outputPdfPath,
      ],
      {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );

    let stdout = '';
    let stderr = '';

    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error('PPT to PDF conversion timed out after 90 seconds.'));
    }, 90_000);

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

    child.on('close', (code) => {
      clearTimeout(timeout);
      const lines = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const lastLine = lines[lines.length - 1] || '';

      try {
        const parsed = JSON.parse(lastLine) as {
          ok: boolean;
          converter?: 'wps-com' | 'powerpoint-com' | 'libreoffice';
          error?: string;
        };
        if (parsed.ok && fs.existsSync(outputPdfPath)) {
          resolve({
            pdfPath: outputPdfPath,
            converterUsed: parsed.converter || 'wps-com',
          });
          return;
        }
        reject(new Error(parsed.error || `Conversion failed (exit ${code}): ${stderr || stdout}`));
      } catch {
        if (code === 0 && fs.existsSync(outputPdfPath)) {
          resolve({ pdfPath: outputPdfPath, converterUsed: 'wps-com' });
        } else {
          reject(
            new Error(
              `PPT conversion failed (exit ${code}). ${stderr || stdout || 'No output returned.'}`
            )
          );
        }
      }
    });
  });
}

export async function ensurePdfForSlide(
  file: SlideFileEntry,
  storage: PluginStorage,
  workspacePath?: string
): Promise<ConvertResult> {
  if (file.kind === 'pdf') {
    return { pdfPath: file.absolutePath, converterUsed: 'native-pdf' };
  }

  const cachedPath = storage.getCachedPdfPath(file.fileHash, workspacePath);
  if (fs.existsSync(cachedPath) && fs.statSync(cachedPath).size > 100) {
    return { pdfPath: cachedPath, converterUsed: 'cache' };
  }

  const existing = inFlightConversions.get(file.fileHash);
  if (existing) return existing;

  const job = runPowerShellConvert(file.absolutePath, cachedPath).finally(() => {
    inFlightConversions.delete(file.fileHash);
  });

  inFlightConversions.set(file.fileHash, job);
  return job;
}

export async function prepareDocument(
  file: SlideFileEntry,
  storage: PluginStorage,
  pageCount?: number,
  workspacePath?: string
): Promise<{ info: PreparedDocumentInfo; pdfPath: string }> {
  const { pdfPath, converterUsed } = await ensurePdfForSlide(file, storage, workspacePath);
  const stat = fs.statSync(pdfPath);
  const totalChunks = Math.max(1, Math.ceil(stat.size / DEFAULT_PDF_CHUNK_SIZE));

  return {
    pdfPath,
    info: {
      fileHash: file.fileHash,
      relativePath: file.relativePath,
      absolutePath: file.absolutePath,
      kind: file.kind,
      pdfSize: stat.size,
      chunkSize: DEFAULT_PDF_CHUNK_SIZE,
      totalChunks,
      pageCount,
      converterUsed,
    },
  };
}

export function readPdfChunkBase64(
  pdfPath: string,
  chunkIndex: number,
  chunkSize = DEFAULT_PDF_CHUNK_SIZE
): { chunkIndex: number; totalChunks: number; base64: string; byteLength: number } {
  const stat = fs.statSync(pdfPath);
  const totalChunks = Math.max(1, Math.ceil(stat.size / chunkSize));
  if (chunkIndex < 0 || chunkIndex >= totalChunks) {
    throw new Error(`Invalid chunkIndex ${chunkIndex} (totalChunks: ${totalChunks})`);
  }

  const start = chunkIndex * chunkSize;
  const length = Math.min(chunkSize, stat.size - start);
  const buffer = Buffer.alloc(length);
  const fd = fs.openSync(pdfPath, 'r');
  try {
    fs.readSync(fd, buffer, 0, length, start);
  } finally {
    fs.closeSync(fd);
  }

  return {
    chunkIndex,
    totalChunks,
    base64: buffer.toString('base64'),
    byteLength: length,
  };
}
