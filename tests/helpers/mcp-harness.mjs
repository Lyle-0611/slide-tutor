import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const REPO_ROOT = path.resolve(__dirname, '..', '..');
export const SERVER_ENTRY = path.join(REPO_ROOT, 'dist', 'server.mjs');

export function createTempEnv(prefix) {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), `slide-tutor-${prefix}-`));
  const dataDir = path.join(baseDir, 'plugin-data');
  const storageRoot = path.join(baseDir, 'SlideTutorData');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(storageRoot, { recursive: true });
  return {
    baseDir,
    dataDir,
    storageRoot,
    cleanup: () => fs.rmSync(baseDir, { recursive: true, force: true }),
  };
}

export async function startMcpTestClient(env) {
  if (!fs.existsSync(SERVER_ENTRY)) {
    throw new Error(`Missing ${SERVER_ENTRY}. Run "npm run build:server" first.`);
  }

  const proc = spawn(process.execPath, [SERVER_ENTRY], {
    env: {
      ...process.env,
      SLIDE_TUTOR_DATA_DIR: env.dataDir,
      SLIDE_TUTOR_STORAGE_ROOT: env.storageRoot,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let nextId = 1;
  const pending = new Map();
  let buf = '';
  let stderrLog = '';

  proc.stderr.on('data', (chunk) => {
    stderrLog += chunk.toString('utf8');
  });

  proc.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    let idx;
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    }
  });

  function rpc(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  async function callTool(name, args = {}) {
    const res = await rpc('tools/call', { name, arguments: args });
    if (res.isError) {
      throw new Error(`Tool ${name} failed: ${res.content?.[0]?.text || 'unknown error'}`);
    }
    return res.structuredContent;
  }

  async function callToolRaw(name, args = {}) {
    return rpc('tools/call', { name, arguments: args });
  }

  await rpc('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'slide-tutor-test', version: '1.0.0' },
  });

  return {
    rpc,
    callTool,
    callToolRaw,
    getStderr: () => stderrLog,
    close: () => {
      try {
        proc.kill();
      } catch {
        // ignore
      }
    },
  };
}
