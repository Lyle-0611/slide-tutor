import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createTempEnv, startMcpTestClient } from './helpers/mcp-harness.mjs';

const env = createTempEnv('startup-speed');
const courseDir = path.join(env.baseDir, '大课件测试');
fs.mkdirSync(courseDir, { recursive: true });

for (let i = 1; i <= 28; i++) {
  fs.writeFileSync(
    path.join(courseDir, `Lec${String(i).padStart(2, '0')}.pdf`),
    `%PDF-1.4\n%slide ${i}\n%%EOF\n`
  );
}
const smallBuf = crypto.randomBytes(120 * 1024);
fs.writeFileSync(path.join(courseDir, 'Small.pdf'), smallBuf);

const largeBuf = crypto.randomBytes(4200 * 1024);
fs.writeFileSync(path.join(courseDir, 'Large.pdf'), largeBuf);

const client = await startMcpTestClient(env);

try {
  // 1. Parallel startup: app_list_files + app_get_config(lite: true)
  const tStart = performance.now();
  const [listRes, liteCfg] = await Promise.all([
    client.callTool('app_list_files', { workspacePath: courseDir }),
    client.callTool('app_get_config', { workspacePath: courseDir, lite: true }),
  ]);
  const startupMs = performance.now() - tStart;
  assert.equal(listRes.files.length, 30);
  assert.equal(liteCfg.prompts.length, 0);
  console.log(`[PASS 1/4] Parallel startup (30 slides + lite config): ${startupMs.toFixed(1)} ms`);

  // 2. Full config on-demand loads all 8 prompts & library overview
  const fullCfg = await client.callTool('app_get_config', { workspacePath: courseDir, lite: false });
  assert.equal(fullCfg.prompts.length, 8);
  assert.ok(fullCfg.allLibraries.length >= 1);
  console.log('[PASS 2/4] Full config on-demand loads all 8 prompts & library overview');

  // 3. Single-RPC open for <=512KB PDF via inline firstChunkBase64
  const smallEntry = listRes.files.find((f) => f.name === 'Small.pdf');
  const tSmall = performance.now();
  const prepSmall = await client.callTool('app_prepare_document', {
    workspacePath: courseDir,
    filePath: smallEntry.relativePath,
    fileHash: smallEntry.fileHash,
  });
  const smallMs = performance.now() - tSmall;
  assert.equal(prepSmall.totalChunks, 1);
  assert.ok(prepSmall.firstChunkBase64);
  assert.equal(Buffer.from(prepSmall.firstChunkBase64, 'base64').equals(smallBuf), true);
  console.log(`[PASS 3/4] Single-RPC open for 120KB PDF: ${smallMs.toFixed(1)} ms (byte-exact)`);

  // 4. 6-way concurrent load for 4.2MB PDF via fileHash cache
  const largeEntry = listRes.files.find((f) => f.name === 'Large.pdf');
  const tLarge = performance.now();
  const prepLarge = await client.callTool('app_prepare_document', {
    workspacePath: courseDir,
    filePath: largeEntry.relativePath,
    fileHash: largeEntry.fileHash,
  });
  const chunks = new Array(prepLarge.totalChunks);
  chunks[0] = Buffer.from(prepLarge.firstChunkBase64, 'base64');
  const indices = [];
  for (let i = 1; i < prepLarge.totalChunks; i++) indices.push(i);

  let cursor = 0;
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (cursor < indices.length) {
        const idx = indices[cursor++];
        const c = await client.callTool('app_get_pdf_chunk', {
          workspacePath: courseDir,
          filePath: largeEntry.relativePath,
          fileHash: largeEntry.fileHash,
          chunkIndex: idx,
          chunkSize: prepLarge.chunkSize,
        });
        chunks[idx] = Buffer.from(c.base64, 'base64');
      }
    })
  );
  const largeMs = performance.now() - tLarge;
  assert.equal(Buffer.concat(chunks).equals(largeBuf), true);
  console.log(
    `[PASS 4/4] 6-way concurrent load for 4.2MB PDF (${prepLarge.totalChunks} chunks): ${largeMs.toFixed(1)} ms (byte-exact)`
  );
} finally {
  client.close();
  env.cleanup();
}
