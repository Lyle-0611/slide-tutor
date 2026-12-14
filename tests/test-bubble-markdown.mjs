import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { REPO_ROOT } from './helpers/mcp-harness.mjs';

const require = createRequire(path.join(REPO_ROOT, 'package.json'));
const esbuild = require('esbuild');

const out = esbuild.buildSync({
  entryPoints: [path.join(REPO_ROOT, 'src', 'ui', 'lib', 'bubbleMarkdown.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
});

const mod = { exports: {} };
new Function('require', 'module', 'exports', out.outputFiles[0].text)(require, mod, mod.exports);
const { renderBubbleMarkdown } = mod.exports;

const sample = [
  '<think>internal reasoning</think>',
  '```markdown',
  '### 梯度下降（Gradient Descent）',
  '',
  '- **一句话直觉**：沿负梯度方向迭代最小化目标函数 $J(\\theta)$。',
  '- **更新公式**：',
  '',
  '$$\\theta_{t+1} = \\theta_t - \\eta \\nabla_\\theta J(\\theta_t)$$',
  '',
  '| 符号 | 含义 |',
  '| --- | --- |',
  '| $\\eta$ | 学习率（步长） |',
  '| \\(\\nabla_\\theta J\\) | 损失函数梯度 |',
  '',
  '<script>alert(1)</script> 价格 \\$100',
  '```',
].join('\n');

renderBubbleMarkdown(sample);
const t0 = performance.now();
let html = '';
for (let i = 0; i < 100; i++) html = renderBubbleMarkdown(sample);
const avgMs = (performance.now() - t0) / 100;

assert.equal(html.includes('<think>'), false, 'think tag must be stripped');
assert.equal(html.includes('<script>'), false, 'XSS script tag must be escaped');
assert.ok(html.includes('katex-display'), 'display math rendered via KaTeX');
assert.ok(html.includes('<table class="st-md-table">'), 'Markdown table rendered');
assert.ok(html.includes('<strong>一句话直觉</strong>'), 'bold rendered');
assert.ok(html.includes('$100'), 'escaped literal dollar preserved');
assert.ok(avgMs < 20, `expected fast render (<20ms), got ${avgMs.toFixed(2)}ms`);

console.log(`[PASS] Bubble Markdown + KaTeX rendering verified (avg ${avgMs.toFixed(2)} ms)`);
