import { readable } from 'svelte/store';
import { PRESET_ICON_PATH } from './config';

// Firefox 的 Promise 接口与 Chromium 的回调接口可以并存。只在扩展页取原生对象。
type DataPermissions = { data_collection: string[] };
type FirefoxApi = {
	tabs: typeof chrome.tabs;
	search: typeof chrome.search;
	permissions: {
		getAll(): Promise<Partial<DataPermissions>>;
		request(details: DataPermissions): Promise<boolean>;
		remove(details: DataPermissions): Promise<boolean>;
		onAdded: chrome.events.Event<() => void>;
		onRemoved: chrome.events.Event<() => void>;
	};
};
const firefox = globalThis.location?.protocol === 'moz-extension:'
	? (globalThis as typeof globalThis & { browser: FirefoxApi }).browser : undefined;

/** 浏览器默认搜索接口，网页预览时可能不存在。 */
export const searchApi = firefox?.search ?? (typeof chrome !== 'undefined' ? chrome.search : undefined);

/**
 * 在用户打开工具栏弹窗时读取当前窗口的活动标签页。
 * @returns 活动标签页，窗口中没有标签页时为 undefined
 */
export async function activeTab(): Promise<chrome.tabs.Tab | undefined> {
	const [tab] = await (firefox?.tabs ?? chrome.tabs).query({ active: true, currentWindow: true });
	return tab;
}

/** Firefox 在浏览器中单独管理远程图标授权，授权不随配置备份迁移。 */
export const needsIconConsent = Boolean(firefox);
const iconPermissions = { data_collection: ['browsingActivity', 'bookmarksInfo'] };

/** 当前页面是否允许请求远程图标。Firefox 读取权限期间默认禁止访问。 */
export const remoteIconsAllowed = readable(!needsIconConsent, (set) => {
	if (!firefox) return;
	const { permissions } = firefox;
	let revision = 0;
	// 其他页面或扩展管理页撤销授权时，同步更新所有图标入口。
	function refresh() {
		const current = ++revision;
		permissions.getAll().then(({ data_collection }) => {
			const allowed = iconPermissions.data_collection.every((key) => data_collection?.includes(key));
			if (current === revision) set(allowed);
		}).catch(() => {
			if (current === revision) set(false);
		});
	}
	permissions.onAdded.addListener(refresh);
	permissions.onRemoved.addListener(refresh);
	refresh();
	return () => {
		revision++;
		permissions.onAdded.removeListener(refresh);
		permissions.onRemoved.removeListener(refresh);
		set(false);
	};
});

/**
 * 在用户点击开关时申请或撤销 Firefox 的远程图标授权。
 * @param enabled 是否允许加载远程图标
 * @returns 浏览器完成处理后的 Promise
 */
export async function setRemoteIcons(enabled: boolean): Promise<void> {
	if (!firefox) return;
	if (enabled) await firefox.permissions.request(iconPermissions);
	else await firefox.permissions.remove(iconPermissions);
}

/**
 * 限制未经授权的远程图标，保留已校验的内置路径和本地图片数据。
 * @param icon 经过图片来源校验的图标地址
 * @param allowed 是否允许访问远程站点
 * @returns 可显示的地址，空串表示使用占位图
 */
export function displayIcon(icon: string, allowed: boolean): string {
	return allowed || PRESET_ICON_PATH.test(icon) || icon.startsWith('data:image/') ? icon : '';
}
