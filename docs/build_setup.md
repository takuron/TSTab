# 构建与扩展环境说明

## 1 前置要求

- Node.js（建议 LTS 版本）
- pnpm（仓库含 `pnpm-lock.yaml`，优先使用 pnpm；npm 亦可）
- Python 3（仅用于执行 `llm_log.py` 变更日志脚本，见 `llm_readme.md` 第 3.2 节）

## 2 常用命令

```bash
pnpm install        # 安装依赖
pnpm run dev        # 本地开发（网页预览）
pnpm run build      # 同时构建 build/ 和 build-firefox/
pnpm run preview    # 预览构建产物
pnpm run test       # 运行代码审计回归测试
pnpm run check      # svelte-check 类型检查（每次编码任务后必须通过）
```

## 3 本地开发（网页预览）

```bash
pnpm install
pnpm run dev
```

打开 `http://localhost:5173/newtab` 与 `http://localhost:5173/popup` 预览。

> 注意：`chrome.*` 扩展 API 仅在扩展环境可用。开发调试时 `StorageManager` 会自动降级存入浏览器 `localStorage`（见 `docs/architecture.md` 第 4 节）。

## 4 构建浏览器扩展

```bash
pnpm run build
```

Chrome 和 Edge 产物输出到 `build/`，桌面 Firefox 140+ 产物输出到 `build-firefox/`，包含 `manifest.json`、`newtab.html`、`popup.html` 及静态资源。

扩展的原生语言由 `build/_locales/zh_CN/messages.json`、`build/_locales/en/messages.json` 和 manifest 中的消息引用共同声明，默认简体中文。构建会校验这些声明，缺失时直接失败。

客户端构建通过 `scripts/bundled-licenses.mjs` 从实际打包模块收集第三方许可，并纳入 Tailwind/DaisyUI 的样式许可；产物附带项目 `LICENSE`、`THIRD_PARTY_LICENSES.txt` 与 `licenses/bundled-packages.json`。素材声明及许可正文由 `static/NOTICE.txt` 和 `static/licenses/` 提供。插件只读取本机已安装包，缺失许可正文时构建失败；不在构建期间联网下载许可。引入新素材或变更来源时需同步更新相应声明。

**必须通过此命令构建**：它会自动执行 `scripts/patch-manifest.mjs`，将 SvelteKit 预渲染页面的内联脚本外部化到 `app/bootstrap/` 并写入 MV3 CSP（详见 `docs/architecture.md` 第 6 节）。注意：Chrome 扩展不允许一般资源使用 `_` 开头的文件/目录名（原生 `_locales` 等保留目录除外），因此产物目录为 `app/`（由 `svelte.config.js` 的 `kit.appDir` 控制），禁止手改 `build/` 目录下的文件。

### 商店发行归档

完成构建和回归测试后，从项目根目录运行 `python3 scripts/package-release.py --store chrome`。将目标替换为 `edge` 或 `firefox` 可生成相应商店的 ZIP。默认目录为 `release-materials/<版本>/<商店>/`，已有文件拒绝覆盖；另存时使用 `--output-dir`。每个目标均生成扩展 ZIP、源码 ZIP、SHA-256 校验清单和发行记录。

Chrome 额外生成 `TSTab-<版本>-chrome.crx`。启用经过验证的 CRX 上传后，用这个文件更新商店。需要 OpenSSL、Chromium（可设置 `CHROMIUM_PATH`）和本地私钥 `release-materials/crx-signing/TSTab-private.pem`。脚本先核对公钥指纹，再调用 Chromium 签名、验签并逐文件核对内容。私钥不随源码分发，普通构建、Edge 和 Firefox 打包无需私钥。

## 5 加载到浏览器（开发者模式）

1. 打开扩展管理页：Chrome `chrome://extensions/` / Edge `edge://extensions/`
2. 开启右上角「开发者模式」
3. 点击「加载已解压的扩展程序」，选择 `build/` 目录
4. 打开新标签页即可看到新界面；点击工具栏扩展图标可使用「添加到快捷访问」弹窗

Firefox 打开 `about:debugging#/runtime/this-firefox`，点击「临时载入附加组件」，选择 `build-firefox/manifest.json`。首次打开新标签页时确认保留更改。临时扩展会在退出浏览器时移除。远程站点图标默认关闭，可在快捷访问设置中授权；导入其他浏览器的备份后，请检查书签文件夹选择。

