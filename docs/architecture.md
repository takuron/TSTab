# TSTab 前端架构

## 1 项目与模块边界

TSTab 是 SvelteKit adapter-static 全预渲染的 Chrome/Edge 和桌面 Firefox MV3 新标签页扩展，使用 Svelte 5、Tailwind CSS v4、DaisyUI 5 dark 主题。界面参考 Snow，项目采用 GPL v3。

依赖方向：`routes → components → stores → storage / validation / search → config / types`。组件不直接访问 `chrome.storage`；展示组件使用经典 Svelte store 与 `export let`，DOM 行为只放在组件内。

## 2 目录与职责

| 文件 | 职责 |
| --- | --- |
| `src/lib/config.ts` | 默认设置、存储键、预置图标路径规则（`PRESET_ICON_PATH`）、内置搜索引擎（`SEARCH_ENGINES` 与 `SearchEngine` 类型）、缓存与图片限制 |
| `src/lib/types.ts` | Settings、QuickAccessItem、QuoteCache 等共享类型 |
| `src/lib/webext.ts` | 默认搜索、活动标签页、Firefox 远程图标授权与显示过滤 |
| `src/lib/storage.ts` | 扩展本地存储、开发环境 localStorage、Web Locks 与变更监听 |
| `src/lib/validation.ts` | 设置、URL/图片来源、快捷访问、缓存与配置备份校验；`searchEngine` 取值与内置引擎清单同步 |
| `src/lib/controls.ts` | 表单控件 action，在保存失败时主动恢复已保存值 |
| `src/lib/search.ts` | HTTP(S) URL 校验、搜索输入识别、默认搜索 API 检测与兼容回退 |
| `src/lib/stores.ts` | settings、quickAccess、bookmarkDock、quote、操作错误和导入导出 |
| `src/lib/dockIcons.ts` | 域名与本地 SVG 预置图标映射 |
| `src/lib/licenses.ts` | 设置面板中的第三方许可来源清单 |
| `src/lib/i18n/index.js` | 语言包注册、浏览器语言归一化、设置同步 |
| `src/lib/components/DefaultWallpaper.svelte` | 内置壁纸选图、解码回退、空闲升级与清理 |
| `src/lib/components/SettingsModal.svelte` | 原生模态 dialog、设置、背景、快捷访问编辑、导入导出 |
| `src/lib/components/SearchBar.svelte` | 搜索输入与原生 select 引擎选择器 |
| `src/lib/components/QuickAccessDock.svelte` | 按稳定 ID 渲染手动条目或书签，支持顶部/底部位置 |
| `src/lib/components/Security.svelte` | 复制保护，放行输入、设置、按钮、链接与拖拽 |
| `src/lib/components/TimeDisplay.svelte` / `QuoteCard.svelte` | 时间日期、一言展示 |
| `src/routes/+layout.svelte` | 全局样式、html lang、存储变更监听、错误提示 |
| `src/routes/newtab/+page.svelte` | 初始化本地数据，组装新标签页与按需加载一言 |
| `src/routes/popup/+page.svelte` | 加载语言偏好，读取当前标签页并管理快捷访问 |
| `static/first-paint.js` | 读取新标签页预渲染标记，提前填充本地时间、日期并暂存接管前的操作 |
| `static/_locales/zh_CN/messages.json` / `en/messages.json` | 浏览器与商店识别的扩展名称、描述及工具栏标题 |
| `scripts/extension-locales.mjs` | 校验原生语言目录、默认语言、消息引用与描述长度，供构建和测试复用 |
| `tests/helpers.mjs` / `regressions.test.mjs` / `i18n.test.mjs` / `browser-smoke.mjs` | 独立页面上下文、共享锁/存储模拟、翻译完整性检查及临时 Chromium 界面回归 |

## 3 存储与并发

`isExtension()` 判断 `chrome.storage.local` 是否可用；Chrome/Edge 与 Firefox 使用 `chrome.storage.local`，本地开发使用 localStorage 的 `tstab:local` JSON 快照，兼容读取旧的逐键数据。单快照写入确保开发环境配额失败时不产生半份配置。

所有写入，以及涉及旧数据的读取—修改—写入，使用同一个同源 Web Lock：`tstab:storage`。锁作用于同一扩展的所有页面，popup 和新标签页共享。生产扩展及 localhost 均支持该 API；不支持 Web Locks 的环境不会使用不安全的无锁写入。

