# 本移植版与 Lactone Studio 的对比、取长补短说明与贡献声明

日期：2026-12-23 · 对比者：`KevinLu0713`（GitHub） · 声明依据：根目录 `LICENSE.txt` 第五、七、八条

## 0. 必须声明的贡献来源

- **原版软件与作者**：**Ester Studio (ES)**（历史名称 SY-Studio / SciYue），原始作者兼著作权人 **Zixuan Zhang**，官方仓库 <https://github.com/Ahey1/Ester-Studio>，许可邮箱 `ddwz@sciyue.cn`。本仓库源码快照对应官方 **v2.2.7** Release 附件（应用源码 zip SHA-256 `a6427796…26db`，第三方对应源码沿用官方 v2.2.3 归档 SHA-256 `ead99292…ce48fc`；本地基线提交 `cca8474` 还原后已与 `source-export-manifest.json` 中全部 4,321 项哈希逐一核对一致）。
- **社区先行移植版本**：**Lactone Studio**（简称 LS），由社区贡献者 **`mcardZH`**（<https://github.com/mcardZH>）维护的非官方修改版，仓库 <https://github.com/mcardZH/Lactone-Studio>。我们在本机只读抓取了其公开 `main` 分支文件清单与关键源码/文档进行技术对比，并在本地源码注释、本文件、commit 正文与上游社区链接 PR 中显式声明其贡献。

## 1. 两个版本的定位与客观对比

| 维度 | Lactone Studio（mcardZH） | 本移植版（KevinLu0713） | 简评 / 取舍 |
| :--- | :--- | :--- | :--- |
| **官方基线版本** | `v2.2.1`（发布标识 `v2.2.1-lactone.1`，2026-12-04；更早从 2.0.2/2.0.3 起步，带 `upstream-sync` 增量同步工具） | 官方 **`v2.2.7`**（2026-12-14 发布，修改标识 `2.2.7-kmac.1`） | 我们基线更新（多 6 个补丁版本修复，含周期预优化、PET 模型、CIF 周期轴确认等）；Lactone 有专门的上游同步脚本值得肯定。 |
| **支持平台矩阵** | macOS arm64 + x64（`.app`/`.dmg`）、Windows zip、Linux AppImage / tar.gz | 当前聚焦 **macOS arm64**（Apple Silicon） | Lactone 覆盖面更广。我们代码全部用 `darwin` 守卫，后续要加 Intel x64 主要换对应 Electron/Python 包。 |
| **本地半经验 xTB 与 tblite** | 内置 **macOS 原生 GNU xTB**（含参数库与重编译/重定位清单）、Python 环境含 `tblite` | 未内置本地 xTB（仅本地 RDKit 建模；量化计算走远程 SSH） | **Lactone 明显更强**。其 `xtb-runtime.darwin-arm64.lock.json` 等原生锁适配工程量很大；用户若急需 Mac 本地 xTB，可直接选用 Lactone。 |
| **本地 Python 科学引擎形态** | PyInstaller / 原生冻结 `engine` 二进制（配合 `native-engine.spec`），并解决大量 Mach-O `@rpath`/`@loader_path` 重定位 | `python-build-standalone` **完整未冻结 Python 解释器** + 锁定 pip 依赖，由 `engine.py` 直接启动 | 我们刻意避开 PyInstaller 冻结对动态 import 的 hiddenimports 维护负担，以及 `sys.executable -I -c` 子进程在冻结模式下指向 `engine` 二进制的兼容陷阱（见 `pes_worker.py:626`）。python-build-standalone 本身可重定位，实测拷入 `.app` 后 `import rdkit/ase/spglib` 直接可用。 |
| **MolVec OCR** | 换用 macOS JRE 并放开 `molvec.cjs` 平台校验，支持本地离线 OCR | 未适配（macOS 下不启用，不阻断启动） | Lactone 胜出；我们如实列为边界。 |
| **波函数分析 / Multiwfn** | 支持并自动探测 Homebrew Multiwfn | 走内嵌 Python `engine.py --analysis` / `--orbitals` / `--surface`，外部 Multiwfn 需用户配置路径 | 双方都依赖用户自备 Multiwfn 做部分波函数计算。 |
| **神经网络势（MLIP）** | 适配本地/Conda Python、`SCIYUE_NET_PYTHON`、`.dylib` 动态库与 MPS/CPU 回退 | 不支持本地 PES/MLIP（Windows `pes-runtime.cjs` 有 `win32-x64` 强校验） | Lactone 投入深；本版遵循用户选定范围（建模 + 远程计算），不在未验证情况下硬开 MLIP。 |
| **SSH / Slurm 远程计算** | 修了私钥本机路径校验、Mac 环境选项、Darwin `process-identity` 探针（`sysctl`/`ioreg`/`ps`） | 修了私钥本机路径校验、隐藏 `local/wsl` 环境选项；**未重写本地进程身份探针**（实测任务宿主初始化在打包 `.app` 中正常启动，SSH 远端探针在远端 Linux 执行） | 我们吸取其路线图中发现的真实阻塞点，但省去约 150 行仅用于本机进程沙盒管理的探针代码，降低维护面。 |
| **MCP 与 AI 终端** | 跨平台 HTTP/SSE/stdio MCP 服务、桥接原生工具、去除 `node-pty` 编译依赖的 `AgentTerminal` | 保留官方 `mcpHost`（Mac 下失败内部捕获、标记不可用，不影响主程序） | **Lactone 领先**。我们已实测 MCP 失败不会拖垮主进程，但 Mac 面板能力不如 Lactone 完整。 |
| **测试体系** | 完整 `tests/` 目录（含 `engine-macos.test.mjs`、`package-macos.test.mjs`、`stage-darwin-runtime.test.mjs` 等）与 Vitest workflow | `npm run test:mac`（`node:test`，聚焦我们新增/修改的逻辑：Python 路径与参数、POSIX 私钥前后端校验、环境模式过滤）+ 打包后 `.app` 的 Playwright 端到端验证 | Lactone 测试套件体量更大；我们把可测纯逻辑抽出来做无额外依赖的快速单测，并附带真实 `.app` 启动/引擎验证脚本。 |
| **打包与签名** | 自研 `package-macos.mjs`（930 行）+ `hdiutil` `.dmg` + ad-hoc `--deep` codesign | `@electron/packager`（`asar:false`）+ Inside-Out 精确签名（每个 Helper/Framework 独立封印 + JIT entitlements）+ `.dmg`（`hdiutil`）+ `--norsrc` zip | 在 Lactone `.dmg` 思路上补齐了标准 UTI 声明与嵌套签名一致性修复。 |

