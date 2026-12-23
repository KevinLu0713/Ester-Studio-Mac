import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chemistryRuntime, surfaceRuntime } = require('../../desktop/runtime.cjs');

function makeFixture({ withPython = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ester-darwin-runtime-'));
  const resourcesPath = path.join(root, 'Resources');
  const appPath = path.join(resourcesPath, 'app');
  fs.mkdirSync(path.join(appPath, 'desktop', 'chemistry'), { recursive: true });
  const enginePath = path.join(appPath, 'desktop', 'chemistry', 'engine.py');
  fs.writeFileSync(enginePath, '# stub engine\n');
  const binDir = path.join(resourcesPath, 'chemistry-python', 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  if (withPython) {
    const py = path.join(binDir, 'python3');
    fs.writeFileSync(py, '#!/bin/sh\nexit 0\n');
    fs.chmodSync(py, 0o755);
  }
  return { root, resourcesPath, appPath, enginePath };
}

test('darwin packaged chemistryRuntime uses bundled python3 and engine.py script', { skip: process.platform !== 'darwin' }, () => {
  const f = makeFixture();
  try {
    const r = chemistryRuntime({ packaged: true, resourcesPath: f.resourcesPath, appPath: f.appPath });
    assert.equal(r.executable, path.join(f.resourcesPath, 'chemistry-python', 'bin', 'python3'));
    assert.deepEqual(r.args, ['-B', '-X', 'utf8', f.enginePath]);
    assert.equal(r.cwd, path.dirname(f.enginePath));
    assert.equal(r.bundled, true);
    assert.equal(r.env.PYTHONNOUSERSITE, '1');
    assert.equal(r.env.PYTHONPATH, undefined);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('darwin packaged surfaceRuntime runs engine.py --surface without PES win32 lock', { skip: process.platform !== 'darwin' }, () => {
  const f = makeFixture();
  try {
    const r = surfaceRuntime({ packaged: true, resourcesPath: f.resourcesPath, appPath: f.appPath });
    assert.equal(r.executable, path.join(f.resourcesPath, 'chemistry-python', 'bin', 'python3'));
    assert.deepEqual(r.args, ['-B', '-X', 'utf8', f.enginePath, '--surface']);
    assert.equal(r.cwd, path.dirname(f.enginePath));
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('darwin packaged chemistryRuntime falls back to python3.12 binary and works with --empirical-worker arg shape', { skip: process.platform !== 'darwin' }, () => {
  const f = makeFixture();
  try {
    const pyDir = path.join(f.resourcesPath, 'chemistry-python', 'bin');
    fs.renameSync(path.join(pyDir, 'python3'), path.join(pyDir, 'python3.12'));
    const r = chemistryRuntime({ packaged: true, resourcesPath: f.resourcesPath, appPath: f.appPath });
    assert.equal(r.executable, path.join(pyDir, 'python3.12'));
    assert.deepEqual([...r.args, '--empirical-worker'].slice(0, 3), ['-B', '-X', 'utf8']);
    assert.equal([...r.args, '--empirical-worker'].at(-1), '--empirical-worker');
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('darwin packaged chemistryRuntime fails clearly when bundled python is missing', { skip: process.platform !== 'darwin' }, () => {
  const f = makeFixture({ withPython: false });
  try {
    assert.throws(
      () => chemistryRuntime({ packaged: true, resourcesPath: f.resourcesPath, appPath: f.appPath }),
      /MAC_PYTHON_RUNTIME_MISSING/,
    );
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});