- `StorageManager.transaction(action)` 给回调提供 `get/getMultiple/getAll/set/setMultiple/removeMultiple`，回调内使用此接口，不得嵌套调用加锁的公共方法，也不得等待网络。
- Chrome 回调检查 `runtime.lastError` 并拒绝 Promise；页面状态在成功提交后才更新。
- `settings.load()` 在锁内按 `DEFAULT_CONFIG` 的键批量读取并修复缺失/异常字段，扩展端不读取快捷访问和一言缓存；`settings.save(partial)` 校验增量设置后先乐观更新界面，再在锁内合并最新快照、只写指定字段，仅当合并结果与乐观界面不同步时才重新刷新界面。保存失败不回退、不报错，保持乐观界面。
- `quickAccess.load()` 在锁内规范化旧数据、补充稳定 ID；增删改排序均重新读取最新列表。
- 布局挂载时调用 `startStorageSync()`，通过 `StorageManager.subscribe()` 监听 Chrome storage 或开发环境 storage 事件，重新加载受影响的 store；布局销毁时清理监听。
- 用户事件通过 `runAction()` 捕获失败，`operationError` 保存翻译键；页面及设置 dialog 显示可关闭的错误提示。设置保存自身不抛错，失败时保留乐观界面，因此不触发该提示。

新增设置项时同步 DEFAULT_CONFIG、STORAGE_KEYS、Settings、validation.ts 的字段校验、UI 和双语文案。

## 4 快捷访问与书签

`QuickAccessItem { id, title, url, icon, addedAt }`：手动条目使用 UUID，编辑 URL 或排序时不改变 ID。旧版缺少 ID 的条目在加锁加载时迁移。所有入口统一校验 HTTP(S) 地址并规范化 URL，手动添加/编辑禁止重复 URL。

- `quickAccess.add(item)`：传入无 ID 的条目，返回是否新增。
- `remove(id)` / `updateItem(id, { title, url })` / `reorder(fromId, toId)`：按 ID 定位，不接受旧的数组下标；目标删除后不误操作其他条目。编辑冲突报错，重复 URL 返回 false。
- `bookmarkDock.load(folderId)`：读取文件夹直接子书签，过滤非 HTTP(S) 链接，ID 使用 `bookmark:${bookmark.id}`，重复 URL 的书签可同时展示；请求序号避免旧文件夹的异步结果覆盖新选择。
- `bookmarkDock.listFolders()`：返回文件夹路径列表；非扩展环境返回空。
- 书签在新标签页打开、模式/文件夹变化时重新读取；编辑浏览器书签后可重新打开标签页查看。
- Dock 使用 `quickAccessPosition` 决定顶部/底部，按域名匹配本地 SVG，未命中回退 favicon。
- 设置中支持拖拽排序及上移/下移按钮，键盘用户无需依赖拖拽。

## 5 配置导入导出

备份格式维持 `{ version: '1.0', exportTime, exportDate, config }`，兼容原先导出的 1.0 备份。

`exportBackup()` 在锁内生成已知字段的快照。`validateBackup()` 在写入之前校验版本、普通对象、已知键、字段类型/枚举、数组元素、时间戳、图片来源、URL 协议和重复 ID/URL；未知版本、未知配置键与无效字段均拒绝。导入文件上限 10 MiB，本地图片上限 5 MiB；base64 图片具有相应编码大小限制，单个列表最多 2000 项。

`importBackup(data)` 再次校验后一次 `setMultiple`，缺失设置恢复默认值、缺失列表恢复空列表、缺失一言缓存恢复空缓存。验证失败不写入，Chrome 配额失败不更新界面。新缓存 revision 使导入前发出的网络响应失效。成功后刷新设置与快捷访问；其他页面通过存储事件同步。

## 6 一言

采用两个缓存位与 active 使用标记。切换与 shownAt 在本地事务中先保存，网络补充不直接更新展示。网络锁独立于存储锁，请求具有超时、响应校验和 revision 校验，避免并发刷新或清空/导入后的迟到请求覆盖新内容。详见 [一言文档](quote_api.md)。

## 7 MV3 构建与网络

