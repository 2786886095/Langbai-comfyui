import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, '..');
const rootDir = path.resolve(desktopDir, '../..');
const bundledDir = path.join(desktopDir, 'bundled');

fs.rmSync(bundledDir, { recursive: true, force: true });
fs.mkdirSync(bundledDir, { recursive: true });

// 1. Bundle @langbai/server into a single self-contained CJS file for Electron
await esbuild.build({
  entryPoints: [path.join(rootDir, 'packages/server/src/index.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  outfile: path.join(bundledDir, 'server.cjs'),
  external: [],
  logLevel: 'info',
});

// 2. Bundle @langbai/mcp-server into a single self-contained CJS file
await esbuild.build({
  entryPoints: [path.join(rootDir, 'packages/mcp-server/src/index.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  outfile: path.join(bundledDir, 'mcp-server.cjs'),
  external: [],
  logLevel: 'info',
});

// 3. Copy built React frontend
const webDist = path.join(rootDir, 'packages/web/dist');
if (!fs.existsSync(webDist)) {
  throw new Error('packages/web/dist not found. Run @langbai/web build first.');
}
fs.cpSync(webDist, path.join(bundledDir, 'web'), { recursive: true });

console.log('[desktop] Prepared bundled/server.cjs, bundled/mcp-server.cjs, and bundled/web');
