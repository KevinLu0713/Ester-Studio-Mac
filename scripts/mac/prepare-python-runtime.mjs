#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync, execFileSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..');
const cacheDir = path.join(repoRoot, '.local', 'macos-cache');
const downloadDir = path.join(cacheDir, 'downloads');
const defaultOutput = path.join(cacheDir, 'python-runtime');
const lockJsonPath = path.join(scriptDir, 'python-runtime.lock.json');
const requirementsPath = path.join(scriptDir, 'python-requirements-macos-arm64.txt');
const readyFileName = '.ester-mac-runtime-ready.json';
const defaultPackages = ['numpy', 'scipy', 'rdkit', 'ase', 'spglib'];
const defaultPipIndex = 'https://pypi.tuna.tsinghua.edu.cn/simple';
const pipIndexFallbacks = [
  defaultPipIndex,
  'https://mirrors.aliyun.com/pypi/simple/',
  'https://pypi.org/simple',
];

function log(message) {
  console.log(`[prepare-python-runtime] ${message}`);
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function parseArgs(argv) {
  const options = { output: defaultOutput, mirror: null, pipIndexUrl: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--output') {
      if (!argv[i + 1]) throw new Error('--output requires a path argument');
      options.output = path.resolve(argv[++i]);
    } else if (arg === '--mirror') {
      if (!argv[i + 1]) throw new Error('--mirror requires a URL argument');
      options.mirror = argv[++i];
    } else if (arg === '--pip-index-url') {
      if (!argv[i + 1]) throw new Error('--pip-index-url requires a URL argument');
      options.pipIndexUrl = argv[++i];
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/mac/prepare-python-runtime.mjs [--output <abs-dir>] [--mirror <url-prefix-or-{url}-template>] [--pip-index-url <url>]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

function mirrorUrl(mirror, url) {
  if (!mirror || mirror === 'direct') return url;
  if (mirror.includes('{url}')) return mirror.replaceAll('{url}', url);
  if (mirror.startsWith('https://') || mirror.startsWith('http://')) {
    if (mirror.includes('github.com/') && mirror.endsWith('.tar.gz')) return mirror;
    return `${mirror.replace(/\/+$/, '')}/${url}`;
  }
  return mirror;
}

function resolveGhfastArgs() {
  try {
    const out = execFileSync('dig', ['+short', '+time=3', '+tries=1', 'ghfast.top', '@223.5.5.5'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const ip = out.split('\n').map((s) => s.trim()).find((s) => /^\d+\.\d+\.\d+\.\d+$/.test(s));
    if (ip) return ['--resolve', `ghfast.top:443:${ip}`];
  } catch {
    // Ignore dig failures; caller will skip ghfast.top if DNS is broken.
  }
  return null;
}

function curlCommonArgs(extraResolve) {
  return [
    '--http1.1', '-fSL', '--connect-timeout', '8', '--max-time', '45',
    '--speed-limit', '2048', '--speed-time', '15',
    '--silent', '--show-error',
    ...(extraResolve || []),
  ];
}

async function downloadRange(url, start, end, destPath, extraResolve) {
  const expected = end - start + 1;
  if (fs.existsSync(destPath) && fs.statSync(destPath).size === expected) return;
  const partTmp = `${destPath}.partial-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  fs.rmSync(partTmp, { force: true });
  try {
    await execFileAsync('curl', [
      ...curlCommonArgs(extraResolve),
      '-r', `${start}-${end}`, '-o', partTmp, url,
    ], { maxBuffer: 4 * 1024 * 1024 });
    if (!fs.existsSync(partTmp) || fs.statSync(partTmp).size !== expected) {
      throw new Error(`Range ${start}-${end} size mismatch for ${url}`);
    }
    try {
      fs.renameSync(partTmp, destPath);
    } catch (renameError) {
      if (!fs.existsSync(destPath) || fs.statSync(destPath).size !== expected) throw renameError;
    }
  } finally {
    fs.rmSync(partTmp, { force: true });
  }
}

async function downloadPool(pool, tarballPath, lock) {
  const partsDir = `${tarballPath}.parts`;
  fs.mkdirSync(partsDir, { recursive: true });
  for (const stale of fs.readdirSync(partsDir)) {
    if (stale.includes('.partial-')) fs.rmSync(path.join(partsDir, stale), { force: true });
  }
  const chunkSize = 512 * 1024;
  const tasks = [];
  for (let offset = 0, i = 0; offset < lock.bytes; offset += chunkSize, i += 1) {
    const start = offset;
    const end = Math.min(lock.bytes - 1, offset + chunkSize - 1);
    const partPath = path.join(partsDir, `part-${String(i).padStart(3, '0')}`);
    tasks.push({ start, end, partPath, index: i });
  }

  let cursor = 0;
  let completed = 0;
  let lastLogged = -1;
  const failedTasks = [];
  const concurrency = 24;
  const workers = Array.from({ length: concurrency }, async (_, workerId) => {
    while (cursor < tasks.length) {
      const task = tasks[cursor++];
      const expected = task.end - task.start + 1;
      if (fs.existsSync(task.partPath) && fs.statSync(task.partPath).size === expected) {
        completed += 1;
        continue;
      }
      let lastError;
      const maxAttempts = Math.max(8, pool.length * 2);
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        const candidate = pool[(task.index + attempt * 3 + workerId) % pool.length];
        try {
          await downloadRange(candidate.url, task.start, task.end, task.partPath, candidate.extraResolve);
          lastError = null;
          break;
        } catch (error) {
          lastError = error;
        }
      }
      if (lastError) {
        failedTasks.push(`chunk ${task.index}: ${lastError.message}`);
        continue;
      }
      completed += 1;
      const pct = Math.floor((completed / tasks.length) * 100);
      if (pct >= lastLogged + 10) {
        lastLogged = pct - (pct % 10);
        log(`Download progress: ${completed}/${tasks.length} chunks (${pct}%)`);
      }
    }
  });
  await Promise.all(workers);
  if (failedTasks.length > 0) {
    throw new Error(`${failedTasks.length} chunks failed after retries (first: ${failedTasks[0]}); completed parts kept for resume`);
  }

  const tmpTarball = `${tarballPath}.assembling`;
  const outFd = fs.openSync(tmpTarball, 'w');
  try {
    for (const task of tasks) {
      const data = fs.readFileSync(task.partPath);
      fs.writeSync(outFd, data);
    }
  } finally {
    fs.closeSync(outFd);
  }
  fs.renameSync(tmpTarball, tarballPath);
  fs.rmSync(partsDir, { recursive: true, force: true });
}

async function ensureTarball(lock, mirrorOption) {
  fs.mkdirSync(downloadDir, { recursive: true });
  const tarballPath = path.join(downloadDir, lock.asset);
  if (fs.existsSync(tarballPath)) {
    const size = fs.statSync(tarballPath).size;
    if (size === lock.bytes && sha256File(tarballPath) === lock.sha256) {
      log(`Reusing verified cached archive: ${tarballPath}`);
      return tarballPath;
    }
    log('Cached archive failed size/SHA-256 check; removing and re-downloading.');
    fs.rmSync(tarballPath, { force: true });
  }

  const ghfastResolve = resolveGhfastArgs();
  const mirrorList = lock.mirrors || ['https://ghproxy.vip/'];
  const vipEntry = { url: mirrorUrl('https://ghproxy.vip/', lock.url), extraResolve: null };
  const netEntry = { url: mirrorUrl('https://ghproxy.net/', lock.url), extraResolve: null };
  const ghfastEntry = ghfastResolve
    ? { url: mirrorUrl('https://ghfast.top/', lock.url), extraResolve: ghfastResolve }
    : null;
  if (!ghfastEntry) log('Skipping ghfast.top mirror because DNS lookup returned no A record.');
  const directEntries = [
    { url: lock.url, extraResolve: null },
    ...['140.82.113.3', '140.82.114.3', '20.247.166.64'].map((ip) => ({
      url: lock.url,
      extraResolve: ['--resolve', `github.com:443:${ip}`],
    })),
  ];
  const extraMirrors = mirrorList
    .filter((m) => !m.includes('ghfast.top') && !m.includes('ghproxy.vip') && !m.includes('ghproxy.net'))
    .map((m) => ({ url: mirrorUrl(m, lock.url), extraResolve: null }));
  const customEntry = mirrorOption ? [{ url: mirrorUrl(mirrorOption, lock.url), extraResolve: null }] : null;

  const roundPools = customEntry ? [
    [...customEntry, vipEntry, vipEntry, netEntry],
    [...customEntry, netEntry, vipEntry],
    [...customEntry, ...directEntries, vipEntry],
  ] : [
    [vipEntry, vipEntry, vipEntry, vipEntry, netEntry, ...extraMirrors],
    [netEntry, vipEntry, ...(ghfastEntry ? [ghfastEntry] : []), ...extraMirrors],
    [...directEntries, vipEntry, netEntry, ...(ghfastEntry ? [ghfastEntry] : [])],
  ];

  const errors = [];
  for (let round = 1; round <= 3; round += 1) {
    const sources = roundPools[round - 1];
    try {
      log(`Archive download round ${round}/3 (pool hosts: ${[...new Set(sources.map((s) => new URL(s.url).host))].join(', ')})`);
      await downloadPool(sources, tarballPath, lock);
      if (fs.statSync(tarballPath).size !== lock.bytes) {
        throw new Error(`Downloaded size ${fs.statSync(tarballPath).size} != expected ${lock.bytes}`);
      }
      const digest = sha256File(tarballPath);
      if (digest !== lock.sha256) {
        fs.rmSync(tarballPath, { force: true });
        throw new Error(`SHA-256 mismatch: got ${digest}, expected ${lock.sha256}`);
      }
      log(`Archive verified (SHA-256 ${digest}).`);
      return tarballPath;
    } catch (error) {
      errors.push(`Round ${round}: ${error.message}`);
      console.error(`[prepare-python-runtime] Download round ${round} failed: ${error.message}`);
      fs.rmSync(tarballPath, { force: true });
    }
  }
  throw new Error(`Archive download failed after 3 rounds:\n${errors.join('\n')}`);
}

function extractAtomically(tarballPath, output) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const tmpDir = path.join(cacheDir, `python-runtime.tmp-${process.pid}-${Date.now()}`);
  fs.mkdirSync(tmpDir, { recursive: true });
  try {
    log(`Extracting archive to ${tmpDir}`);
    execFileSync('tar', ['-xzf', tarballPath, '-C', tmpDir], { stdio: ['ignore', 'inherit', 'inherit'] });
    let sourceRoot = path.join(tmpDir, 'python');
    if (!fs.existsSync(path.join(sourceRoot, 'bin', 'python3'))) {
      if (fs.existsSync(path.join(tmpDir, 'bin', 'python3'))) {
        sourceRoot = tmpDir;
      } else {
        const candidate = fs.readdirSync(tmpDir, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => path.join(tmpDir, d.name))
          .find((dir) => fs.existsSync(path.join(dir, 'bin', 'python3')));
        if (!candidate) throw new Error(`Could not locate bin/python3 inside extracted archive under ${tmpDir}`);
        sourceRoot = candidate;
      }
    }

    const backupPath = `${output}.previous-${process.pid}`;
    fs.rmSync(backupPath, { recursive: true, force: true });
    const hadPrevious = fs.existsSync(output);
    if (hadPrevious) fs.renameSync(output, backupPath);
    try {
      try {
        fs.renameSync(sourceRoot, output);
      } catch (error) {
        if (error.code !== 'EXDEV') throw error;
        fs.cpSync(sourceRoot, output, { recursive: true });
      }
    } catch (error) {
      if (hadPrevious && !fs.existsSync(output)) fs.renameSync(backupPath, output);
      throw error;
    }
    fs.rmSync(backupPath, { recursive: true, force: true });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function runChecked(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, {
    encoding: 'utf8',
    stdio: options.capture ? 'pipe' : 'inherit',
    env: options.env || process.env,
  });
  if (result.error || result.status !== 0) {
    const detail = options.capture ? `\nstdout: ${result.stdout}\nstderr: ${result.stderr}` : '';
    throw new Error(`Command failed (${result.status ?? result.error?.message}): ${cmd} ${args.join(' ')}${detail}`);
  }
  return result;
}

function pipIndexCandidates(preferred) {
  const list = [preferred || process.env.PIP_INDEX_URL || defaultPipIndex, ...pipIndexFallbacks];
  return [...new Set(list.filter(Boolean))];
}

function installDependencies(pythonBin, pipIndexOption) {
  const baseEnv = {
    ...process.env,
    PYTHONNOUSERSITE: '1',
    PIP_DISABLE_PIP_VERSION_CHECK: '1',
  };
  const pipCheck = spawnSync(pythonBin, ['-m', 'pip', '--version'], { stdio: 'ignore', env: baseEnv });
  if (pipCheck.status !== 0) {
    log('pip module missing in runtime; bootstrapping with ensurepip.');
    runChecked(pythonBin, ['-m', 'ensurepip', '--upgrade'], { env: baseEnv });
  }

  const hasLock = fs.existsSync(requirementsPath) && fs.readFileSync(requirementsPath, 'utf8')
    .split('\n').some((line) => line.trim() && !line.trim().startsWith('#'));

  const indexes = pipIndexCandidates(pipIndexOption);
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const indexUrl = indexes[Math.min(attempt - 1, indexes.length - 1)];
    const args = ['-m', 'pip', 'install', '--no-cache-dir', '--index-url', indexUrl];
    if (hasLock) {
      args.push('-r', requirementsPath);
      log(`Installing pinned dependencies from ${requirementsPath} (attempt ${attempt}/3, index ${indexUrl})`);
    } else {
      args.push(...defaultPackages);
      log(`First install resolving packages ${defaultPackages.join(' ')} (attempt ${attempt}/3, index ${indexUrl})`);
    }
    const result = spawnSync(pythonBin, args, { env: baseEnv, stdio: 'inherit' });
    if (result.status === 0) {
      if (!hasLock) {
        const freeze = runChecked(pythonBin, ['-m', 'pip', 'freeze'], { capture: true, env: baseEnv }).stdout;
        const lines = freeze.split(/\r?\n/).map((l) => l.trim()).filter((l) => (
          l && !l.startsWith('-e ') && !l.startsWith('-e\t') && !l.startsWith('-') && !l.includes('@ file:')
        ));
        fs.writeFileSync(requirementsPath, `${lines.join('\n')}\n`, 'utf8');
        log(`Wrote ${lines.length} frozen requirements to ${requirementsPath}`);
      }
      return;
    }
    lastError = new Error(`pip install exited with status ${result.status}`);
    console.error(`[prepare-python-runtime] pip install attempt ${attempt}/3 failed with index ${indexUrl}`);
  }
  throw lastError;
}

function isReady(output, requirementsSha) {
  const pythonBin = path.join(output, 'bin', 'python3');
  const readyPath = path.join(output, readyFileName);
  if (!fs.existsSync(readyPath) || !fs.existsSync(pythonBin)) return false;
  try {
    fs.accessSync(pythonBin, fs.constants.X_OK);
    const ready = JSON.parse(fs.readFileSync(readyPath, 'utf8'));
    return Boolean(ready.runtimeSha256 && ready.requirementsSha256)
      && ready.requirementsSha256 === requirementsSha
      && ready.runtimeSha256 === JSON.parse(fs.readFileSync(lockJsonPath, 'utf8')).sha256;
  } catch {
    return false;
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const lock = JSON.parse(fs.readFileSync(lockJsonPath, 'utf8'));
  const requirementsSha = fs.existsSync(requirementsPath) ? sha256File(requirementsPath) : null;

  if (requirementsSha && isReady(options.output, requirementsSha)) {
    log(`Reusing existing ready runtime at ${options.output}`);
    return;
  }

  log(`Preparing CPython ${lock.pythonVersion} (${lock.tag}) into ${options.output}`);
  const tarballPath = await ensureTarball(lock, options.mirror);
  extractAtomically(tarballPath, options.output);

  const pythonBin = path.join(options.output, 'bin', 'python3');
  installDependencies(pythonBin, options.pipIndexUrl);

  const finalRequirementsSha = sha256File(requirementsPath);
  const versionOutput = runChecked(pythonBin, ['--version'], { capture: true }).stdout.trim();
  const readyMarker = {
    runtimeSha256: lock.sha256,
    requirementsSha256: finalRequirementsSha,
    asset: lock.asset,
    tag: lock.tag,
    pythonVersion: versionOutput.replace(/^Python\s+/, ''),
    createdAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(options.output, readyFileName), `${JSON.stringify(readyMarker, null, 2)}\n`, 'utf8');
  log(`Runtime ready: ${versionOutput} at ${options.output}`);
}

main().catch((error) => {
  console.error(`[prepare-python-runtime] FAILED: ${error.stack || error.message}`);
  process.exit(1);
});
