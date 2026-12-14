import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createTempEnv, startMcpTestClient } from './helpers/mcp-harness.mjs';

const env = createTempEnv('glossary-storage');
const courseA = path.join(env.baseDir, '2025', '机器学习', '课件');
const courseB = path.join(env.baseDir, '2026', '机器学习', '课件');
const courseC = path.join(env.baseDir, '矩阵分析', 'Lectures');

for (const d of [courseA, courseB, courseC]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(courseA, 'Lec01.pdf'), '%PDF-1.4\n%%EOF\n');
fs.writeFileSync(path.join(courseB, 'Lec01.pdf'), '%PDF-1.4\n%%EOF\n');
fs.writeFileSync(path.join(courseC, 'Ch01.pdf'), '%PDF-1.4\n%%EOF\n');

// Seed legacy flat courses/ + glossary.json layout to verify lossless auto-migration
const hashA = crypto
  .createHash('sha1')
  .update(path.resolve(courseA).toLowerCase())
  .digest('hex')
  .slice(0, 12);
const legacyLibDirA = path.join(env.storageRoot, 'courses', `机器学习_课件_${hashA}`);
fs.mkdirSync(path.join(legacyLibDirA, 'highlights'), { recursive: true });
fs.mkdirSync(path.join(env.storageRoot, 'captures'), { recursive: true });
fs.writeFileSync(path.join(env.storageRoot, 'captures', 'cap_legacy.json'), '{"ok":true}');
fs.writeFileSync(
  path.join(legacyLibDirA, 'course.json'),
  JSON.stringify(
    {
      workspacePath: path.resolve(courseA),
      courseName: '机器学习 / 课件',
      presetId: 'ml',
      onboardingDismissed: true,
      updatedAt: Date.now() - 10000,
    },
    null,
    2
  )
);
fs.writeFileSync(
  path.join(legacyLibDirA, 'glossary.json'),
  JSON.stringify(
    [
      { term: 'Gradient Descent', translation: '梯度下降', note: '一阶优化 | 常用方法' },
      { term: 'Overfitting', translation: '过拟合', note: '泛化差' },
    ],
    null,
    2
  )
);

const client = await startMcpTestClient(env);

try {
  const glossariesDir = path.join(env.storageRoot, '热词库');
  const cacheDir = path.join(env.storageRoot, '.cache');
  const mdA = path.join(glossariesDir, '机器学习_课件.md');
  const indexMd = path.join(glossariesDir, '_总览索引.md');

  assert.equal(fs.existsSync(path.join(env.storageRoot, 'courses')), false);
  assert.equal(fs.existsSync(path.join(env.storageRoot, 'captures')), false);
  assert.equal(fs.existsSync(path.join(cacheDir, 'captures', 'cap_legacy.json')), true);
  assert.equal(fs.existsSync(mdA), true);
  assert.equal(fs.existsSync(indexMd), true);

  const cfgA = await client.callTool('app_get_config', { workspacePath: courseA });
  assert.equal(cfgA.glossary.length, 2);
  assert.equal(
    cfgA.glossary.find((g) => g.term === 'Gradient Descent')?.note,
    '一阶优化 | 常用方法'
  );
  console.log('[PASS 1/5] Legacy layout auto-migrated cleanly to 热词库/<课程>.md + .cache/');

  // External manual Markdown edit hot-reloads immediately
  fs.appendFileSync(mdA, '| Regularization | 正则化 | 防止过拟合 |\n', 'utf8');
  const cfgA2 = await client.callTool('app_get_config', { workspacePath: courseA });
  assert.equal(cfgA2.glossary.length, 3);
  console.log('[PASS 2/5] External manual Markdown edit hot-reloaded immediately');

  // Same-slug collision gets clean _2.md suffix
  await client.callTool('app_save_glossary', {
    workspacePath: courseB,
    entries: [{ term: 'Backpropagation', translation: '反向传播', note: '链式法则' }],
  });
  const cfgB = await client.callTool('app_get_config', { workspacePath: courseB });
  assert.equal(path.basename(cfgB.glossaryFilePath), '机器学习_课件_2.md');
  console.log('[PASS 3/5] Same-slug course cleanly deduplicated to 机器学习_课件_2.md');

  // Full-disk overview, cross-library read/merge & _总览索引.md
  const cfgC = await client.callTool('app_get_config', { workspacePath: courseC });
  assert.equal(cfgC.allLibraries.length, 3);
  const libA = cfgC.allLibraries.find((l) => l.workspacePath === path.resolve(courseA));
  assert.ok(libA);

  const readA = await client.callTool('app_get_library_glossary', { libId: libA.libId });
  assert.equal(readA.entries.length, 3);

  const merged = await client.callTool('app_merge_library_glossary', {
    workspacePath: courseC,
    sourceLibId: libA.libId,
  });
  assert.equal(merged.added, 3);
  assert.equal(merged.total, 3);
  assert.ok(fs.readFileSync(indexMd, 'utf8').includes('矩阵分析_Lectures.md'));
  console.log('[PASS 4/5] Full-disk overview, cross-library read/merge & _总览索引.md verified');

  // Delete library glossary removes .md and updates _总览索引.md
  const libB = cfgC.allLibraries.find((l) => l.workspacePath === path.resolve(courseB));
  await client.callTool('app_delete_library_glossary', { libId: libB.libId });
  assert.equal(fs.existsSync(path.join(glossariesDir, '机器学习_课件_2.md')), false);
  assert.equal(fs.readFileSync(indexMd, 'utf8').includes('机器学习_课件_2.md'), false);
  console.log('[PASS 5/5] Delete library glossary removes .md and updates _总览索引.md');
} finally {
  client.close();
  env.cleanup();
}
