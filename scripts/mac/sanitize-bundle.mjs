import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function sanitizeBundleResources(resourcesDir) {
  const bundledPython = path.join(resourcesDir, 'chemistry-python');
  const nmRoot = path.join(resourcesDir, 'app', 'node_modules');
  let removedPyc = 0;
  const pycacheDirs = [];
  const stack = [bundledPython];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile() && entry.name.endsWith('.pyc')) {
        fs.rmSync(full, { force: true });
        removedPyc += 1;
      }
    }
  }
  const dirWalk = [bundledPython];
  while (dirWalk.length) {
    const current = dirWalk.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        const full = path.join(current, entry.name);
        if (entry.name === '__pycache__') pycacheDirs.push(full);
        else dirWalk.push(full);
      }
    }
  }
  for (const d of pycacheDirs) fs.rmSync(d, { recursive: true, force: true });

  let rewrittenShebangs = 0;
  const pythonBinDir = path.join(bundledPython, 'bin');
  for (const name of fs.readdirSync(pythonBinDir)) {
    const full = path.join(pythonBinDir, name);
    const st = fs.lstatSync(full);
    if (!st.isFile() || st.isSymbolicLink() || st.size > 1024 * 1024) continue;
    const text = fs.readFileSync(full, 'utf8');
    const firstLine = text.split('\n', 1)[0];
    if (firstLine.startsWith('#!') && /python/i.test(firstLine) && firstLine.includes('/')) {
      fs.writeFileSync(full, `#!/usr/bin/env python3\n${text.slice(firstLine.length + 1)}`, 'utf8');
      rewrittenShebangs += 1;
    }
  }

  const nodeBuildDirs = [];
  if (fs.existsSync(nmRoot)) {
    const walk = [nmRoot];
    while (walk.length) {
      const current = walk.pop();
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const full = path.join(current, entry.name);
        if (entry.name === 'build' && fs.existsSync(path.join(full, 'config.gypi'))) {
          nodeBuildDirs.push(full);
        } else {
          walk.push(full);
        }
      }
    }
  }
  for (const d of nodeBuildDirs) fs.rmSync(d, { recursive: true, force: true });

  return { removedPyc, rewrittenShebangs, removedBuildDirs: nodeBuildDirs.length };
}

export function assertNoLocalPathLeak(resourcesDir, homedir = os.homedir()) {
  const needles = [Buffer.from(homedir, 'utf8'), Buffer.from(os.homedir(), 'utf8')];
  const leaks = [];
  const stack = [resourcesDir];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile() && !entry.isSymbolicLink()) {
        const data = fs.readFileSync(full);
        if (needles.some(n => data.includes(n))) leaks.push(path.relative(resourcesDir, full));
      }
    }
  }
  if (leaks.length) {
    throw new Error(`LOCAL_PATH_LEAK: ${leaks.length} files contain the local home directory path: ${leaks.slice(0, 10).join(', ')}`);
  }
  return true;
}
