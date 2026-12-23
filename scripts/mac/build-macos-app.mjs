import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { packager } from '@electron/packager';
import { sanitizeBundleResources, assertNoLocalPathLeak } from './sanitize-bundle.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(scriptDir, '..', '..');
const metadata = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function log(message) {
  console.log(`[build-macos-app] ${message}`);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} exited with ${result.status}`);
  return result;
}

const node24Bin = path.join(root, '.local/macos-cache/node24/bin');
if (fs.existsSync(path.join(node24Bin, 'node'))) {
  process.env.PATH = `${node24Bin}${path.delimiter}${process.env.PATH || ''}`;
}

const macBuildDir = path.join(root, '.local/mac-build');
const packagerOutDir = path.join(macBuildDir, 'packager-out');
const iconsetDir = path.join(macBuildDir, 'icon.iconset');
const icnsPath = path.join(macBuildDir, 'icon.icns');
const entitlementsPath = path.join(macBuildDir, 'entitlements.plist');
const releaseDir = path.join(root, 'release/mac-arm64');
const finalAppDir = path.join(releaseDir, 'Ester Studio.app');
const finalZipPath = path.join(releaseDir, `Ester-Studio-v${metadata.version}-kmac.1-mac-arm64.zip`);
const finalDmgPath = path.join(releaseDir, `Ester-Studio-v${metadata.version}-kmac.1-mac-arm64.dmg`);
const pythonSource = path.join(root, '.local/macos-cache/python-runtime');

const EXCLUDED_TOP_LEVEL = new Set([
  '.git', '.local', '.cache', 'release', 'build', 'docs', 'portal', 'third-party',
]);

async function main() {
  const startedAt = Date.now();
  fs.mkdirSync(macBuildDir, { recursive: true });

  log('Building frontend and desktop runtime assets');
  run('npm', ['run', 'build']);

  log('Preparing bundled Python runtime');
  run(process.execPath, [path.join(scriptDir, 'prepare-python-runtime.mjs')]);

  log('Generating macOS .icns icon');
  fs.rmSync(iconsetDir, { recursive: true, force: true });
  fs.mkdirSync(iconsetDir, { recursive: true });
  const iconSource = path.join(root, 'public/brand-icon.png');
  const iconSizes = [
    [16, 'icon_16x16.png'], [32, 'icon_16x16@2x.png'],
    [32, 'icon_32x32.png'], [64, 'icon_32x32@2x.png'],
    [128, 'icon_128x128.png'], [256, 'icon_128x128@2x.png'],
    [256, 'icon_256x256.png'], [512, 'icon_256x256@2x.png'],
    [512, 'icon_512x512.png'], [1024, 'icon_512x512@2x.png'],
  ];
  for (const [size, name] of iconSizes) {
    run('sips', ['-z', String(size), String(size), iconSource, '--out', path.join(iconsetDir, name)], { stdio: 'ignore' });
  }
  run('iconutil', ['-c', 'icns', iconsetDir, '-o', icnsPath]);

  fs.writeFileSync(entitlementsPath, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>com.apple.security.cs.allow-jit</key><true/>
  <key>com.apple.security.cs.allow-unsigned-executable-memory</key><true/>
  <key>com.apple.security.cs.disable-library-validation</key><true/>
  <key>com.apple.security.cs.disable-executable-page-protection</key><true/>
  <key>com.apple.security.cs.allow-dyld-environment-variables</key><true/>
</dict>
</plist>
`);

  const electronZipName = `electron-v${metadata.devDependencies.electron}-darwin-arm64.zip`;
  const electronZipDir = path.join(macBuildDir, 'electron-zip');
  const localElectronZip = path.join(electronZipDir, electronZipName);
  fs.mkdirSync(electronZipDir, { recursive: true });
  if (!fs.existsSync(localElectronZip)) {
    const cacheRoot = path.join(os.homedir(), 'Library/Caches/electron');
    const cached = fs.existsSync(cacheRoot)
      ? fs.readdirSync(cacheRoot).map(d => path.join(cacheRoot, d, electronZipName)).find(p => fs.existsSync(p))
      : undefined;
    if (cached) fs.copyFileSync(cached, localElectronZip);
    else run('curl', ['-L', '--fail', '--retry', '3', '-o', localElectronZip, `https://npmmirror.com/mirrors/electron/${metadata.devDependencies.electron}/${electronZipName}`]);
  }

  log('Running @electron/packager (darwin arm64)');
  const appPaths = await packager({
    dir: root,
    out: packagerOutDir,
    name: 'Ester Studio',
    productName: 'Ester Studio',
    executableName: 'Ester Studio',
    platform: 'darwin',
    arch: 'arm64',
    electronVersion: metadata.devDependencies.electron,
    appBundleId: 'studio.ester.desktop',
    icon: icnsPath,
    extendInfo: {
      CFBundleDocumentTypes: [
        { CFBundleTypeName: 'Ester Studio Project', CFBundleTypeRole: 'Editor', LSItemContentTypes: ['studio.ester.project'] },
        { CFBundleTypeName: 'Ester Studio Legacy Project', CFBundleTypeRole: 'Viewer', LSItemContentTypes: ['studio.ester.legacy-project'] },
      ],
      UTExportedTypeDeclarations: [
        {
          UTTypeIdentifier: 'studio.ester.project', UTTypeDescription: 'Ester Studio Project',
          UTTypeConformsTo: ['public.data'],
          UTTypeTagSpecification: { 'public.filename-extension': ['es'] },
        },
        {
          UTTypeIdentifier: 'studio.ester.legacy-project', UTTypeDescription: 'Ester Studio Legacy Project',
          UTTypeConformsTo: ['public.data'],
          UTTypeTagSpecification: { 'public.filename-extension': ['sy'] },
        },
      ],
    },
    asar: false,
    prune: true,
    overwrite: true,
    derefSymlinks: false,
    electronZipDir,
    ignore(file) {
      if (!file) return false;
      const firstSegment = file.replace(/\\/g, '/').split('/').filter(Boolean)[0];
      return EXCLUDED_TOP_LEVEL.has(firstSegment);
    },
  });

  const packedDir = appPaths[0];
  const appBundle = path.join(packedDir, 'Ester Studio.app');
  const contentsDir = path.join(appBundle, 'Contents');
  const resourcesDir = path.join(contentsDir, 'Resources');

  log('Bundling Python runtime and licenses into Resources');
  const bundledPython = path.join(resourcesDir, 'chemistry-python');
  fs.rmSync(bundledPython, { recursive: true, force: true });
  run('ditto', [pythonSource, bundledPython]);
  run('ditto', [icnsPath, path.join(resourcesDir, 'electron.icns')]);
  run('ditto', [path.join(root, 'LICENSE.txt'), path.join(resourcesDir, 'LICENSE.txt')]);
  const cleanStats = sanitizeBundleResources(resourcesDir);
  log(`Sanitized resources (${JSON.stringify(cleanStats)})`);
  run('ditto', [path.join(root, 'licenses'), path.join(resourcesDir, 'licenses')]);
  assertNoLocalPathLeak(resourcesDir);
  log('Verified bundled Resources contain zero local home-directory paths');
  const xattrResult = spawnSync('xattr', ['-dr', 'com.apple.quarantine', appBundle], { cwd: root, stdio: 'ignore' });
  if (xattrResult.status !== 0) log('Note: xattr quarantine cleanup returned non-zero; continuing');

  log('Inside-out ad-hoc signing in a non-FileProvider staging directory');
  const signStaging = fs.mkdtempSync('/private/tmp/ester-mac-sign-');
  const stagedApp = path.join(signStaging, 'Ester Studio.app');
  run('ditto', [appBundle, stagedApp]);
  run('/usr/bin/python3', [path.join(scriptDir, 'sign-macos-app.py'), stagedApp, entitlementsPath]);

  fs.mkdirSync(releaseDir, { recursive: true });
  fs.rmSync(finalAppDir, { recursive: true, force: true });
  fs.rmSync(finalZipPath, { force: true });
  fs.rmSync(finalDmgPath, { force: true });
  run('ditto', [stagedApp, finalAppDir]);
  run('ditto', ['-c', '-k', '--norsrc', '--keepParent', finalAppDir, finalZipPath]);
  fs.rmSync(signStaging, { recursive: true, force: true });

  log('Building .dmg installer image with /Applications symlink and install notes');
  const dmgStage = fs.mkdtempSync('/private/tmp/ester-dmg-stage-');
  const zipVerifyDir = fs.mkdtempSync('/private/tmp/ester-zip-verify-');
  run('ditto', ['-x', '-k', finalZipPath, zipVerifyDir]);
  run('codesign', ['--verify', '--deep', '--strict', path.join(zipVerifyDir, 'Ester Studio.app')]);
  assertNoLocalPathLeak(path.join(zipVerifyDir, 'Ester Studio.app', 'Contents', 'Resources'));
  log('Zip-delivered .app passed codesign --verify and home-path scan');
  run('ditto', [path.join(zipVerifyDir, 'Ester Studio.app'), path.join(dmgStage, 'Ester Studio.app')]);
  fs.rmSync(zipVerifyDir, { recursive: true, force: true });
  fs.symlinkSync('/Applications', path.join(dmgStage, 'Applications'));
  fs.writeFileSync(path.join(dmgStage, '安装说明.txt'), `Ester Studio v2.2.7（macOS arm64）安装说明
============================================================

【非官方修改版声明（遵循 LICENSE.txt 第七条）】
- 本软件是 Ester Studio 的非官方修改版（Unofficial Modified Version），基于官方 v2.2.7 源码修改，未获得原作者审核、科学验证、支持或商业认可。
- 修改者：GitHub @KevinLu0713（https://github.com/KevinLu0713）
- 修改版本：v2.2.7-kmac.1（基线版本：v2.2.7）
- 对应源码与说明：https://github.com/KevinLu0713/Ester-Studio-Mac
- 原作者：Zixuan Zhang（官方仓库 https://github.com/Ahey1/Ester-Studio ，联系邮箱 ddwz@sciyue.cn）
- 社区致谢：macOS 移植思路参考了社区贡献者 mcardZH 的 Lactone Studio（https://github.com/mcardZH/Lactone-Studio ）。本版本与 Lactone Studio 相互独立。

【安装方法】
1. 将本镜像中的 “Ester Studio.app” 拖入旁边的 Applications 文件夹。
2. 首次启动如遇 macOS 安全提示，请右键点击 App 选择“打开”；若仍被拦截，可在终端运行：
   xattr -cr "/Applications/Ester Studio.app"
3. 首次启动请阅读许可协议，并在“计算资源”弹窗点击“应用计算资源”。

【功能范围】
- 支持：Apple Silicon (arm64) 本地界面与项目管理、RDKit 3D 建模与成键识别、基础晶体建模、结果文件导入与可视化、SSH / SSH+Slurm 提交远程 Linux 服务器计算。
- 不支持（本版未适配）：本地 Windows 锁定的 PES/神经网络势、官方 win-x64 xTB、OCR 图片识别。本地计算请在远程 Linux 服务器完成。

【许可与引用】
本修改版沿用原版 LICENSE.txt（免费、非商业分发、修改版需同许可并公开对应源码）。发表论文时请按许可第八条引用原版 Ester Studio（Zixuan Zhang），也可注明使用了本社区 macOS 修改版。
`, 'utf8');
  run('hdiutil', ['create', '-volname', 'Ester Studio', '-srcfolder', dmgStage, '-ov', '-format', 'UDZO', finalDmgPath]);
  run('codesign', ['--force', '--sign', '-', finalDmgPath]);
  fs.rmSync(dmgStage, { recursive: true, force: true });

  log('Verifying mounted DMG payload for codesign and privacy');
  const mountPoint = path.join(macBuildDir, 'dmg-verify-mount');
  fs.rmSync(mountPoint, { recursive: true, force: true });
  fs.mkdirSync(mountPoint, { recursive: true });
  run('hdiutil', ['attach', '-readonly', '-nobrowse', '-mountpoint', mountPoint, finalDmgPath]);
  try {
    run('codesign', ['--verify', '--deep', '--strict', path.join(mountPoint, 'Ester Studio.app')]);
    assertNoLocalPathLeak(path.join(mountPoint, 'Ester Studio.app', 'Contents', 'Resources'));
  } finally {
    run('hdiutil', ['detach', mountPoint]);
    fs.rmSync(mountPoint, { recursive: true, force: true });
  }
  log('DMG-delivered .app passed codesign --verify and home-path scan');

  log(`DONE in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
  log(`App: ${finalAppDir}`);
  log(`Zip: ${finalZipPath}`);
  log(`DMG: ${finalDmgPath}`);
}

main().catch(error => {
  console.error(`[build-macos-app] FAILED: ${error.stack || error.message}`);
  process.exit(1);
});
