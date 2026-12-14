import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createTempEnv, startMcpTestClient } from './helpers/mcp-harness.mjs';

const env = createTempEnv('glossary-status');
const courseDir = path.join(env.baseDir, '信号与系统');
fs.mkdirSync(courseDir, { recursive: true });
fs.writeFileSync(path.join(courseDir, 'Lec01.pdf'), '%PDF-1.4\n%lec1\n%%EOF\n');

const client = await startMcpTestClient(env);

try {
  // 1. Fresh course -> not_generated
  const c1 = await client.callTool('app_get_config', { workspacePath: courseDir });
  assert.equal(c1.glossaryStatus.status, 'not_generated');
  console.log('[PASS 1/4] Empty course -> not_generated');

  // 2. 2 manual terms (<10, never generated) -> still not_generated
  await client.callTool('app_save_glossary', {
    workspacePath: courseDir,
    entries: [
      { term: 'Convolution', translation: '卷积' },
      { term: 'Impulse Response', translation: '冲激响应' },
    ],
  });
  const c2 = await client.callTool('app_get_config', { workspacePath: courseDir });
  assert.equal(c2.glossaryStatus.status, 'not_generated');
  assert.equal(c2.glossaryStatus.termCount, 2);
  console.log('[PASS 2/4] 2 manual terms (<10) -> still not_generated');

  // 3. Batch upsert via Agent (>=5 terms) -> records hash snapshot -> ready
  await client.callToolRaw('upsert_glossary_terms', {
    workspacePath: courseDir,
    terms: [
      { term: 'Fourier Transform', translation: '傅里叶变换' },
      { term: 'Laplace Transform', translation: '拉普拉斯变换' },
      { term: 'LTI System', translation: '线性时不变系统' },
      { term: 'Sampling Theorem', translation: '采样定理' },
      { term: 'Transfer Function', translation: '传递函数' },
    ],
  });
  const c3 = await client.callTool('app_get_config', { workspacePath: courseDir });
  assert.equal(c3.glossaryStatus.status, 'ready');
  assert.equal(c3.glossaryStatus.termCount, 7);
  console.log('[PASS 3/4] Batch generation -> ready (7 terms)');

  // 4. Add Lec02.pdf -> stale (+1) and incremental prompt targets ONLY Lec02.pdf
  fs.writeFileSync(path.join(courseDir, 'Lec02.pdf'), '%PDF-1.4\n%lec2\n%%EOF\n');
  // Force scan refresh to pick up newly added slide immediately
  await client.callTool('app_list_files', { workspacePath: courseDir, refresh: true });
  const c4 = await client.callTool('app_get_config', { workspacePath: courseDir });
  assert.equal(c4.glossaryStatus.status, 'stale');
  assert.equal(c4.glossaryStatus.changedFileCount, 1);
  assert.deepEqual(c4.glossaryStatus.changedFiles, ['Lec02.pdf']);

  const inc = await client.callTool('app_render_course_overview', {
    workspacePath: courseDir,
    incrementalOnly: true,
  });
  assert.ok(inc.renderedPrompt.includes('Lec02.pdf'));
  assert.equal(inc.renderedPrompt.includes('Lec01.pdf'), false);
  console.log('[PASS 4/4] New slide -> stale (+1) & incremental prompt targets only Lec02.pdf');
} finally {
  client.close();
  env.cleanup();
}
