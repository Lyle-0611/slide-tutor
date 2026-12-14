import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const errors = [];

function fail(msg) {
  errors.push(msg);
}

// 1. Verify required project files
const requiredFiles = [
  'VERSION',
  'package.json',
  'README.md',
  'HUMANS.md',
  'AGENTS.md',
  'CHANGELOG.md',
  'LICENSE',
  '.gitignore',
  '.gitattributes',
  'plugin/plugin.json',
  'plugin/mcp_config.json',
  'docs/ARCHITECTURE.md',
  'docs/DEVELOPMENT_PLAN.md',
  'docs/API.md',
  'defaults/rules/AGENTS.md',
];

for (const rel of requiredFiles) {
  if (!fs.existsSync(path.join(root, rel))) {
    fail(`Missing required repository file: ${rel}`);
  }
}

// 2. Verify single source of truth: VERSION == package.json == plugin/plugin.json
const version = fs.existsSync(path.join(root, 'VERSION'))
  ? fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim()
  : '';
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  fail(`Invalid SemVer in VERSION: "${version}"`);
}

try {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  if (pkg.version !== version) {
    fail(`Version mismatch: VERSION="${version}" vs package.json="${pkg.version}"`);
  }
  const lockPath = path.join(root, 'package-lock.json');
  if (fs.existsSync(lockPath)) {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    if (lock.version !== version || lock.packages?.['']?.version !== version) {
      fail(`Version mismatch: VERSION="${version}" vs package-lock.json="${lock.version}"`);
    }
    const lockDeps = lock.packages?.['']?.dependencies || {};
    const lockDevDeps = lock.packages?.['']?.devDependencies || {};
    for (const [k, v] of Object.entries(pkg.dependencies || {})) {
      if (lockDeps[k] !== v) {
        fail(`package-lock.json dependency mismatch for ${k}: ${lockDeps[k]} vs ${v}`);
      }
    }
    for (const [k, v] of Object.entries(pkg.devDependencies || {})) {
      if (lockDevDeps[k] !== v) {
        fail(`package-lock.json devDependency mismatch for ${k}: ${lockDevDeps[k]} vs ${v}`);
      }
    }
  }
} catch (e) {
  fail(`Cannot parse package.json / package-lock.json: ${e.message}`);
}

try {
  const pluginJson = JSON.parse(fs.readFileSync(path.join(root, 'plugin/plugin.json'), 'utf8'));
  if (pluginJson.version !== version) {
    fail(`Version mismatch: VERSION="${version}" vs plugin/plugin.json="${pluginJson.version}"`);
  }
  if (pluginJson.name !== 'slide-tutor') {
    fail(`Unexpected plugin name in plugin/plugin.json: "${pluginJson.name}"`);
  }
} catch (e) {
  fail(`Cannot parse plugin/plugin.json: ${e.message}`);
}

// 3. Verify all 8 default prompt templates exist
const expectedPrompts = [
  'presets.json',
  'fast-translate.md',
  'fast-explain.md',
  'translate-selection.md',
  'translate-region.md',
  'translate-page.md',
  'explain-selection.md',
  'explain-region.md',
  'course-overview.md',
];
for (const p of expectedPrompts) {
  if (!fs.existsSync(path.join(root, 'defaults', 'prompts', p))) {
    fail(`Missing default prompt file: defaults/prompts/${p}`);
  }
}

// 4. Privacy & secret hygiene scan across tracked source/docs/scripts/tests
const scanDirs = ['src', 'scripts', 'plugin', 'defaults', 'docs', 'tests', '.github'];
const scanRootFiles = ['README.md', 'HUMANS.md', 'AGENTS.md', 'CHANGELOG.md', 'package.json'];
const sensitivePatterns = [
  { name: 'Hardcoded Windows personal profile path', regex: /C:\\Users\\(?!<|your|username|example)[A-Za-z0-9._-]+\\/i },
  { name: 'Possible OpenAI/DeepSeek API key', regex: /\bsk-[A-Za-z0-9]{24,}\b/ },
  { name: 'Possible Google Gemini API key', regex: /\bAIzaSy[A-Za-z0-9_-]{25,}\b/ },
];

function scanFile(filePath) {
  const rel = path.relative(root, filePath).replace(/\\/g, '/');
  if (rel === 'scripts/check-governance.mjs') return;
  const text = fs.readFileSync(filePath, 'utf8');
  for (const rule of sensitivePatterns) {
    if (rule.regex.test(text)) {
      fail(`Governance privacy violation (${rule.name}) in ${rel}`);
    }
  }
}

function walkScan(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      walkScan(full);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (['.ts', '.tsx', '.js', '.mjs', '.json', '.md', '.ps1', '.yml', '.yaml', '.css', '.html'].includes(ext)) {
        scanFile(full);
      }
    }
  }
}

for (const d of scanDirs) walkScan(path.join(root, d));
for (const f of scanRootFiles) {
  const full = path.join(root, f);
  if (fs.existsSync(full)) scanFile(full);
}

// 5. Verify built app.html stays under Antigravity's 10 MiB MCP App limit if already built
const builtAppHtml = path.join(root, 'dist', 'app.html');
if (fs.existsSync(builtAppHtml)) {
  const sizeBytes = fs.statSync(builtAppHtml).size;
  const maxBytes = 10 * 1024 * 1024;
  if (sizeBytes >= maxBytes) {
    fail(`dist/app.html exceeds 10 MiB limit: ${(sizeBytes / 1024 / 1024).toFixed(2)} MiB`);
  }
}

if (errors.length > 0) {
  console.error('[governance] FAILED with the following issues:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(`[governance] PASSED (version=${version}, manifests synced, privacy & structure verified)`);
