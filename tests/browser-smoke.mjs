import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';

// 每次自行启动全新临时配置，绝不连接用户正在使用的浏览器。
const profile = fs.mkdtempSync(join(tmpdir(), 'tstab-browser-test-'));
const clients = [];
const processHandle = spawn(process.env.CHROMIUM_PATH ?? 'chromium', [
	'--headless', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
	'--disable-background-networking', '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0',
	`--user-data-dir=${profile}`, `--load-extension=${resolve('build')}`, 'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'] });
let startupError;
processHandle.on('error', (error) => { startupError = error; });
const exited = new Promise((resolve) => processHandle.once('exit', resolve));
processHandle.stderr.on('data', () => {});
let endpoint;

class CDP {
	constructor(ws) {
		this.ws = ws;
		this.id = 0;
		this.pending = new Map();
		this.errors = [];
		this.requests = [];
		ws.onmessage = e => {
			const m = JSON.parse(e.data);
			if (m.id) {
				const pending = this.pending.get(m.id);
				this.pending.delete(m.id);
				m.error ? pending.reject(m.error) : pending.resolve(m.result);
			} else if (m.method === 'Network.requestWillBeSent') {
				this.requests.push(m.params);
			} else if (m.method === 'Runtime.exceptionThrown') {
				this.errors.push(m.params.exceptionDetails);
			}
		};
	}
 static async connect(url){const ws=new WebSocket(url);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});const client=new CDP(ws);clients.push(client);return client;}
 send(method,params={}){return new Promise((resolve,reject)=>{const id=++this.id;this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}));});}
 async eval(expression){const r=await this.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;}
 async until(expression){for(let i=0;i<100;i++){if(await this.eval(expression))return;await new Promise(r=>setTimeout(r,50));}throw Error('Timeout: '+expression);}
 close(){this.ws.close();}
}
try {
for (let i = 0; i < 200; i++) {
	if (startupError) throw startupError;
	const activePort = join(profile, 'DevToolsActivePort');
	if (fs.existsSync(activePort)) { endpoint = `http://127.0.0.1:${fs.readFileSync(activePort, 'utf8').split('\n')[0]}`; break; }
	if (processHandle.exitCode !== null) throw new Error('Chromium failed to start');
	await new Promise((resolve) => setTimeout(resolve, 50));
}
if (!endpoint) throw new Error('Chromium startup timeout');
const version=await fetch(endpoint+'/json/version').then(r=>r.json());
const browser=await CDP.connect(version.webSocketDebuggerUrl);
async function page(url){const {targetId}=await browser.send('Target.createTarget',{url});let info;for(let i=0;i<20;i++){info=(await fetch(endpoint+'/json/list').then(r=>r.json())).find(p=>p.id===targetId);if(info)break;await new Promise(r=>setTimeout(r,50));}const p=await CDP.connect(info.webSocketDebuggerUrl);await p.send('Runtime.enable');await p.send('Network.enable');await p.send('Network.setBlockedURLs',{urls:['http://*','https://*']});return p;}
const a=await page('chrome://newtab/');
await a.until("document.querySelector('input[aria-label]') && typeof chrome.storage !== 'undefined'");
console.log('newtab',await a.eval('location.href'));
assert.deepEqual(await a.eval('chrome.runtime.getManifest().permissions'), ['storage', 'activeTab', 'bookmarks', 'search']);
assert.equal(await a.eval('typeof chrome.search.query'), 'function');
assert.equal(await a.eval('chrome.runtime.getManifest().default_locale'), 'zh_CN');
assert.equal(await a.eval('chrome.runtime.getManifest().name'), 'TSTab');
const nativeTitle = await a.eval("chrome.i18n.getMessage('actionTitle')");
assert.ok(['添加到快捷访问', 'Add to Quick Access'].includes(nativeTitle));
assert.equal(await a.eval('chrome.runtime.getManifest().action.default_title'), nativeTitle);
assert.ok(await a.eval("chrome.runtime.getManifest().description === chrome.i18n.getMessage('extensionDescription')"));
const base=await a.eval('location.origin');
// 默认小窗口只请求最小图，放大时分别验证高度、宽度与设备像素比。
const wallpaper = "document.querySelector('picture img')?.currentSrc";
let loaderId;
const images = () => a.requests
	.filter(event => event.loaderId === loaderId)
	.map(event => event.request.url.split('/').pop())
	.filter(name => name.startsWith('bg_') || name.endsWith('.jpg'));
async function reloadWallpaper() {
	const origin = await a.eval('performance.timeOrigin');
	a.requests.length = 0;
	({ loaderId } = await a.send('Page.navigate', { url: base + '/newtab.html' }));
	await new Promise(resolve => setTimeout(resolve, 100));
	await a.until(`performance.timeOrigin !== ${origin} && ${wallpaper}?.includes('bg_medium.') && document.querySelector('picture img').naturalWidth > 0`);
}
await reloadWallpaper();
const first = await a.eval(wallpaper);
assert.match(first, /bg_medium\.(jxl|avif|webp)$/);
assert.deepEqual(images(), [first.split('/').pop()]);
const viewport = (width, height, deviceScaleFactor) =>
	a.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false });
