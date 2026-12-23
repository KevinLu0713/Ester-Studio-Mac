# Ester Studio v2.2.7 macOS 社区移植 patch 说明

本目录中的补丁与 `../scripts/mac/` 构建脚本对应 **Ester Studio 官方 v2.2.7**（非官方修改版，修改者 GitHub `KevinLu0713`，构建标识 `2.2.7-kmac.1`）。

## 复现方法

1. 下载官方应用源码：
   - `Ester-Studio-v2.2.7-app-source.zip`（官方 SHA-256 `a6427796b8b21357bada243593c73b55790888193513e1b8478ef247faed26db`）
   - 下载页：https://github.com/Ahey1/Ester-Studio/releases/tag/v2.2.7
2. 按包内 `THIRD-PARTY-SOURCES.md` 下载官方固定第三方对应源码 `Ester-Studio-v2.2.3-source-code.zip`（SHA-256 `ead99292c6088af6784839fbd5b784583273b477c16ee64ea7cb34bb87ce48fc`），把其中 `third-party/corresponding-sources/` 复制到源码树的 `third-party/corresponding-sources/`。
3. 在解压后的源码根目录执行：
   ```bash
   git init
   git apply patches/full-macos-changes.patch
   # 或保留带详细正文的 9 个提交：git am patches/000*.patch
   ```
4. 准备 Node.js 24 与 npm，执行 `npm ci`，然后：
   ```bash
   npm run test:mac
   npm run build:mac
   ```
   产物位于 `release/mac-arm64/`（`.app`、`.zip`、`.dmg`）。

本合并补丁已在干净基线源码快照上通过 `git apply --check` 验证。也可直接使用 Release 附件中的 `Ester-Studio-v2.2.7-kmac.1-source.zip`（已内置全部修改源码与脚本）。
