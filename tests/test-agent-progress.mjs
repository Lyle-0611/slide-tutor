import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createTempEnv, startMcpTestClient } from './helpers/mcp-harness.mjs';

const env = createTempEnv('agent-progress');
const courseDir = path.join(env.baseDir, '概率论');
fs.mkdirSync(courseDir, { recursive: true });
fs.writeFileSync(path.join(courseDir, 'Lec01.pdf'), '%PDF-1.4\n%%EOF\n');

const client = await startMcpTestClient(env);

try {
  // 1. Pure-text follow-up & deep explain -> expectsToolCallback=false, accurate labels
  const textAsk = await client.callTool('app_save_capture', {
    workspacePath: courseDir,
    filePath: 'Lec01.pdf',
    page: 3,
    kind: 'selection',
    templateKey: 'explain-selection',
    selectedText: 'Bayes Theorem',
    customQuestion: '为什么分母是全概率？',
  });
  assert.equal(textAsk.expectsToolCallback, false);
  assert.equal(textAsk.actionLabel, '追问（P.3）');

  const textExplain = await client.callTool('app_save_capture', {
    workspacePath: courseDir,
    filePath: 'Lec01.pdf',
    page: 4,
    kind: 'selection',
    templateKey: 'explain-selection',
    selectedText: 'Conditional Expectation',
  });
  assert.equal(textExplain.expectsToolCallback, false);
  assert.equal(textExplain.actionLabel, '深度讲解（P.4）');
  console.log('[PASS 1/3] Pure-text explain & follow-up emit accurate labels with zero fake polling');

  // 2. Multimodal region snip -> waiting_context -> real get_capture_context -> context_loaded
  const dummyPng =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const regionCap = await client.callTool('app_save_capture', {
    workspacePath: courseDir,
    filePath: 'Lec01.pdf',
    page: 5,
    kind: 'region',
    templateKey: 'explain-region',
    cropPngBase64: dummyPng,
  });
  assert.equal(regionCap.expectsToolCallback, true);
  assert.equal(regionCap.actionLabel, '深度图文讲解（P.5）');

  const p1 = await client.callTool('app_get_agent_progress', { captureId: regionCap.captureId });
  assert.equal(p1.phase, 'waiting_context');

  await client.callToolRaw('get_capture_context', { captureId: regionCap.captureId });
  const p2 = await client.callTool('app_get_agent_progress', { captureId: regionCap.captureId });
  assert.equal(p2.phase, 'context_loaded');
  console.log('[PASS 2/3] Multimodal capture transitions strictly on real get_capture_context callback');

  // 3. Course overview -> real taskId -> overview_running -> preset -> done on upsert_glossary_terms
  const ov = await client.callTool('app_render_course_overview', { workspacePath: courseDir });
  assert.ok(ov.taskId && ov.taskId.startsWith('overview_'));

  const op1 = await client.callTool('app_get_agent_progress', { captureId: ov.taskId });
  assert.equal(op1.phase, 'overview_running');

  await client.callToolRaw('set_workspace_preset', {
    workspacePath: courseDir,
    presetId: 'math-theory',
  });
  const op2 = await client.callTool('app_get_agent_progress', { captureId: ov.taskId });
  assert.equal(op2.phase, 'overview_running');
  assert.ok(op2.detail.includes('已自动匹配学科'));

  await client.callToolRaw('upsert_glossary_terms', {
    workspacePath: courseDir,
    terms: [{ term: 'Random Variable', translation: '随机变量' }],
  });
  const op3 = await client.callTool('app_get_agent_progress', { captureId: ov.taskId });
  assert.equal(op3.phase, 'done');
  assert.ok(op3.detail.includes('已写入 1 条术语'));
  console.log('[PASS 3/3] Course overview tracks real taskId through preset & glossary write to done');
} finally {
  client.close();
  env.cleanup();
}
