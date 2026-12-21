// 只填充 Svelte 预渲染的节点，页面结构、格式和样式仍由组件声明。
(() => {
	const now = new Date();
	for (const node of document.querySelectorAll('[data-prefill]')) {
		const format = new Intl.DateTimeFormat(document.documentElement.lang, JSON.parse(node.dataset.prefill));
		node.textContent = format.format(now);
	}

	// 框架接管前阻止表单默认跳转。只记录操作，输入内容留在原控件中。
	const form = document.querySelector('[data-search]');
	if (form) {
		form.onsubmit = (event) => {
			event.preventDefault();
			form.dataset.pending = '';
		};
		form.oninput = () => delete form.dataset.pending;
	}
	const button = document.querySelector('[data-settings]');
	if (button) button.onclick = () => { button.dataset.pending = ''; };
})();
