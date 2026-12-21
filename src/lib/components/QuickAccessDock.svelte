<script>
	// 快捷访问 Dock：稳定 ID 渲染，支持顶部/底部位置。
	import { _ } from 'svelte-i18n';
	import { displayIcon, remoteIconsAllowed } from '$lib/webext';
	import { presetIconFor } from '$lib/dockIcons';
	import { bookmarkDock, quickAccess, runAction, settings } from '$lib/stores';

	// 只读取当前模式的数据，切换来源时让旧的书签请求失效。
	$: manual = $settings.quickAccessMode === 'manual';
	$: folder = manual ? null : $settings.bookmarkFolderId;
	$: if (manual) void runAction(quickAccess.load);
	$: void runAction(() => bookmarkDock.load(folder));

	// 标题放在滚动区外，避免横向滚动裁掉悬停或键盘焦点提示。
	let nav;
	let availableWidth = 0;
	let contentWidth = 0;
	let hint;
	function showHint(event, title) {
		const rect = event.currentTarget.getBoundingClientRect();
		hint = { title, x: rect.left + rect.width / 2 - nav.getBoundingClientRect().left };
	}

	// 记录每个快捷访问图标是否加载失败，失败的用占位球兜底
	let iconFailed = {};

	// 根据快捷访问模式选择数据来源：bookmark 模式读书签文件夹，否则读手动添加列表。
	// 命中预置域名表且设置开启时则默认替换为本地 dashboard-icons，否则用站点 favicon。
	$: items = ($settings.quickAccessMode === 'bookmark' ? $bookmarkDock.items : $quickAccess).map((it) => ({
		...it,
		icon: displayIcon($settings.usePresetIcons ? presetIconFor(it.url) ?? it.icon : it.icon, $remoteIconsAllowed)
	}));
</script>

{#if items.length > 0}
	<nav
		bind:this={nav}
		aria-label={$_('qaDock.aria')}
		class="fixed left-1/2 -translate-x-1/2 z-40 w-max dock-width glass rounded-[25px] border border-white/20 shadow-[0_8px_32px_rgba(0,0,0,0.3)] {$settings.quickAccessPosition === 'top' ? 'top-5 [--dock-inset:2rem]' : 'bottom-5 [--dock-inset:11rem] sm:[--dock-inset:18rem]'}"
	>
		{#if hint}
			<span
				aria-hidden="true"
				style:left={hint.x + 'px'}
				class="pointer-events-none absolute -translate-x-1/2 max-w-[min(16rem,80vw)] truncate rounded bg-black/80 px-2 py-1 text-xs text-white {$settings.quickAccessPosition === 'top' ? 'top-[calc(100%+6px)]' : 'bottom-[calc(100%+6px)]'}"
			>{hint.title}</span>
		{/if}
		<!-- 列表能放下时保持原有阴影与悬停范围，超宽后才启用滚动和裁剪。 -->
		<div
			bind:clientWidth={availableWidth}
			class:overflow-x-auto={contentWidth > availableWidth}
			class="overscroll-x-contain snap-x scroll-px-5 [scrollbar-width:thin]"
			onscroll={() => (hint = null)}
		>
			<div bind:clientWidth={contentWidth} class="flex w-max items-end gap-3 px-5 py-3">
				{#each items as item (item.id)}
					<a
						href={item.url}
						aria-label={item.title}
						onmouseenter={(e) => showHint(e, item.title)}
						onmouseleave={() => (hint = null)}
						onfocus={(e) => showHint(e, item.title)}
						onblur={() => (hint = null)}
						class="group relative shrink-0 snap-start no-underline"
					>
						<span class="sr-only">{item.title}</span>
						<div
							class="relative w-12 h-12 rounded-lg bg-white/90 flex items-center justify-center shadow-[0_4px_12px_rgba(0,0,0,0.2)] overflow-hidden
							transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover:-translate-y-2 group-hover:scale-110 group-hover:shadow-[0_8px_24px_rgba(0,0,0,0.3)] group-active:-translate-y-1.5"
						>
							<!-- 仅当无图标或图标加载失败时才展示默认图标，避免图标加载成功后仍露出占位球 -->
							{#if !item.icon || iconFailed[item.id + item.icon]}
								<span class="flex items-center justify-center text-[#666]" aria-hidden="true">
									<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
										<circle cx="12" cy="12" r="10"></circle>
										<line x1="2" y1="12" x2="22" y2="12"></line>
										<path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>
									</svg>
								</span>
							{:else}
								<img
									src={item.icon}
									loading="lazy"
									decoding="async"
									alt={item.title}
									class="absolute inset-0 m-auto w-8 h-8 object-contain"
									onload={() => (iconFailed[item.id + item.icon] = false)}
									onerror={() => {
										iconFailed[item.id + item.icon] = true;
										iconFailed = iconFailed;
									}}
								/>
							{/if}
						</div>
					</a>
				{/each}
			</div>
		</div>
	</nav>
{/if}
