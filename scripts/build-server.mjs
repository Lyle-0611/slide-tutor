import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const versionPath = path.join(root, 'VERSION');
const appVersion = fs.existsSync(versionPath)
  ? fs.readFileSync(versionPath, 'utf8').trim()
  : JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;

const distDir = path.join(root, 'dist');
const pdfjsDistDir = path.join(distDir, 'pdfjs');
fs.mkdirSync(pdfjsDistDir, { recursive: true });

// Copy pdfjs-dist legacy runtime files so deployed plugin is 100% self-contained
const pdfjsSrc = path.join(root, 'node_modules', 'pdfjs-dist', 'legacy', 'build');
for (const file of ['pdf.mjs', 'pdf.worker.mjs']) {
  const src = path.join(pdfjsSrc, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(pdfjsDistDir, file));
  }
}

await esbuild.build({
  entryPoints: [path.join(root, 'src/server/index.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: path.join(distDir, 'server.mjs'),
  external: ['pdfjs-dist/legacy/build/pdf.mjs', './pdfjs/pdf.mjs'],
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
});

console.log(`Built dist/server.mjs (v${appVersion}) and copied dist/pdfjs/`);
