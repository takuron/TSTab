<script>
	// 新标签页入口：加载本地状态并组装展示组件。
	import { onMount } from 'svelte';
	import { _ } from 'svelte-i18n';
	import SearchBar from '$lib/components/SearchBar.svelte';
	import Security from '$lib/components/Security.svelte';
	import DefaultWallpaper from '$lib/components/DefaultWallpaper.svelte';
	import { DEFAULT_CONFIG } from '$lib/config';
	import TimeDisplay from '$lib/components/TimeDisplay.svelte';
	import { backgroundStyle, quote, runAction, settings } from '$lib/stores';

	let openSettings = false;
	let settingsButton;
	let SettingsModal;
	let QuickAccessDock;
	let QuoteCard;
	let secondaryReady = false;
	let quoteBooted = false;

	onMount(() => {
		// 先读取设置和启用搜索，附属内容排到下一任务，后台页不依赖动画帧。
		let timer;
		let disposed = false;
		void runAction(async () => {
			await settings.load();
			if (!disposed) timer = setTimeout(() => { secondaryReady = true; }, 0);
		});

		// 保留用户在框架接管前点击设置的意图。
		settingsButton.onclick = null;
		if ('pending' in settingsButton.dataset) {
			delete settingsButton.dataset.pending;
			void runAction(showSettings);
		}
		return () => {
			disposed = true;
			clearTimeout(timer);
		};
	});

	async function showSettings() {
		SettingsModal ??= (await import('$lib/components/SettingsModal.svelte')).default;
		openSettings = true;
	}

	// 只响应就绪和开关变化，其他设置保存不重复读取列表或刷新一言。
	$: if (secondaryReady) {
		void runAction(async () => {
			QuickAccessDock = (await import('$lib/components/QuickAccessDock.svelte')).default;
		});
	}

	$: quoteEnabled = secondaryReady && $settings.quoteEnabled;
	$: if (quoteEnabled) startQuote();

	function startQuote() {
		if (!QuoteCard) void runAction(async () => {
			QuoteCard = (await import('$lib/components/QuoteCard.svelte')).default;
		});
		void runAction(quoteBooted ? quote.refresh : quote.load);
		quoteBooted = true;
	}
</script>

<svelte:head>
	<script src="/first-paint.js" defer blocking="render"></script>
	<title>{$_('newtab.title')}</title>
</svelte:head>

<!-- 以旧版图片路径识别内置壁纸，设置与备份均无需迁移。 -->
<div
	class="fixed inset-0 -z-10 bg-cover bg-center"
	style:background-image={$backgroundStyle || ($settings.ready && $settings.backgroundType === 'gradient' ? 'var(--bg-gradient)' : 'var(--bg-startup)')}
>
	{#if $settings.ready && $settings.backgroundType !== 'gradient' && $settings.backgroundImage === DEFAULT_CONFIG.backgroundImage}
		<DefaultWallpaper />
	{:else if $backgroundStyle}
		<div class="absolute inset-0 bg-black/35"></div>
	{/if}
</div>

<!-- 保持预渲染与接管后的主体位置一致，一言按原布局预留高度。 -->
<main class="relative flex min-h-screen flex-col items-center px-5 pt-[21vh] text-white">
	<TimeDisplay />
	<SearchBar />

	<div class="w-full max-w-[800px] min-h-[130px]">
		{#if quoteEnabled && QuoteCard}
			<QuoteCard />
		{/if}
	</div>
</main>

<!-- 快捷访问 Dock -->
{#if QuickAccessDock}
	<QuickAccessDock />
{/if}

<!-- 浮动操作按钮 -->
<div class="fixed bottom-7 right-7 z-40 flex gap-3 max-sm:flex-col">
	{#if quoteEnabled}
		<button
			type="button"
			title={$_('newtab.refreshQuote')}
			aria-label={$_('newtab.refreshQuote')}
			class="w-12 h-12 rounded-full glass border border-white/20 text-white flex items-center justify-center cursor-pointer transition hover:bg-[#399fff]/30 hover:-translate-y-0.5 focus:outline-2 focus:outline-[#399fff] active:scale-95"
			onclick={() => runAction(() => quote.refresh())}
		>
			<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
				<polyline points="23 4 23 10 17 10"></polyline>
				<polyline points="1 20 1 14 7 14"></polyline>
				<path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
			</svg>
		</button>
	{/if}
	<button
		type="button"
		bind:this={settingsButton}
		data-settings
		title={$_('newtab.settings')}
		aria-label={$_('newtab.openSettingsAria')}
		class="w-12 h-12 rounded-full glass border border-white/20 text-white flex items-center justify-center cursor-pointer transition hover:bg-[#399fff]/30 hover:-translate-y-0.5 focus:outline-2 focus:outline-[#399fff] active:scale-95"
		onclick={() => runAction(showSettings)}
	>
		<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
			<circle cx="12" cy="12" r="3"></circle>
			<path d="M12 1v6m0 6v6m5.2-13.2l-4.2 4.2m-2 2l-4.2 4.2M23 12h-6m-6 0H1m18.2 5.2l-4.2-4.2m-2-2l-4.2-4.2"></path>
		</svg>
	</button>
</div>

{#if SettingsModal}
	<SettingsModal bind:open={openSettings} />
{/if}

<!-- 组件效果 -->
<Security />
