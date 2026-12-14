import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

const root = process.cwd();
const version = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();
const distDir = path.join(root, 'dist');
const releaseDir = path.join(distDir, 'release');
fs.mkdirSync(releaseDir, { recursive: true });

const requiredBuilt = [
  'dist/server.mjs',
  'dist/app.html',
  'dist/pdfjs/pdf.mjs',
  'dist/pdfjs/pdf.worker.mjs',
];
for (const rel of requiredBuilt) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) {
    throw new Error(`Missing build artifact: ${rel}. Run "npm run build" first.`);
  }
}

const appHtmlSize = fs.statSync(path.join(root, 'dist/app.html')).size;
if (appHtmlSize >= 10 * 1024 * 1024) {
  throw new Error(`dist/app.html (${appHtmlSize} bytes) exceeds 10 MiB MCP App limit.`);
}

const zip = new JSZip();

function addFile(srcRel, zipPath) {
  const full = path.join(root, srcRel);
  if (!fs.existsSync(full)) {
    throw new Error(`Missing release source file: ${srcRel}`);
  }
  zip.file(zipPath, fs.readFileSync(full));
}

// Root plugin manifests & metadata
addFile('plugin/plugin.json', 'plugin.json');
addFile('plugin/mcp_config.json', 'mcp_config.json');
addFile('VERSION', 'VERSION');
addFile('LICENSE', 'LICENSE');
addFile('README.md', 'README.md');

// Compiled MCP Server, pdfjs runtime & single-file MCP App HTML
addFile('dist/server.mjs', 'dist/server.mjs');
addFile('dist/app.html', 'dist/app.html');
addFile('dist/pdfjs/pdf.mjs', 'dist/pdfjs/pdf.mjs');
addFile('dist/pdfjs/pdf.worker.mjs', 'dist/pdfjs/pdf.worker.mjs');

// Windows helper scripts
addFile('scripts/convert-ppt.ps1', 'scripts/convert-ppt.ps1');
addFile('scripts/pick-folder.ps1', 'scripts/pick-folder.ps1');

// Default rules & prompts
addFile('defaults/rules/AGENTS.md', 'rules/AGENTS.md');
const promptsDir = path.join(root, 'defaults', 'prompts');
for (const name of fs.readdirSync(promptsDir)) {
  const full = path.join(promptsDir, name);
  if (fs.statSync(full).isFile()) {
    zip.file(`defaults/prompts/${name}`, fs.readFileSync(full));
  }
}

const zipName = `slide-tutor-v${version}.zip`;
const zipOutPath = path.join(releaseDir, zipName);
const buffer = await zip.generateAsync({
  type: 'nodebuffer',
  compression: 'DEFLATE',
  compressionOptions: { level: 9 },
});
fs.writeFileSync(zipOutPath, buffer);

const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
const shaPath = path.join(releaseDir, `${zipName}.sha256`);
fs.writeFileSync(shaPath, `${sha256}  ${zipName}\n`, 'utf8');

console.log(`Packaged ${zipOutPath} (${(buffer.length / 1024).toFixed(1)} KB)`);
console.log(`SHA-256: ${sha256}`);