await viewport(960, 721, 2);
await a.until(`${wallpaper}?.includes('bg_large.')`);
await viewport(1921, 800, 2);
await a.until(`${wallpaper}?.includes('bg_original.')`);
await viewport(960, 720, 2);
await a.eval('new Promise(resolve => setTimeout(resolve, 350))');
assert.match(await a.eval(wallpaper), /bg_original/);
console.log('wallpaper', images());

// 大窗口冷启动时暂缓空闲任务，确认搜索已可用、最小图已绘制且没有提前请求高清图。
await a.send('Page.enable');
const holdIdle = await a.send('Page.addScriptToEvaluateOnNewDocument', { source: `
	window.requestIdleCallback = callback => { window.runUpgrade = callback; return 1; };
	window.cancelIdleCallback = () => { window.runUpgrade = undefined; };
` });
await viewport(2000, 900, 2);
await reloadWallpaper();
await a.until("typeof window.runUpgrade === 'function'");
assert.ok(await a.eval("document.querySelector('form select:enabled') && getComputedStyle(document.querySelector('picture img')).objectFit === 'cover'"));
assert.deepEqual(images(), [first.split('/').pop()]);
await a.eval('window.runUpgrade()');
await a.until(`${wallpaper}?.includes('bg_original.')`);
assert.deepEqual(images(), [first.split('/').pop(), first.split('/').pop().replace('medium', 'original')]);

// 切换为渐变后，即使先前的回调迟到，也不能恢复默认壁纸。
await a.eval("chrome.storage.local.set({backgroundType:'gradient'})");
await a.until("!document.querySelector('picture')");
await a.eval("chrome.storage.local.set({backgroundType:'preset'}); window.runUpgrade = undefined");
await a.until("typeof window.runUpgrade === 'function'");
await a.eval("window.stale = window.runUpgrade; chrome.storage.local.set({backgroundType:'gradient'})");
await a.until("!document.querySelector('picture')");
const count = images().length;
await a.eval('window.stale()');
assert.equal(images().length, count);
assert.equal(await a.eval("!!document.querySelector('picture')"), false);
await a.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: holdIdle.identifier });
await viewport(960, 720, 2);
await a.eval("chrome.storage.local.set({backgroundType:'preset'})");
await a.until(`${wallpaper}?.includes('bg_medium.')`);

// 模拟前两种格式读取失败，验证浏览器回退到 WebP。
await a.send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', '*bg_medium.jxl', '*bg_medium.avif'] });
await reloadWallpaper();
assert.match(await a.eval(wallpaper), /bg_medium\.webp$/);
const candidates = ['bg_medium.jxl', 'bg_medium.avif', 'bg_medium.webp'];
assert.deepEqual(images(), candidates.slice(candidates.indexOf(first.split('/').pop())));
console.log('fallback', images());

// 高清图全部不可用时，最小图应保持可见。
await a.send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', '*bg_large.*'] });
await viewport(1200, 800, 2);
for (let i = 0; i < 100 && !images().includes('bg_large.webp'); i++) {
	await new Promise(resolve => setTimeout(resolve, 50));
}
assert.ok(images().includes('bg_large.webp'));
assert.match(await a.eval(wallpaper), /bg_medium\.webp$/);
await viewport(960, 720, 2);
await a.send('Network.setBlockedURLs', { urls: ['http://*', 'https://*'] });

