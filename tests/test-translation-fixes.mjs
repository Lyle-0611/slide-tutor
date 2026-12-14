import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createTempEnv, REPO_ROOT, startMcpTestClient } from './helpers/mcp-harness.mjs';

const require = createRequire(path.join(REPO_ROOT, 'package.json'));
const esbuild = require('esbuild');

// 1. Unit tests on fast-translate helpers
const out = esbuild.buildSync({
  entryPoints: [path.join(REPO_ROOT, 'src', 'server', 'fast-translate.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
});
const mod = { exports: {} };
new Function('require', 'module', 'exports', out.outputFiles[0].text)(require, mod, mod.exports);
const { supportsVisionModel, isShortTermSelection, buildFocusedSlideContext } = mod.exports;

assert.equal(
  supportsVisionModel({
    provider: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'k',
    model: 'deepseek-chat',
  }),
  false
);
assert.equal(
  supportsVisionModel({
    provider: 'openai-compatible',
    baseUrl: 'https://api.siliconflow.cn/v1',
    apiKey: 'k',
    model: 'deepseek-ai/DeepSeek-V3',
  }),
  false
);
assert.equal(
  supportsVisionModel({ provider: 'gemini', baseUrl: '', apiKey: 'k', model: 'gemini-2.5-flash' }),
  true
);
assert.equal(
  supportsVisionModel({
    provider: 'openai-compatible',
    baseUrl: '',
    apiKey: 'k',
    model: 'Qwen/Qwen2.5-VL-72B-Instruct',
  }),
  true
);
assert.equal(
  supportsVisionModel({ provider: 'ollama', baseUrl: '', apiKey: '', model: 'qwen2.5:7b' }),
  false
);
assert.equal(
  supportsVisionModel({ provider: 'ollama', baseUrl: '', apiKey: '', model: 'qwen2.5vl:7b' }),
  true
);
console.log('[PASS 1/4] Vision capability detection accurate across DeepSeek/Gemini/Qwen-VL/Ollama');

assert.equal(isShortTermSelection('marginal'), true);
assert.equal(isShortTermSelection('Markov Blanket'), true);
assert.equal(
  isShortTermSelection('The marginal distribution is obtained by summing over hidden variables.'),
  false
);
console.log('[PASS 2/4] Short-term vs sentence detection accurate');

const prevPage = 'PREV_PAGE_NOISE '.repeat(50);
const curPage =
  'Intro line. '.repeat(25) +
  'Here we define the marginal likelihood P(X) by integrating out theta. ' +
  'Trailing line. '.repeat(25);
const focused = buildFocusedSlideContext(curPage, '', prevPage, 'marginal', 400);
assert.ok(focused.includes('marginal likelihood'));
assert.equal(focused.includes('PREV_PAGE_NOISE'), false);

const sparseFocused = buildFocusedSlideContext('Figure 3', '', prevPage, 'Figure', 400);
assert.ok(sparseFocused.includes('PREV_PAGE_NOISE'));
console.log('[PASS 3/4] Focused current-page context window eliminates previous-page truncation bug');

// 2. Live MCP E2E vision guard + strict boundary prompt checks
const env = createTempEnv('translation-fixes');
const courseDir = path.join(env.baseDir, '机器学习');
fs.mkdirSync(courseDir, { recursive: true });
fs.writeFileSync(path.join(courseDir, 'Lec01.pdf'), '%PDF-1.4\n%%EOF\n');

const client = await startMcpTestClient(env);

try {
  await client.callTool('app_save_fast_llm', {
    provider: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'dummy-key',
    model: 'deepseek-chat',
  });

  const dummyPng =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const resPureImg = await client.callTool('app_fast_translate', {
    workspacePath: courseDir,
    filePath: 'Lec01.pdf',
    page: 1,
    mode: 'translate',
    kind: 'region',
    cropPngBase64: dummyPng,
  });
  assert.equal(resPureImg.ok, false);
  assert.equal(resPureImg.errorCode, 'vision_unsupported');

  const capSel = await client.callTool('app_save_capture', {
    workspacePath: courseDir,
    filePath: 'Lec01.pdf',
    page: 1,
    kind: 'selection',
    templateKey: 'translate-selection',
    selectedText: 'marginal',
  });
  assert.ok(capSel.renderedPrompt.includes('严格待翻译目标'));

  const capReg = await client.callTool('app_save_capture', {
    workspacePath: courseDir,
    filePath: 'Lec01.pdf',
    page: 1,
    kind: 'region',
    templateKey: 'translate-region',
    cropPngBase64: dummyPng,
    selectedText: 'marginal',
  });
  assert.ok(capReg.renderedPrompt.includes('严格作用域边界'));

  console.log('[PASS 4/4] Live MCP vision guard & strict boundary prompts verified');
} finally {
  client.close();
  env.cleanup();
}