## 2. 我们具体“取长补短”借鉴了 Lactone 的哪些点

以下思路均来自 Lactone Studio（作者/维护者 **`mcardZH`**），已按其许可证与本项目原 `LICENSE.txt` 要求保留声明：

1. **本机私钥路径按宿主 OS 判定绝对路径**
   - 出处：Lactone `desktop/task-system/environments.cjs`（`localPath = platform === "win32" ? path.win32 : path.posix` 检查 `privateKeyPath`）及其 `docs/MACOS_PORTING_ROADMAP.md` 第 1、16 行指出的 Windows 盘符硬编码问题。
   - 我们落地：官方 v2.2.7 `desktop/task-system/environments.cjs` 第 81 行原为 `path.win32.isAbsolute`，现改为 `(process.platform === "win32" ? path.win32 : path.posix).isAbsolute`。这直接修复了 Mac 用户无法保存 `/Users/.../.ssh/...` 私钥路径的阻断。
2. **非 Windows 客户端仅展示 SSH / SSH+Slurm 环境选项**
   - 出处：Lactone `src/web/task-system/environment-assistant.ts` 的 `detectClientPlatform` / `isSshOnlyClientPlatform` 及 `EnvironmentSettings.tsx` 的不支持环境提示。
   - 我们的改进：抽出 `availableEnvironmentModes()`（非 Windows 明确返回 `["ssh", "slurm"]`，保留 Slurm 选项不丢），并在前端加载历史 `local`/`wsl` 草稿时显示明确切换提示（Lactone 的 `availableEnvironmentPresets` 只过滤 `connectionKind === 'ssh'`，我们改为显式模式列表避免歧义）。
