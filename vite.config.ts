import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import path from 'node:path';

/** Keep only modern .woff2 KaTeX fonts (saves >1 MB vs inlining .woff + .ttf fallbacks). */
function trimKatexLegacyFonts(): Plugin {
  return {
    name: 'trim-katex-legacy-fonts',
    enforce: 'pre',
    transform(code, id) {
      if (!id.replace(/\\/g, '/').includes('katex/dist/katex')) return null;
      return {
        code: code.replace(
          /,?\s*url\([^)]+\.(?:woff|ttf)\)\s*format\(["'](?:woff|truetype)["']\)/gi,
          ''
        ),
        map: null,
      };
    },
  };
}

export default defineConfig({
  root: path.resolve(__dirname, 'src/ui'),
  plugins: [trimKatexLegacyFonts(), react(), viteSingleFile()],
  build: {
    outDir: path.resolve(__dirname, 'dist'),
    emptyOutDir: false,
    target: 'es2022',
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    rollupOptions: {
      input: path.resolve(__dirname, 'src/ui/app.html'),
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
