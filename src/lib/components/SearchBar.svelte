<script>
	// 搜索输入与原生可键盘操作的引擎选择器。
	import { onMount } from 'svelte';
	import { _ } from 'svelte-i18n';
	import { persistedControl } from '$lib/controls';
	import { availableSearchEngines, submitSearch } from '$lib/search';
	import { runAction, settings } from '$lib/stores';

	let form;
	let input;
	let pending = false;

	onMount(() => {
		// 沿用预渲染输入框的值与选区，接收框架启动前的回车操作。
		form.onsubmit = null;
		form.oninput = null;
		pending = 'pending' in form.dataset;
		delete form.dataset.pending;
	});

	$: engines = $settings.ready ? availableSearchEngines() : ['bing'];
	$: selectedEngine = engines.includes($settings.searchEngine) ? $settings.searchEngine : 'bing';

	function onSearch(event) {
		event.preventDefault();
		pending = true;
	}

	// 设置就绪后只提交一次，等待期间继续编辑则取消早先的提交。
	$: if (pending && $settings.ready) {
		pending = false;
		search();
	}

	function search() {
		const q = input.value.trim();
		if (!q) return;
		void runAction(async () => {
			const destination = await submitSearch(q, $settings.searchEngine);
			if (destination) window.location.href = destination;
		});
	}

</script>

<form
	data-search
	bind:this={form}
	onsubmit={onSearch}
	class="search-section relative z-50 w-full max-w-[600px] mb-14"
>
	<div
		class="flex items-center gap-2 glass rounded-full p-2 border border-white/20 transition-all duration-300 focus-within:border-white/40 focus-within:bg-black/40 focus-within:shadow-[0_4px_16px_rgba(0,0,0,0.2)]"
	>
		<input
			bind:this={input}
			oninput={() => (pending = false)}
			type="text"
			placeholder={$_('search.placeholder')}
			autocomplete="off"
			aria-label={$_('search.inputAria')}
			class="min-w-0 flex-1 bg-transparent outline-none px-5 py-3 text-base text-white placeholder:text-white/60 select-text"
		/>

		<select aria-label={$_('search.engineAria')} use:persistedControl={{ value: selectedEngine }} value={selectedEngine}
			disabled={!$settings.ready}
			class="select select-sm w-auto bg-black/60 text-white border-white/20 rounded-full"
			onchange={(e) => { const value = e.currentTarget.value; runAction(() => settings.save({ searchEngine: value })); }}>
			{#each engines as value}
				<option value={value}>{$_('engine.' + value)}</option>
			{/each}
		</select>
	</div>
</form>
