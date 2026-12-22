// Downloads the Pyodide distribution once and copies the files Graph stat needs
// (Python runtime + NumPy, SciPy, pandas, statsmodels and their dependencies)
// into public/pyodide, so the app works fully offline.
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const VERSION = '314.0.8';
const PACKAGES = ['numpy', 'scipy', 'pandas', 'statsmodels'];
const CORE = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];

const root = path.resolve(import.meta.dirname, '..');
const cacheDir = path.join(root, '.cache');
const archive = path.join(cacheDir, `pyodide-${VERSION}.tar.bz2`);
const outDir = path.join(root, 'public', 'pyodide');
const stamp = path.join(outDir, '.version');

if (existsSync(stamp) && readFileSync(stamp, 'utf8') === VERSION) {
  console.log(`Pyodide ${VERSION} already in public/pyodide`);
  process.exit(0);
}

mkdirSync(cacheDir, { recursive: true });
if (!existsSync(archive)) {
  const url = `https://github.com/pyodide/pyodide/releases/download/${VERSION}/pyodide-${VERSION}.tar.bz2`;
  console.log(`Downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(archive + '.part'));
  const { renameSync } = await import('node:fs');
  renameSync(archive + '.part', archive);
}

const tmp = path.join(cacheDir, 'extract');
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
// The lock file says which wheels each package needs.
execFileSync('tar', ['-xjf', archive, '-C', tmp, 'pyodide/pyodide-lock.json'], { stdio: 'inherit' });
const lock = JSON.parse(readFileSync(path.join(tmp, 'pyodide', 'pyodide-lock.json'), 'utf8'));
const need = new Set();
const stack = [...PACKAGES];
while (stack.length) {
  const name = stack.pop();
  if (need.has(name)) continue;
  const pkg = lock.packages[name];
  if (!pkg) throw new Error(`Package ${name} is not in Pyodide ${VERSION}`);
  need.add(name);
  stack.push(...(pkg.depends || []));
}
const files = [...CORE, ...[...need].map((n) => lock.packages[n].file_name)];
console.log(`Extracting ${files.length} files: ${[...need].sort().join(', ')}`);
execFileSync('tar', ['-xjf', archive, '-C', tmp, ...files.map((f) => `pyodide/${f}`)], { stdio: 'inherit' });

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
const { cpSync } = await import('node:fs');
for (const f of files) cpSync(path.join(tmp, 'pyodide', f), path.join(outDir, f));
writeFileSync(stamp, VERSION);
rmSync(tmp, { recursive: true, force: true });
console.log('Pyodide ready in public/pyodide');
