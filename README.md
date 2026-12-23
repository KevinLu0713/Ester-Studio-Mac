# Ester Studio

本分支提供基于官方 **Ester Studio v2.2.7** 源码构建的 **macOS（Apple Silicon / arm64）社区移植版本**，界面主名称与官方保持一致（`Ester Studio`）。

> **许可证声明（依据 `LICENSE.txt` 第七条）**
> - **版本性质**：非官方修改版（Unofficial Modified Version）。本版本由社区独立修改与打包，**未获得原始作者审核、科学验证、支持或商业认可**。
> - **修改者与标识**：GitHub 用户 [`KevinLu0713`](https://github.com/KevinLu0713)，修改构建标识 `2.2.7-kmac.1`（基线官方版本 `v2.2.7`）。
> - **对应源码与构建说明**：<https://github.com/KevinLu0713/Ester-Studio-Mac>
> - **原作者与官方项目**：Ester Studio 由 **Zixuan Zhang** 开发并持有版权（官方仓库 <https://github.com/Ahey1/Ester-Studio>，许可联系邮箱 `ddwz@sciyue.cn`；官方 v2.2.7 发布页 <https://github.com/Ahey1/Ester-Studio/releases/tag/v2.2.7>）。

## 本移植版做什么

- **内嵌自包含 Python 3.12.16（arm64）运行时**：包含 `rdkit`、`numpy`、`scipy`、`ase`、`spglib` 及锁定依赖，不依赖本机 Conda 或系统 Python。
- **本地建模与可视化**：界面、2D/3D 建模、RDKit 成键识别与三维结构生成、基础晶体建模、结果文件导入与格点可视化。
- **SSH / SSH + Slurm 远程 Linux 计算**：已修正原代码将本机私钥路径限制为 Windows 盘符的问题，支持填写 `/Users/.../.ssh/id_ed25519` 形式的 Mac 私钥；非 Windows 系统下仅显示 `SSH服务器` 与 `SSH + Slurm` 环境类型。
- **macOS 原生分发格式**：提供 `.app`、含拖放 `/Applications` 引导的 `.dmg` 镜像以及 `.zip`，声明 `.es` / `.sy` 工程文件关联（UTI），使用 ad-hoc Inside-Out 签名并保留 Electron 所需的 JIT 权限。

## 构建与测试

环境要求：Apple Silicon Mac、Node.js 24（脚本会优先使用 `.local/macos-cache/node24` 中项目私有的 Node 24）、Python 下载缓存可用。

```bash
# 运行 Mac 移植相关全部单元测试（node:test，10 个用例）
npm run test:mac

# 一键构建并产出签名验证过的 .app、.zip 与 .dmg 到 release/mac-arm64/
npm run build:mac
```

内嵌 Python 运行时由 `scripts/mac/prepare-python-runtime.mjs` 下载（官方 GitHub Release 资产，SHA-256 固定校验）并按 `scripts/mac/python-requirements-macos-arm64.txt` 精确安装，下载缓存位于 `.local/macos-cache/`（不提交 Git）。

## 当前边界（未适配项）

- 官方 `win32-x64` 平台锁保护的本地 PES / 神经网络势（PyTorch/模型运行时）、官方便携 `xTB` Windows 二进制锁、MolVec OCR Windows Python 模型环境未在本版中适配。
- MCP 主进程桥在 macOS 下未做专门适配（Windows 命名管道/DPAPI 路径不会阻断主程序启动，仅对应面板功能不可用）；`node-pty` 原生模块未针对 Electron 44 重编译。
- 远程 SSH 计算使用现有 `ssh2` 通道和远端 Linux POSIX 执行脚本；首次使用请在你的真实服务器上做一个小作业验证。

## 致谢与他人贡献声明（重要）

1. **原始作者 Zixuan Zhang**：Ester Studio 的原作者与著作权人，提供完整产品设计、科学计算逻辑与源码快照。使用本软件发表研究论文时，必须按 `LICENSE.txt` 第八条在论文正文及参考文献中引用 **Ester Studio**（Zixuan Zhang），并同时引用实际使用的量化程序、模型与第三方方法。
2. **社区移植贡献者 `mcardZH` 与 Lactone Studio**：本项目在对比与“取长补短”过程中，参考了社区成员 `mcardZH` 开发的跨平台非官方移植版 **[Lactone Studio](https://github.com/mcardZH/Lactone-Studio)**（及其 `docs/MACOS_PORTING_ROADMAP.md`、平台路径/环境选项适配思路、`.dmg` 布局与文件关联方案，以及规范的 README 许可声明结构）。凡借鉴其思路或代码片段的位置均已注明来源，本版本与其独立维护。详细差异对照与逐项借鉴出处见 **[docs/macos/COMPARISON-AND-CREDITS.md](docs/macos/COMPARISON-AND-CREDITS.md)**。
3. **第三方开源组件**：Python 运行时（`python-build-standalone`）、RDKit、ASE、SciPy、NumPy、Spglib、Electron 及其他 npm 组件均保留各自许可证与版权信息；包内声明位于 `licenses/` 及 Python `site-packages` 各 `.dist-info` 目录。

## 相关文档

- 详细对比与贡献声明：[docs/macos/COMPARISON-AND-CREDITS.md](docs/macos/COMPARISON-AND-CREDITS.md)
- 官方构建文档与第三方源码说明：[BUILDING.md](BUILDING.md)、[THIRD-PARTY-SOURCES.md](THIRD-PARTY-SOURCES.md)
- 原始源码导出快照说明：[docs/macos/UPSTREAM-SNAPSHOT-README.md](docs/macos/UPSTREAM-SNAPSHOT-README.md)（与官方 [portal/README.md](portal/README.md) 介绍页配套）
- 许可全文：[LICENSE.txt](LICENSE.txt)