- `static/manifest.json` 是清单来源；权限为 `storage / activeTab / bookmarks / search`，host permission 仅包含一言域名。
- popup 通过用户点击工具栏 action 获得当前标签页的临时访问权，不再申请广泛的 `tabs` 权限；不支持加入浏览器内部页等非 HTTP(S) 地址。
- 必须使用 `pnpm run build`：Vite 预渲染 `/newtab` 与 `/popup`，随后 patch-manifest.mjs 将 HTML 内联脚本外部化到 `build/app/bootstrap/`，移除 modulepreload，写入 `script-src 'self'; object-src 'self'`。
- `kit.appDir = 'app'` 避免使用保留目录名 `_app`，`paths.relative = false`；禁止手工修改 build。原生扩展本地化的 `_locales` 是允许的特殊目录，须随静态资源复制进产物。构建补丁调用 `validateExtensionLocales()` 验证最终产物，缺少中文声明或消息引用时构建失败。
- 运行时脚本与语言包全部本地打包；运行时依赖包含 Svelte 和 svelte-i18n 及其传递依赖。
- 一言使用 HTTPS JSON API；URL 背景、未命中预置图标的 favicon 会请求相应第三方。没有第三方分析或远端上报。
- 初始化设置时检测 `chrome.search.query` 是否存在，无需发送测试查询。缺少有效的搜索设置时，支持该 API 的浏览器保存「默认」，其他环境保存 Bing。已有有效设置和备份中的搜索设置原样保留。选中「默认」时通过该 API 使用浏览器当前配置的搜索引擎，API 缺失时回退至 Bing。用户手动选择的引擎保存在本机，之后直接使用该引擎的查询地址。输入网址直接打开；API 执行失败显示操作错误。

### 双平台约定

- `pnpm run build` 完成 Chromium 的 CSP 和脚本处理后，复制到 `build-firefox/`，仅额外写入 `browser_specific_settings.gecko`。运行时代码和静态资源相同，两个目录独立校验原生语言包。Firefox 最低桌面版本 140，对应内置数据授权机制。
- Firefox 扩展页使用 `browser.search.query` 和 `browser.tabs.query` 的 Promise 接口，Chromium 使用原有 `chrome` 接口。书签和存储继续共用回调实现。书签文件夹 ID 是不透明字符串，数字 ID 和 Firefox GUID 均可保存及导入。找不到对应目录时在设置中提示重新选择。
- Firefox 对远程图标使用可选的 `browsingActivity` 和 `bookmarksInfo` 授权。仅当两者均获准，Dock、设置和弹窗才显示远程图标。授权由 Firefox 保存，响应权限变化，读取失败或尚未完成时仅显示内置图标、图片数据或占位图。备份不含授权状态。Chromium 沿用原有逻辑。
- `tests/firefox-smoke.py` 使用 Marionette 验证最终 Firefox 构建，和 Chromium 测试共用同一次构建。

## 8 样式与可访问性

使用 app.css 设计令牌、`.glass / .glass-strong`、Tailwind 与 DaisyUI dark。html 深色兜底、body 透明；popup 专属样式通过 `body:has([data-popup])` 放在 app.css。

设置使用原生 `dialog.showModal()`：浏览器限制背景交互、圈定焦点并支持 Esc；关闭后恢复打开按钮焦点。保持原毛玻璃样式。复制保护不拦截设置或可编辑内容，不取消 dragstart。项目不再包含自定义光标组件。

## 9 国际化

所有 UI 文案通过 svelte-i18n `_` 获取，语言包同时维护 zh-CN 与 en-US；组件必须使用 `$_`，不能重命名自动订阅标识。

**当前库的插值参数名是 `values`**：`$_('msg.importConfirmWithDate', { values: { time } })`，不得使用 `vars` 或顶层 `{ time }`。

语言偏好 `browser / zh-CN / en-US`；`resolveLocale()` 将浏览器 `en` 和全部 `en-*` 归一到 en-US，其他语言回退 zh-CN。固定语言直接使用。设置及 popup 均加载持久化偏好；模块订阅仅在实际语言变化时更新 locale，布局同步 html lang。一言缺省内容由翻译 store 派生，切换语言即时更新。

