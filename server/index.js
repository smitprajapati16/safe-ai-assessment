import { spawnSync } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { clean } from './clean.js';
import { createApp } from './app.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_PATH = path.join(ROOT, 'data', 'service-usage.json');
const CLIENT_DIST = path.join(ROOT, 'client', 'dist');

function buildClient() {
  const builtIndex = path.join(CLIENT_DIST, 'index.html');
  if (existsSync(builtIndex)) return;
  const vite = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const result = spawnSync(process.execPath, [vite, 'build', '--config', path.join(ROOT, 'client', 'vite.config.js')], {
    cwd: ROOT, stdio: 'inherit',
  });
  if (result.error || result.status !== 0 || !existsSync(builtIndex)) {
    throw new Error(`Client build failed${result.error ? `: ${result.error.message}` : '.'}`);
  }
}

async function main() {
  let raw;
  try {
    raw = JSON.parse(await readFile(DATA_PATH, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot load ${path.relative(ROOT, DATA_PATH)}: ${error.message}`);
  }
  const dataset = clean(raw);
  const dataStat = await stat(DATA_PATH);
  buildClient();
  const app = createApp({ rows: dataset.rows, issues: dataset.issues,
    lastModified: dataStat.mtime, clientDist: CLIENT_DIST });
  const port = Number(process.env.PORT ?? 8000);
  const server = app.listen(port, '127.0.0.1');
  server.once('listening', () => console.log(`Pulse is ready at http://127.0.0.1:${server.address().port}`));
  server.once('error', (error) => {
    const detail = error.code === 'EADDRINUSE' ? `Port ${port} is already in use.` : error.message;
    console.error(`Could not start Pulse: ${detail}`);
    process.exitCode = 1;
  });
}

main().catch((error) => {
  console.error(`Could not start Pulse: ${error.message}`);
  process.exitCode = 1;
});