// 先读入压缩字节，以全新 Blob URL 单独测量首次解码，排除文件读取与已解码图片缓存。
console.log('medium decode (ms)', await a.eval(`(async () => {
	const result = {};
	for (const format of ['jxl', 'avif', 'webp']) {
		const bytes = await (await fetch('${first}'.replace(/\\.\\w+$/, '.' + format))).arrayBuffer();
		const url = URL.createObjectURL(new Blob([bytes], { type: 'image/' + format }));
		const image = new Image();
		const start = performance.now();
		image.src = url;
		try {
			await image.decode();
			result[format] = Math.round((performance.now() - start) * 10) / 10;
		} catch { result[format] = 'unsupported'; }
		finally { URL.revokeObjectURL(url); }
	}
	return result;
})()`));
// 等待首次迁移写入完成，避免测试数据与初始化的默认设置互相覆盖。
await a.until("chrome.storage.local.get(['locale','quickAccess']).then(value=>value.locale==='browser' && Array.isArray(value.quickAccess))");
assert.equal(await a.eval("chrome.storage.local.get('searchEngine').then(value => value.searchEngine)"), 'default');
// 在 SvelteKit 之前提交搜索，故意占用存储锁来验证首屏独立性和接管。
await a.eval("navigator.locks.request('tstab:storage', () => new Promise(resolve => window.releaseSettings = resolve)); true");
await a.until("typeof window.releaseSettings === 'function'");
const startup = await page('about:blank');
await startup.send('Page.enable');
await startup.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
await startup.send('Page.addScriptToEvaluateOnNewDocument', { source: `
	window.queries = [];
	chrome.search.query = async ({ text }) => { queries.push(text); };
	document.addEventListener('load', event => {
		if (!event.target.src?.endsWith('/first-paint.js')) return;
		const form = document.querySelector('[data-search]');
		const input = form.querySelector('input');
		window.initial = {
			clock: Array.from(document.querySelectorAll('[data-prefill]'), node => node.textContent),
			y: form.getBoundingClientRect().y, input
		};
		input.value = 'early search';
		input.setSelectionRange(2, 4);
		form.requestSubmit();
	}, true);
` });
await startup.send('Page.navigate', { url: base + '/newtab.html' });
await startup.until("window.initial && document.querySelector('[data-search]').onsubmit === null");
const early = await startup.eval("initial.clock");
assert.match(early[0], /^\d{2}:\d{2}$/);
assert.ok(early[1].length > 0);
assert.ok(await startup.eval("document.querySelector('select:disabled') && !document.querySelector('picture,nav') && queries.length === 0"));
await a.eval('releaseSettings()');
await startup.until("document.querySelector('select:enabled') && queries.length");
assert.deepEqual(await startup.eval('queries'), ['early search']);
assert.ok(await startup.eval("initial.input === document.querySelector('form input') && initial.input.selectionStart === 2 && initial.input.selectionEnd === 4"));
assert.equal(await startup.eval("document.querySelector('form').getBoundingClientRect().y - initial.y"), 0);
await startup.eval("initial.input.value = 'second search'; initial.input.form.requestSubmit()");
await startup.until("queries.length === 2");
assert.deepEqual(await startup.eval('queries'), ['early search', 'second search']);
assert.deepEqual(startup.errors, []);
// 对照 c517df6 的截图，确保断点两侧的字号、间距和 DaisyUI 毛玻璃不被启动优化改写。
for (const [width, height, fontSize, offset] of [[900, 720, 64, 156], [1024, 640, 96, 192]]) {
	await startup.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
	const layout = await startup.eval(`(() => {
		const form = document.querySelector('[data-search]');
		const rect = form.getBoundingClientRect();
		return {
			fontSize: getComputedStyle(document.querySelector('[data-prefill]')).fontSize,
			offset: Math.round(rect.y - innerHeight * 0.21),
			width: rect.width, height: rect.height,
			blur: getComputedStyle(form.firstElementChild).backdropFilter
		};
	})()`);
	assert.deepEqual(layout, { fontSize: fontSize + 'px', offset, width: 600, height: 64, blur: 'blur(40px)' });
}
await startup.send('Page.close');
await a.send('Page.bringToFront');