页面描述、页面标题、许可说明及 popup 占位标题/状态提示随界面语言更新。popup 保存翻译键而不是已翻译文本，避免跨页面切换语言后残留旧文案。备份的 `exportDate` 按界面语言格式化；导入确认优先用标准 `exportTime` 按当前界面语言显示，兼容旧备份的 `exportDate`。一言 API 返回的正文、作者与出处保留原文，不做翻译。

浏览器与商店使用独立的原生本地化：manifest 的 `default_locale` 为 `zh_CN`，`name / description / action.default_title` 使用 `__MSG_*__` 引用。`static/_locales/zh_CN` 对应界面 `zh-CN`，`static/_locales/en` 对应界面 `en-US` 并覆盖英文地区变体。原生元数据由浏览器语言决定，设置中的语言偏好只影响扩展页面。新增语言需同步 `scripts/extension-locales.mjs` 的映射、界面注册、设置校验及完整语言包。

`tests/i18n.test.mjs` 检查双语键与插值参数、实际消息格式化、组件静态文案/可访问性属性、动态翻译引用、原生清单与构建失败分支。

## 10 新标签页首屏

### 构建与首次绘制

新标签页只有一份 Svelte 模板。SvelteKit 在构建时预渲染时钟、搜索表单、设置按钮和启动渐变。沿用完整的 DaisyUI dark 样式和外部样式表，保留 `.glass` 的原有层叠效果。主体顶部间距为 21vh，时钟在 lg 断点前后分别为 64 px 和 96 px，日期行高分别为 28 px 和 32 px。预填充前按对应行高占位，时钟、搜索框与一言之间保留原有的 56 px 间距。

当前时刻取决于打开页面的时间和本机时区。按 `TimeDisplay.svelte` 的写法，在仅包含文本的元素上用 `data-prefill` 声明 `Intl.DateTimeFormat` 选项，Svelte 接管时复用同一组选项。例如：

```svelte
<div data-prefill={JSON.stringify(timeFormat)}>{now ? clock.format(now) : ''}</div>
```

`+page.svelte` 通过 `svelte:head` 引入带 `defer`、`blocking="render"` 的本地脚本 `first-paint.js`。解析完 HTML 后，它按文档初始语言填入本地时间与日期，无需读取存储。扩展构建将 SvelteKit 启动脚本外部化并标记为 `defer`，按文档顺序在预填充之后运行。接管后由 Svelte 更新时钟和语言，初始文档为简体中文，英语用户在语言初始化后切换。

### 交互与附属内容

- 启动脚本为 `data-search` 表单和 `data-settings` 按钮暂存操作标记。用户输入和选区保留在原生控件内。框架接管后移除临时处理器，待设置就绪再执行待提交的搜索，继续编辑会取消待提交操作。设置面板在首次点击时动态导入。
- 设置就绪后立即启用搜索引擎选择器并应用壁纸。下一任务动态加载 Dock，手动模式读取快捷访问，书签模式读取选定文件夹。仅超宽列表在 Dock 内横向滚动，普通列表保留阴影和悬停范围。窄窗口下右侧按钮纵向排列以避开 Dock，图标使用浏览器懒加载。仅在一言开启时动态导入展示组件、读取缓存，首次网络补充在空闲时进行。
- 首屏无入场动画。启动渐变使用 `--bg-startup`，用户选择的渐变仍为 `--bg-gradient`。

### 壁纸

- `DEFAULT_CONFIG.backgroundImage` 保留原 JPG 路径作为内置壁纸标识，兼容旧设置和备份。渐变模式优先，`backgroundStyle` 仅为 URL 或上传等自定义图片生成 CSS。默认壁纸使用同名目录里的 `bg_medium`、`bg_large`、`bg_original`，由 `picture` 按 JPEG XL → AVIF → WebP 选择支持的格式，解码失败再试下一种。全部失败则保留已显示的图片或渐变。
- 所有窗口先用 1920 × 1440 居中覆盖。最小图先插入页面，允许浏览器渐进绘制，是否显示中间画面由解码器和读取速度决定。预览绘制后，页面可见时空闲升级。宽、高分别乘以设备像素比，两者都不超过最小图时无需升级，两者都不超过 3840 × 2880 时用该档，其余使用 5184 × 3888。目标图解码后一次替换，窗口或像素比变化稳定 200 ms 后重新判断，只升不降。切换背景和卸载时取消调度并忽略迟到的解码结果。
