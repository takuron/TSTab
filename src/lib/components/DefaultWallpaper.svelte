<script lang="ts">
	// 内置壁纸：先解码最小图，首屏绘制后按实际像素升级。
	import { onMount } from 'svelte';
	import { DEFAULT_CONFIG } from '$lib/config';

	const directory = DEFAULT_CONFIG.backgroundImage.replace(/\.jpg$/, '');
	const sizes = ['medium', 'large', 'original'];
	const formats = ['jxl', 'avif', 'webp'];
	let container: HTMLDivElement;

	function targetIndex() {
		const width = window.innerWidth * window.devicePixelRatio;
		const height = window.innerHeight * window.devicePixelRatio;
		if (width <= 1920 && height <= 1440) return 0;
		if (width <= 3840 && height <= 2880) return 1;
		return 2;
	}

	onMount(() => {
		let disposed = false;
		// 最小档只尝试一次，三种格式均失败时保留渐变，仍允许升级。
		let displayed = 0;
		let loading = false;
		let frame = 0;
		let resizeTimer = 0;
		let cancelIdle: (() => void) | undefined;
		let resolution: MediaQueryList;

		async function load(index: number) {
			// 通过 picture 跳过不支持的编码，保留旧图直到新图解码成功。
			const path = `${directory}/bg_${sizes[index]}`;
			const picture = document.createElement('picture');
			for (const format of formats) {
				const source = document.createElement('source');
				source.type = `image/${format}`;
				source.srcset = `${path}.${format}`;
				picture.append(source);
			}
			const image = new Image();
			image.alt = '';
			image.className = 'h-full w-full object-cover object-center';
			image.fetchPriority = index === 0 ? 'high' : 'low';
			// 最小图先进入文档，允许浏览器在数据到达时逐步绘制。高清图在文档外解码。
			picture.append(image);
			if (index === 0) container.replaceChildren(picture);

			while (!disposed) {
				try {
					await image.decode();
				} catch {
					// 只移除失败项，让浏览器重新选择下一种支持的编码。
					const sources = Array.from(picture.querySelectorAll('source'));
					const failed = sources.find((source) => image.currentSrc.endsWith(source.srcset));
					if (disposed || (index > 0 && document.hidden)) return;
					if (!failed || failed === sources.at(-1)) {
						if (index === 0) picture.remove();
						return;
					}
					failed.remove();
					continue;
				}
				if (!disposed && index > 0 && index <= targetIndex()) {
					container.replaceChildren(picture);
					displayed = index;
				}
				return;
			}
		}

		function schedule() {
			cancelIdle?.();
			if (disposed || document.hidden || loading || resizeTimer || targetIndex() <= displayed) return;
			const upgrade = async () => {
				cancelIdle = undefined;
				const index = targetIndex();
				if (disposed || document.hidden || resizeTimer || index <= displayed) return;
				loading = true;
				await load(index);
				loading = false;
				// 解码期间可能再次跨档，失败时不循环重试同一档。
				if (targetIndex() !== index) schedule();
			};
			if (typeof window.requestIdleCallback === 'function') {
				const id = window.requestIdleCallback(upgrade, { timeout: 1500 });
				cancelIdle = () => window.cancelIdleCallback(id);
			} else {
				const id = window.setTimeout(upgrade, 100);
				cancelIdle = () => window.clearTimeout(id);
			}
		}

		function resize() {
			cancelIdle?.();
			window.clearTimeout(resizeTimer);
			resizeTimer = window.setTimeout(() => {
				resizeTimer = 0;
				schedule();
			}, 200);
		}

		function watchResolution() {
			resolution = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
			resolution.addEventListener('change', changeResolution, { once: true });
		}

		function changeResolution() {
			watchResolution();
			resize();
		}

		// 组件仅在设置就绪、搜索可用后挂载。双帧等待只用于升级。
		void load(0).then(() => {
			if (disposed) return;
			frame = requestAnimationFrame(() => {
				frame = requestAnimationFrame(() => {
					window.addEventListener('resize', resize);
					document.addEventListener('visibilitychange', schedule);
					watchResolution();
					schedule();
				});
			});
		});

		return () => {
			disposed = true;
			cancelAnimationFrame(frame);
			cancelIdle?.();
			window.clearTimeout(resizeTimer);
			window.removeEventListener('resize', resize);
			document.removeEventListener('visibilitychange', schedule);
			resolution?.removeEventListener('change', changeResolution);
		};
	});
</script>

<div bind:this={container} class="absolute inset-0 empty:hidden after:absolute after:inset-0 after:bg-black/35"></div>