3. **AI 环境助手的本机私钥示例与说明去 Windows 化**
   - 出处：同上 `environment-assistant.ts` 原示例 `C:\Users\...` 与 `privateKeyPath` 表格文案；由 Lactone 路线图指出路径语义差异后触发核查。
   - 落地：`environmentPathPlaceholder` 按平台返回 `/Users/...`（macOS）、`/home/...`（Linux）或 `C:\...`（Windows）；AI 提示词明确区分“本机私钥路径”和“远端 Linux 路径”。
4. **`.dmg` 布局（`/Applications` 软链接 + 安装说明文本 + `hdiutil create ... UDZO`）与 `.es`/`.sy` 文件关联**
   - 出处：Lactone `scripts/release/package-macos.mjs`（约 875–889 行 `dmgStage` + `Applications` symlink + `hdiutil`）与 `MACOS_PORTING_ROADMAP.md` Phase 3 关于 `CFBundleDocumentTypes` 的建议。
   - 我们的实现：使用 macOS 原生 `hdiutil`（无需安装 electron-builder 等额外重型依赖），并采用现代 macOS 的 `UTExportedTypeDeclarations` + `LSItemContentTypes` 声明 `.es`（Editor）和 `.sy`（Viewer）关联；zip 使用 `--norsrc` 避免 `._*` AppleDouble 文件破坏解压后的代码签名。
5. **规范的“非官方修改版”声明与论文引用/免责结构**
   - 出处：Lactone `README.md` 顶部的第七条例证声明块、第 5–6 节的引用说明（原版必引 + 修改版补充说明）与官方身份免责声明写法。
   - 落地：本仓库 `README.md` 顶部声明块、`scripts/mac/build-macos-app.mjs` 生成的 `安装说明.txt`、GitHub Release 说明与应用内“使用说明与支持范围”（版本/关于信息）弹窗中的 `editionLabel`。
   - 说明：应用户对界面简洁的要求，软件主名称、窗口标题和侧栏版本号保持官方 `Ester Studio v2.2.7` 不变；“非官方修改版”声明按第七条放在关于/版本信息弹窗、发布介绍和 README 中显著展示。

## 3. 我们没有照搬 Lactone 的部分及原因

- **PyInstaller 冻结 `engine` + 重平台锁清单（`native-profile.darwin-arm64.json` 等）**：体量巨大且对 v2.2.7 新增模块容易产生 hiddenimports/子进程解释器问题，违背本版“小改动跟随官方新版本”的目标。
- **Darwin `process-identity`（`sysctl`/`ioreg`/`ps`）完整探针**：我们检索了官方 v2.2.7 源码，`currentIdentity` 在本机非 `win32` 返回 `unknown` 时，任务宿主仍能完成初始化（已在打包 `.app` 冒烟日志中确认无 `TASK_HOST` 崩溃）；本版只走远程 SSH 计算，不需要在本机 `launch`/`stop` 进程树沙盒。
- **重写的跨平台 MCP HTTP/SSE 服务与去 node-pty 终端**：改造面大，留作后续可选方向；如未来要借鉴，同样需保留 `mcardZH` 与 Lactone Studio 的贡献声明。

## 4. 许可与科研引用提醒

- 本修改版整体沿用 `LICENSE.txt`（非商业免费、分发修改版须公开对应源码、不得销售软件副本、不得冒充官方）。
- 发表学术论文时**必须引用原版 Ester Studio（Zixuan Zhang）**；若实际工作流得益于本社区 Mac 移植或 Lactone Studio，可在方法部分一并注明所用移植构建标识与仓库链接（例如 `macOS port based on Ester Studio v2.2.7, community build by KevinLu0713, https://github.com/KevinLu0713/Ester-Studio-Mac`），这属于 `LICENSE.txt` 第八条第 5 款允许“修改者另外准确说明自己的贡献”的合规方式，但不能替代对原版 Ester Studio 的必引。