await a.eval("navigator.locks.request('tstab:storage',()=>chrome.storage.local.set({quoteEnabled:false,locale:'en-US',quickAccess:[{id:'a',title:'Alpha',url:'https://github.com/',icon:'',addedAt:1},{id:'b',title:'Beta',url:'https://google.com/',icon:'',addedAt:1}]}))");
await a.until("document.documentElement.lang==='en-US' && document.querySelectorAll('nav a').length===2");
assert.equal(await a.eval('document.title'), 'New Tab');
assert.match(await a.eval("document.querySelector('meta[name=description]').content"), /A clean new tab/);
const b=await page(base+'/newtab.html');await b.until("document.documentElement.lang==='en-US' && document.querySelectorAll('nav a').length===2");
const scriptsBeforeSettings = a.requests.filter(event => event.request.url.endsWith('.js')).length;
await a.eval("document.querySelector('button[aria-label=\"Open settings\"]').focus();document.querySelector('button[aria-label=\"Open settings\"]').click()");
await a.until("document.querySelector('dialog')?.open");
assert.ok(a.requests.filter(event => event.request.url.endsWith('.js')).length > scriptsBeforeSettings);
assert.equal(await a.eval("document.activeElement.closest('dialog')!==null"),true);
assert.ok(await a.eval("document.querySelector('dialog').textContent.includes('Third-party API')"));
// 通过真实页面选择器修改设置，验证另一页面实时同步。
await a.eval("{const s=document.querySelector('dialog select[aria-label=Language]');s.value='zh-CN';s.dispatchEvent(new Event('change',{bubbles:true}));}");
await b.until("document.documentElement.lang==='zh-CN'");
assert.equal(await b.eval('document.title'), '新标签页');
assert.match(await b.eval("document.querySelector('meta[name=description]').content"), /简洁的新标签页/);
assert.ok(await a.eval("document.querySelector('dialog').textContent.includes('第三方 API')"));
await a.until("document.querySelector('dialog select').value==='default'");
assert.equal(await a.eval("document.querySelector('dialog select').disabled"), false);
await b.until("document.querySelector('select')?.value === 'default'");
await a.eval("{const s=document.querySelector('dialog select');s.value='duckduckgo';s.dispatchEvent(new Event('change',{bubbles:true}));}");
await b.until("document.querySelector('select').value === 'duckduckgo'");
assert.equal(await a.eval("chrome.storage.local.get('searchEngine').then(x=>x.searchEngine)"), 'duckduckgo');
// 剪切与拖拽不再被默认复制保护取消。
assert.equal(await a.eval("{const input=document.querySelector('dialog input[type=text]'); const e=new Event('cut',{bubbles:true,cancelable:true}); input.dispatchEvent(e); !e.defaultPrevented;}"),true);
assert.equal(await a.eval("{const handle=document.querySelector('[draggable=true]'); const e=new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:new DataTransfer()}); handle.dispatchEvent(e); !e.defaultPrevented;}"),true);
await a.eval("document.querySelector('button[aria-label=\"下移 Alpha\"]').click()");
await b.until("document.querySelector('nav a')?.getAttribute('aria-label')==='Beta'");
await a.eval("{const s=document.querySelector('#qa-position');s.value='top';s.dispatchEvent(new Event('change',{bubbles:true}));}");
await b.until("getComputedStyle(document.querySelector('nav')).top==='20px'");
await a.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
await a.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
await a.until("!document.querySelector('dialog')");
assert.equal(await a.eval("document.activeElement.getAttribute('aria-label')"),'打开设置');
// 模拟真正的 Chrome 配额拒绝：保存总是乐观成功，界面保留新值且不弹出错误提示。
await a.eval("document.querySelector('button[aria-label=\"打开设置\"]').click()");
await a.until("document.querySelector('dialog')?.open");
const quota = await a.eval(`(async () => {
	const original = chrome.storage.local.set;
	chrome.storage.local.set = (items, callback) => original({ quotaProbe: 'x'.repeat(11 * 1024 * 1024) }, callback);
	try {
		const select = document.querySelector('#qa-position');
		select.value = 'bottom'; select.dispatchEvent(new Event('change', { bubbles: true }));
		await new Promise(r => setTimeout(r, 200));
		return { value: select.value, saved: (await chrome.storage.local.get('quickAccessPosition')).quickAccessPosition, error: !!document.querySelector('dialog [role=alert]') };
	} finally { chrome.storage.local.set = original; }
})()`);
assert.deepEqual(quota, { value: 'bottom', saved: 'top', error: false });
await a.eval("document.querySelector('dialog button[aria-label=\"关闭设置\"]').click()");

