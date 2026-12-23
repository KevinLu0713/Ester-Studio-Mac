#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..');
const runtimeDir = path.resolve(process.argv[2] || path.join(repoRoot, '.local', 'macos-cache', 'python-runtime'));
const pythonBin = path.join(runtimeDir, 'bin', 'python3');
const chemistryDir = path.join(repoRoot, 'desktop', 'chemistry');

assert.ok(fs.existsSync(pythonBin), `Missing python executable: ${pythonBin}`);
assert.ok(fs.existsSync(path.join(runtimeDir, '.ester-mac-runtime-ready.json')), 'Missing ready marker');

function runClean(args, options = {}) {
  const result = spawnSync('/usr/bin/env', ['-i', 'PATH=/usr/bin:/bin', 'HOME=/tmp', pythonBin, ...args], {
    cwd: options.cwd || repoRoot,
    input: options.input,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  return result;
}

const version = runClean(['--version']);
assert.equal(version.status, 0, version.stderr);
console.log(`1. python3 --version: ${version.stdout.trim()}`);

const imports = runClean(['-c', "import rdkit, numpy, scipy, ase, spglib, platform; print('OK', platform.machine(), rdkit.__version__, numpy.__version__, scipy.__version__, ase.__version__, spglib.__version__)"]);
assert.equal(imports.status, 0, imports.stderr);
assert.match(imports.stdout, /^OK (arm64|aarch64) /);
console.log(`2. Imports: ${imports.stdout.trim()}`);

const caps = runClean(['-B', '-X', 'utf8', 'engine.py', '--capabilities'], { cwd: chemistryDir });
assert.equal(caps.status, 0, caps.stderr);
const capsJson = JSON.parse(caps.stdout.trim());
assert.equal(capsJson.schema, 'sciyue-native-capabilities/v1');
console.log(`3. Capabilities: ${caps.stdout.trim()}`);

const request = {
  stamp: 'mac-runtime-selftest',
  operation: 'convert',
  format: 'xyz',
  structure: {
    dimension: 3,
    atoms: [
      { id: 'o1', element: 'O', x: 0, y: 0, z: 0, formalCharge: 0 },
      { id: 'h1', element: 'H', x: 0.95, y: 0, z: 0, formalCharge: 0 },
      { id: 'h2', element: 'H', x: -0.24, y: 0.92, z: 0, formalCharge: 0 },
    ],
    bonds: [{ a: 0, b: 1, order: 1 }, { a: 0, b: 2, order: 1 }],
  },
  movableAtomIds: ['o1', 'h1', 'h2'],
  constraints: [],
};
const converted = runClean(['-B', '-X', 'utf8', 'engine.py'], {
  cwd: chemistryDir,
  input: JSON.stringify(request),
});
assert.equal(converted.status, 0, `${converted.stderr}\n${converted.stdout}`);
const convertedJson = JSON.parse(converted.stdout.trim());
assert.equal(convertedJson.error, undefined);
assert.equal(convertedJson.operation, 'convert');
assert.equal(convertedJson.format, 'xyz');
assert.match(convertedJson.text, /^3\n/);
console.log(`4. Convert request OK (exit ${converted.status}, engine ${convertedJson.engine} ${convertedJson.engineVersion}): ${convertedJson.text.split('\n').slice(0, 2).join(' | ')}`);
console.log('All python runtime checks passed.');