## 6 调试技巧

- 修改代码后需重新 `pnpm run build` 并在扩展管理页点击「重新加载」才能生效。
- newtab 页面可通过右键「检查」打开 DevTools；popup 可在弹窗上右键「检查」。
- 存储数据可在 DevTools Console 中通过 `chrome.storage.local.get(null, console.log)` 查看。

## 7 回归测试

运行 `pnpm run test`、`pnpm run check` 与 `pnpm run build`。回归测试使用独立 store 上下文和共享锁/存储模拟，并验证实际 svelte-i18n 插值。浏览器验收应加载最终 build，覆盖多页面保存、popup 固定语言、导入失败、离线一言、重复书签和设置 dialog 的 Tab/Esc/焦点恢复。开发模式须使用 localhost 或 HTTPS，保证 Web Locks 可用。

可执行的 Chromium 冒烟测试：先 `pnpm run build`，再运行 `pnpm run test:browser`。需要系统安装 Chromium（可用 `CHROMIUM_PATH` 指定可执行文件）以及本机调试端口访问权限。脚本自行创建临时浏览器配置并在结束后删除，只操作其中的测试书签与存储，不连接日常使用的浏览器。涵盖原生 dialog 的 Tab/Esc/焦点、跨页面保存、复制/拖拽、键盘排序、重复书签、popup 语言与真实存储配额错误后的控件回退。

### 桌面 Firefox 验证和源码复现

从源码包根目录执行 `pnpm install --frozen-lockfile`、`pnpm run build`。本次验证使用 Node.js 26.15.1、pnpm 12.29.0。比较 `build-firefox/` 内文件与待审 ZIP 根目录，包含两套原生语言文件、许可及静态素材。打包应将目录内容直接放到 ZIP 根目录。可使用 `web-ext lint --source-dir build-firefox` 检查。正式签名使用固定 ID `tstab@takuron`，发布后保持不变。

使用 web-ext 10.10.0 检查时有两项已知警告。Android 140 不支持数据授权声明，本项目仅面向桌面 Firefox，提交时只选择桌面。打包后的 `innerHTML` 赋值来自 Svelte 的 `src/internal/client/dom/reconciler.js` 模板创建逻辑，项目组件未使用 `{@html}`。升级依赖后需重新核对警告来源。

先构建，再运行 `pnpm run test:firefox`。依赖 Python 3 和 Firefox，可用 `FIREFOX_PATH` 指定可执行文件。脚本使用独立临时配置及本机 Marionette 端口，开启浏览器界面调试以打开真实新标签页。通过不可用的本机代理阻断外部 HTTP(S)，仅检查搜索导航目标。验证新标签页接管、默认搜索、壁纸、书签 GUID 保存与重新加载、未授权图标、跨页同步和弹窗内部页提示。手动验收还需在普通网站上点击工具栏按钮添加/移除快捷访问，验证图标授权对话框、撤销授权及在线一言请求。

### 首屏与默认壁纸验证

浏览器测试会在 SvelteKit 接管前提交搜索并占用存储锁，验证时钟与日期已填入、输入节点和选区保留、搜索框纵向位移为零，以及设置就绪后搜索只执行一次。在 900 × 720、1024 × 640 两种视口对照历史版本检查时钟字号、搜索框尺寸与位置、毛玻璃样式，另以窄窗口检查长 Dock 滚动和浮动按钮间距。预填充标记与启动顺序见 [架构第 10 节](architecture.md#10-新标签页首屏)。

`pnpm run test:browser` 还会检查最小图优先、设备像素比与跨档升级、缩小不降档、旧任务失效、格式回退、高清图失败时保留预览及首次打开设置时的脚本请求。

2026-12-21 在 Chromium 159 无头模式下，使用三次独立浏览器启动测量 1920 × 1440 素材。每次先读取压缩字节，再创建新的 Blob URL，计时从设置图片地址到 `image.decode()` 完成。三次中位数为 JPEG XL 72.6 ms、AVIF 61.4 ms、WebP 56.8 ms。数据仅供本机参考，不包含磁盘读取或页面绘制，实际加载仍按 JPEG XL → AVIF → WebP 选择。
