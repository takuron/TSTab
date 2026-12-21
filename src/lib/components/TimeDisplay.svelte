<script>
	// 预渲染时声明首屏格式，接管后按当前语言和本地时间刷新。
	import { onMount } from 'svelte';
	import { browser } from '$app/environment';
	import { locale } from 'svelte-i18n';

	const timeFormat = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
	const dateFormat = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
	let now = browser ? new Date() : null;
	$: clock = new Intl.DateTimeFormat($locale, timeFormat);
	$: calendar = new Intl.DateTimeFormat($locale, dateFormat);

	onMount(() => {
		const timer = setInterval(() => { now = new Date(); }, 1000);
		return () => clearInterval(timer);
	});
</script>

<div class="text-center mb-14">
	<div
		data-prefill={JSON.stringify(timeFormat)}
		class="font-medium text-[64px] lg:text-[96px] h-[1em] leading-none tracking-tight mb-2 text-white drop-shadow-lg"
	>{now ? clock.format(now) : ''}</div>
	<div
		data-prefill={JSON.stringify(dateFormat)}
		class="h-7 lg:h-8 font-light text-lg lg:text-2xl text-white/90 drop-shadow"
	>{now ? calendar.format(now) : ''}</div>
</div>