// popup 在独立页面加载时也必须读取已保存的固定语言。
await a.eval("chrome.storage.local.set({locale:'en-US'})");
const popup=await page(base+'/popup.html');await popup.until("document.documentElement.lang==='en-US'");
assert.equal(await popup.eval("document.querySelector('h2').textContent"),'Quick Access');
assert.equal(await popup.eval('document.title'), 'Add to Quick Access');
// 模拟无标题的内部页面，确认占位标题与仍显示的状态提示都能随跨页面语言设置刷新。
await popup.send('Page.enable');
const injection = await popup.send('Page.addScriptToEvaluateOnNewDocument', { source: "chrome.tabs.query = async () => [{title:'', url:'edge://settings/'}];" });
await popup.send('Page.reload');
try {
	await popup.until("document.body.textContent.includes('Unknown site') && document.body.textContent.includes('Only HTTP(S) web pages can be added.')");
} catch (error) {
	console.error('popup language diagnostics', await popup.eval("({text:document.body.textContent,query:chrome.tabs.query.toString()})"), popup.errors);
	throw error;
}
await a.eval("chrome.storage.local.set({locale:'zh-CN'})");
await popup.until("document.documentElement.lang==='zh-CN' && document.body.textContent.includes('未知网站') && document.body.textContent.includes('仅支持添加 HTTP(S) 网页。')");
assert.equal(await popup.eval('document.title'), '添加到快捷访问');
assert.equal(await popup.eval("chrome.runtime.getManifest().action.default_title"), nativeTitle);
await popup.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: injection.identifier });
await a.eval("chrome.storage.local.set({locale:'en-US'})");
await a.until("document.documentElement.lang==='en-US'");
// 窄窗口开启一言时，长列表只在 Dock 内滚动，不覆盖右侧操作按钮。
await viewport(360, 640, 1);
await a.eval(`chrome.storage.local.set({
	quoteEnabled: true, quickAccessPosition: 'bottom',
	quickAccess: Array.from({length: 20}, (_, i) => ({
		id: String(i), title: 'GitHub ' + i, url: 'https://github.com/' + i, icon: '', addedAt: 1
	}))
})`);
await a.until("document.querySelectorAll('nav a').length === 20 && document.querySelector('main p')");
assert.ok(await a.eval(`(() => {
	const nav = document.querySelector('nav');
	const scroller = nav.querySelector('div');
	return scroller.scrollWidth > scroller.clientWidth &&
		nav.getBoundingClientRect().right < document.querySelector('[data-settings]').getBoundingClientRect().left &&
		document.documentElement.scrollWidth === innerWidth &&
		getComputedStyle(nav).backdropFilter !== 'none';
})()`));
await a.eval("chrome.storage.local.set({quoteEnabled:false})");
await a.eval("chrome.storage.local.set({quickAccessMode:'bookmark',bookmarkFolderId:'1'})");
await a.eval("Promise.all([chrome.bookmarks.create({parentId:'1',title:'Same 1',url:'https://github.com/'}),chrome.bookmarks.create({parentId:'1',title:'Same 2',url:'https://github.com/'})])");
const previousTimeOrigin = await a.eval('performance.timeOrigin');
await a.send('Page.reload');
await a.until(`performance.timeOrigin !== ${previousTimeOrigin} && Array.from(document.querySelectorAll('nav a')).map(a=>a.textContent.trim()).join(',')==='Same 1,Same 2'`);
assert.equal(await a.eval("Array.from(document.querySelectorAll('nav a')).map(a=>a.textContent.trim()).join(',')"),'Same 1,Same 2');
await a.until("document.querySelector('select')?.value === 'duckduckgo'");
await a.send('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});
await a.eval("document.querySelector('button[aria-label=\"Open settings\"]').click()");
await a.until("document.querySelector('dialog')?.open");
// Tab 不应离开对话框，Esc 在上面已验证焦点恢复。
for (let i = 0; i < 30; i++) {
	await a.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
	await a.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
	assert.equal(await a.eval("!!document.activeElement.closest('dialog')"), true);
}
assert.deepEqual(a.errors,[]);assert.deepEqual(b.errors,[]);assert.deepEqual(popup.errors,[]);
console.log('PASS: extension boot, native locale metadata, storage synchronization, translated metadata/licenses/popup status, dialog focus/Escape, copy/drag, keyboard reorder, Dock position, duplicate bookmarks, optimistic save on quota error and focus recovery; no runtime exceptions');
} finally {
	clients.forEach((client) => client.close());
	processHandle.kill('SIGTERM');
	await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 2000))]);
	if (processHandle.exitCode === null && processHandle.signalCode === null) { processHandle.kill('SIGKILL'); await exited; }
	fs.rmSync(profile, { recursive: true, force: true, maxRetries: 4 });
}
