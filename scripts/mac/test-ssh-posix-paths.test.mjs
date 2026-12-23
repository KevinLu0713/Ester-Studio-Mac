import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ester-ssh-paths-'));
const tsc = spawnSync(process.execPath, [
  path.join(root, 'node_modules/typescript/bin/tsc'),
  '--ignoreConfig', path.join(root, 'src/web/task-system/environment-assistant.ts'),
  '--module', 'commonjs', '--target', 'es2022', '--skipLibCheck',
  '--outDir', tmp,
], { encoding: 'utf8' });
if (tsc.status !== 0) throw new Error(`tsc failed: ${tsc.stderr}\n${tsc.stdout}`);
function findCompiled(dir, name) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const hit = findCompiled(full, name);
      if (hit) return hit;
    }
    if (entry.isFile() && entry.name === name) return full;
  }
  return null;
}
const compiledAssistant = findCompiled(tmp, 'environment-assistant.js');
if (!compiledAssistant) throw new Error('Compiled environment-assistant.js not found in temp output');
const assistant = require(compiledAssistant);
const { sanitizeEnvironment } = require(path.join(root, 'desktop/task-system/environments.cjs'));

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('client platform detection handles macOS, Windows and Linux user agents', () => {
  assert.equal(assistant.detectClientPlatform('MacIntel Mozilla/5.0 (Macintosh; Intel Mac OS X)'), 'darwin');
  assert.equal(assistant.detectClientPlatform('Win32 Mozilla/5.0 (Windows NT 10.0)'), 'win32');
  assert.equal(assistant.detectClientPlatform('Linux x86_64'), 'linux');
  assert.equal(assistant.isSshOnlyClientPlatform('darwin'), true);
  assert.equal(assistant.isSshOnlyClientPlatform('win32'), false);
});

test('privateKeyPath accepts POSIX paths on macOS and Windows drive paths on Windows', () => {
  assert.equal(assistant.validEnvironmentPath('privateKeyPath', '/Users/alice/.ssh/id_ed25519', 'ssh', 'darwin'), true);
  assert.equal(assistant.validEnvironmentPath('privateKeyPath', 'C:\\Users\\alice\\.ssh\\id_ed25519', 'ssh', 'darwin'), false);
  assert.equal(assistant.validEnvironmentPath('privateKeyPath', 'relative/id', 'ssh', 'darwin'), false);
  assert.equal(assistant.validEnvironmentPath('privateKeyPath', 'C:\\Users\\alice\\.ssh\\id_ed25519', 'ssh', 'win32'), true);
  assert.equal(assistant.validEnvironmentPath('privateKeyPath', '/Users/alice/.ssh/id_ed25519', 'ssh', 'win32'), false);
  assert.equal(assistant.validEnvironmentPath('executable', '/opt/orca/orca', 'ssh', 'darwin'), true);
  assert.equal(assistant.validEnvironmentPath('executable', 'C:\\orca\\orca.exe', 'ssh', 'darwin'), false);
});

test('availableEnvironmentModes hides local/wsl off Windows and keeps full choices on Windows', () => {
  assert.deepEqual(assistant.availableEnvironmentModes('darwin'), ['ssh', 'slurm']);
  assert.deepEqual(assistant.availableEnvironmentModes('linux'), ['ssh', 'slurm']);
  assert.deepEqual(assistant.availableEnvironmentModes('win32'), ['local', 'wsl', 'ssh', 'slurm']);
});

test('environmentPathPlaceholder reflects private key path style per explicit client platform', () => {
  const env = { engineId: 'orca', connectionKind: 'ssh' };
  assert.match(assistant.environmentPathPlaceholder(env, 'privateKeyPath', 'darwin'), /\/Users\/.*\.ssh/);
  assert.match(assistant.environmentPathPlaceholder(env, 'privateKeyPath', 'linux'), /\/home\/.*\.ssh/);
  assert.match(assistant.environmentPathPlaceholder(env, 'privateKeyPath', 'win32'), /C:\\Users/);
});

function baseSshPrivateKey(privateKeyPath) {
  return {
    environmentId: 'env-ssh-1', revision: 1, displayName: '测试 SSH',
    engineId: 'orca', connectionKind: 'ssh', schedulerKind: 'none',
    host: 'hpc.example.edu', port: 22, user: 'alice',
    executable: '/opt/orca/orca', workingRoot: '/home/alice/es-tasks',
    authentication: 'private-key', privateKeyPath,
  };
}

test('backend sanitizeEnvironment accepts host-absolute POSIX private key on non-Windows', { skip: process.platform === 'win32' }, () => {
  const keyPath = path.join(os.homedir(), '.ssh', 'id_ed25519');
  const clean = sanitizeEnvironment(baseSshPrivateKey(keyPath));
  assert.equal(clean.privateKeyPath, keyPath);

  assert.throws(() => sanitizeEnvironment(baseSshPrivateKey('relative/key')), /PRIVATE_KEY_LOCAL_PATH_REQUIRED/);
  assert.throws(() => sanitizeEnvironment(baseSshPrivateKey('C:\\Users\\alice\\.ssh\\id_ed25519')), /PRIVATE_KEY_LOCAL_PATH_REQUIRED/);
});

test('backend sanitizeEnvironment preserves password/agent SSH, Slurm-over-SSH rules and keyless SSH', () => {
  const passwordAuth = { ...baseSshPrivateKey(''), authentication: 'password', privateKeyPath: '' };
  assert.equal(sanitizeEnvironment(passwordAuth).authentication, 'password');

  const slurmSsh = { ...baseSshPrivateKey(path.join(os.homedir(), '.ssh', 'id_ed25519')), schedulerKind: 'slurm' };
  assert.equal(sanitizeEnvironment(slurmSsh).schedulerKind, 'slurm');

  const badSlurm = { ...baseSshPrivateKey(''), connectionKind: 'local', schedulerKind: 'slurm' };
  assert.throws(() => sanitizeEnvironment(badSlurm));
});
