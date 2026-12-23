import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sanitizeBundleResources, assertNoLocalPathLeak } from './sanitize-bundle.mjs';

function makeFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ester-sanitize-test-'));
  const bin = path.join(root, 'chemistry-python', 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'ase'), `#!${path.join(os.homedir(), '.local/python3')}\nprint('hi')\n`);
  const cache = path.join(root, 'chemistry-python', 'lib', '__pycache__');
  fs.mkdirSync(cache, { recursive: true });
  fs.writeFileSync(path.join(cache, 'engine.cpython-312.pyc'), 'bytecode');
  fs.writeFileSync(path.join(root, 'chemistry-python', 'lib', 'engine.py'), 'print(1)\n');

  const gypBuild = path.join(root, 'app', 'node_modules', 'ssh2', 'lib', 'protocol', 'crypto', 'build');
  fs.mkdirSync(gypBuild, { recursive: true });
  fs.writeFileSync(path.join(gypBuild, 'config.gypi'), '{"target_defaults":{}}');
  fs.writeFileSync(path.join(gypBuild, 'a.o'), `debug ${os.homedir()}/src/binding.cc`);

  const jsBuild = path.join(root, 'app', 'node_modules', 'some-js-lib', 'build');
  fs.mkdirSync(jsBuild, { recursive: true });
  fs.writeFileSync(path.join(jsBuild, 'index.js'), 'module.exports = 1;\n');
  return root;
}

test('sanitizeBundleResources strips pyc, node-gyp build intermediates and hardcoded shebangs while keeping JS build dirs', () => {
  const root = makeFixture();
  try {
    const stats = sanitizeBundleResources(root);
    assert.equal(stats.removedPyc, 1);
    assert.equal(stats.removedBuildDirs, 1);
    assert.equal(stats.rewrittenShebangs, 1);
    assert.equal(fs.readFileSync(path.join(root, 'chemistry-python', 'bin', 'ase'), 'utf8'), '#!/usr/bin/env python3\nprint(\'hi\')\n');
    assert.equal(fs.existsSync(path.join(root, 'app', 'node_modules', 'some-js-lib', 'build', 'index.js')), true);
    assert.equal(fs.existsSync(path.join(root, 'chemistry-python', 'lib', 'engine.py')), true);
    assert.doesNotThrow(() => assertNoLocalPathLeak(root, os.homedir()));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('assertNoLocalPathLeak fails closed when home path remains in package resources', () => {
  const root = makeFixture();
  try {
    assert.throws(() => assertNoLocalPathLeak(root, os.homedir()), /LOCAL_PATH_LEAK/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
