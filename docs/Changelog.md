# Changelog

本文件记录用户可感知的版本级变更。LLM 的逐条工作日志见根目录 `llm_log.txt`（由 `llm_log.py` 维护）。

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循语义化版本。

## [Unreleased]

## [1.0.2] - 2026-11-30

### Changed

- Chrome 和 Edge 恢复手动切换搜索引擎，记住所选引擎。选择「默认」时使用浏览器搜索 API

## [1.0.1] - 2026-11-27

### Fixed — 新标签页搜索

- 新增「默认」搜索模式。支持浏览器搜索 API 时，关键词使用浏览器当前配置的搜索引擎；API 不可用时，新安装使用 Bing
- 同步更新中英文隐私政策

### Changed — 一言默认设置与隐私说明

- 新安装的一言功能默认关闭，用户可在设置中开启；保留已有用户保存的开关选择
- 同步中英文隐私政策与一言文档，说明默认关闭、请求触发条件及导入配置行为

### Fixed — 商店语言与国际化

- 增加简体中文和英文原生语言包、默认中文声明及 manifest 消息引用，修复 Edge 商店无法识别中文的问题
- 页面描述、第三方 API 说明、弹窗占位标题和状态提示随界面语言更新，备份日期按当前界面语言显示；一言正文与出处保留原文
- 增加翻译键、插值、硬编码文案和原生语言声明回归检查，构建时校验最终扩展包的语言声明

## [1.0.0] - 2026-09-03

### Fixed — 发布前代码审计

- 重写网址识别，消除正则回溯卡顿，支持查询参数、端口与大写协议
- 存储写入使用跨页面锁与增量设置，快捷访问迁移稳定 ID，修复多页面覆盖数据和排序后误操作
- 设置保存改为乐观更新：先按改动刷新界面，仅当与快照合并结果不同步时才校准，保存失败不再弹出错误提示
- 严格校验配置版本、字段、列表、URL、缓存与文件大小，兼容旧 1.0 备份
- 一言先保存离线轮换，增加请求超时、网络去重与 revision 校验，阻止迟到响应覆盖清空或导入的缓存
- 修复重复 URL 书签渲染、编辑重复 URL、popup 固定语言、英文地区变体与日期插值
- 复制保护放行输入、设置与拖拽；设置采用原生模态对话框，增加键盘排序按钮与 Dock 顶部/底部选择
- 移除多余 tabs 权限，使用 activeTab 读取用户触发的当前页面
- 新增代码审计回归测试，并修正文档中的 CSP、语言插值和已删除光标描述


### Fixed

- 修复新标签页搜索引擎下拉框过宽：改为按当前选中项自适应宽度


### Added

- 构建产物附带 GPL 正文、实际打包依赖的第三方许可及素材声明，缺失依赖许可正文时阻止构建
- 新增 `docs/privacy.html` 中英双语隐私政策单页，可直接通过 GitHub Pages 提供；说明本地数据、权限、第三方连接及删除方式
- 新增 DuckDuckGo、Startpage、搜狗三个搜索引擎，设置面板与引擎校验随内置列表同步

- 更新扩展和工具栏品牌图标为浅蓝色「新视野」设计，提供压缩后的 16/48/128 像素 PNG、1024 像素源图与可编辑 SVG 版本
- 设置面板「关于」区新增独立的「开源许可」小节：以紧凑的单行分组罗列运行时依赖 / 构建工具 / 引用素材，逐项以圆点分隔并在括号内标注许可与 Copyright，另说明本项目 GPL v3 许可；新增 `src/lib/licenses.ts` 集中维护该清单
- 修复预置图标域名匹配不准确的问题：映射改为带完整 TLD 的域名，并按「全域名或任意子域」通配匹配（如 chat.deepseek.com、app.ubuntu.com、gemini.google.com 均能正确命中），更具体子域优先；域名按类型注释分组排序
- 快捷访问预置图标：内置常见站点（Google/百度/Bing/GitHub/哔哩哔哩/YouTube 等）的 dashboard-icons 图标，命中域名时默认替换 Dock 图标（本地 SVG，无网络请求）
- 预置图标扩充：新增 AI 助手（OpenAI/ChatGPT/Gemini/Grok/DeepSeek/Z.ai/Claude/Perplexity/通义千问/Kimi 等）、设计（Figma/Behance/Excalidraw/Framer）、云服务商（Vercel/DigitalOcean/Azure/Netlify/Railway 等）、动漫（Pixiv/Crunchyroll/MangaDex）、音乐（Apple Music/YouTube Music/Deezer）与多邻国等 30+ 站点
- 预置图标扩充：新增 Google 在线服务（Gmail/翻译/云端硬盘/文档/表格/日历/地图/相册/Talk）、邮件服务（Proton/Tuta/Fastmail/iCloud/Zoho）、流媒体（Disney+）、在线服务（Bitwarden/DeepL/Dropbox/Box/OneDrive/Mastodon/Signal）、游戏平台（Epic/PlayStation/Xbox）以及大量 Linux 发行版官网（Ubuntu/Debian/Arch/Fedora/Alpine/Mint/Manjaro 等）；本地自托管软件（Docker/K8s/Nextcloud/Syncthing 等）不内置，走站点 favicon
- 设置面板快捷访问区新增「使用预置图标」开关（默认开启），关闭后 Dock 回退使用站点 favicon
- 快捷访问新增「主菜单模式」：可支持从「书签文件夹」读取链接展示为 Dock，且仅显示该文件夹的直接书签（不递归子文件夹）
- 设置面板快捷访问区新增数据来源切换（手动添加 / 书签文件夹）与书签文件夹下拉选择
- manifest 新增 `bookmarks` 权限，用于读取用户书签
- 国际化（i18n）：接入 `svelte-i18n`，全站文案改为多语言（简体中文/英文）响应式输出
- 设置面板新增「语言」选项：跟随浏览器 / 简体中文 / English，切换即时生效
- 新增语言包 `src/lib/i18n/locales/zh-CN.json` 与 `en-US.json`
- 日期与一言兜底文案按当前语言本地化
- 自定义背景新增「默认图片」模式
- 使用图片背景时叠加一层暗色调覆盖层，提升文字可读性

### Fixed

- 修复快捷访问 Dock 已有图标时仍默认显示占位图标的问题
- 关闭每日一言时隐藏右下角刷新按钮
- 背景设置中移除独立的「恢复默认背景」按钮（改用类型单选恢复）
- 微调时间/搜索区域垂直位置

### Added

- 实时时间与日期显示（每秒刷新）
- 智能搜索：百度 / Google / Bing 多引擎，自动识别网址直达
- 每日一言：一言 API，支持类型筛选与本地缓存（1 小时）
- 自定义背景：默认渐变 / 本地图片 / URL 图片三种模式
- 快捷访问 Dock：增删改、拖拽排序、顶部/底部位置切换
- 设置面板：背景、搜索引擎、一言、复制保护、配置导入/导出
- 工具栏弹窗：一键将当前标签页加入/移出快捷访问
- 自定义圆点光标与毛玻璃 UI
- MV3 CSP 自动补丁脚本（`scripts/patch-manifest.mjs`）
