import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const suites = [
  'test-bubble-markdown.mjs',
  'test-glossary-storage.mjs',
  'test-glossary-status.mjs',
  'test-agent-progress.mjs',
  'test-translation-fixes.mjs',
  'test-startup-speed.mjs',
];

const started = performance.now();
console.log(`Running ${suites.length} automated Slide Tutor test suites...\n`);

for (const file of suites) {
  const full = path.join(__dirname, file);
  console.log(`=== ${file} ===`);
  const res = spawnSync(process.execPath, [full], { stdio: 'inherit' });
  if (res.status !== 0) {
    console.error(`\n[FAIL] Test suite failed: ${file} (exit code ${res.status})`);
    process.exit(res.status || 1);
  }
  console.log('');
}

const totalSec = ((performance.now() - started) / 1000).toFixed(2);
console.log(`ALL ${suites.length}/${suites.length} TEST SUITES PASSED in ${totalSec}s!`);
