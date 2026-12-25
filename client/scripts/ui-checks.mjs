// The measurements `npm run audit:ui` takes on each picture. `inspect` runs inside the page, so it is
// self-contained: no imports, no closures.

/**
 * @param {Element} root what was photographed
 * @param {{ widget: boolean, backdrop: string }} options `widget` for a widget (its own type sizes,
 *   any wallpaper behind it), otherwise Studio's rules apply and widgets inside are skipped
 * @returns {{ rule: string, what: string, detail: string, count: number }[]}
 */
export function inspect(root, { widget, backdrop }) {
	const TYPE_SCALE = [12, 14, 16, 18, 22];
	const found = [];
	const seen = new Map();
	const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
	const cache = new Map();
	const rgba = (color) => {
		if (!cache.has(color)) {
			paint.clearRect(0, 0, 1, 1);
			paint.fillStyle = color;
			paint.fillRect(0, 0, 1, 1);
			const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
			cache.set(color, [r, g, b, a / 255]);
		}
		return cache.get(color);
	};
	const over = (top, under) =>
		[0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
	// The chosen part of the mode switch is filled by a piece that moves behind it.
	const fillOf = (el) =>
		el.matches('.st-choice > [aria-pressed="true"]')
			? getComputedStyle(el.parentElement, '::before').backgroundColor
			: getComputedStyle(el).backgroundColor;
	const luminance = (color) => {
		const [r, g, b] = color.slice(0, 3).map((v) => {
			const c = v / 255;
			return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const ancestors = (el) => {
		const list = [];
		for (let at = el; at; at = at.parentElement) list.push(at);
		return list;
	};
	const describe = (el) => {
		const text = (el.getAttribute('aria-label') || el.textContent || el.value || '').trim();
		const cls = typeof el.className === 'string' ? el.className.split(' ')[0] : '';
		return `${el.tagName.toLowerCase()}${cls && `.${cls}`} “${text.replace(/\s+/g, ' ').slice(0, 40)}”`;
	};
	// One line per kind of element, with a count: twenty equal rows are one problem.
	const report = (rule, el, detail) => {
		const key = `${rule}|${el.tagName}|${el.getAttribute('class')}`;
		const same = seen.get(key);
		if (same) {
			same.count++;
			return;
		}
		const issue = { rule, what: describe(el), detail, count: 1 };
		seen.set(key, issue);
		found.push(issue);
	};
	const visible = (el) => {
		const box = el.getBoundingClientRect();
		return (
			box.width > 1 &&
			box.height > 1 &&
			el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
		);
	};
	const ownText = (el) =>
		[...el.childNodes].some((node) => node.nodeType === 3 && node.data.trim());
	const area = root.getBoundingClientRect();

	for (const el of [root, ...root.querySelectorAll('*')]) {
		if (!widget && el.closest('[data-w], .world, .st-sample')) continue;
		if (el.closest('.st-hidden, .sr-only, [aria-hidden="true"], script, style')) continue;
		if (!visible(el)) continue;
		const style = getComputedStyle(el);
		const box = el.getBoundingClientRect();
		const scrolls = /auto|scroll/.test(style.overflowX);

		if (el.hasAttribute('hidden'))
			report('Hidden but drawn', el, `covers ${Math.round(box.width)}×${Math.round(box.height)}px`);
		if (scrolls && el.scrollWidth > el.clientWidth + 1 && el.tagName !== 'TEXTAREA')
			report('Scrolls sideways', el, `${el.scrollWidth}px of content in ${el.clientWidth}px`);

		if (ownText(el)) {
			if (style.overflowX !== 'visible' && !scrolls && el.scrollWidth > el.clientWidth + 1) {
				if (style.textOverflow !== 'ellipsis')
					report('Text cut off', el, `${el.scrollWidth}px of text in ${el.clientWidth}px`);
				else if (!el.closest('[title]'))
					report('Shortened with no tooltip', el, `${el.scrollWidth}px in ${el.clientWidth}px`);
			}
			const listed = ancestors(el).some((at) => /auto|scroll/.test(getComputedStyle(at).overflowY));
			if (widget && !listed && (box.right > area.right + 1 || box.bottom > area.bottom + 1))
				report(
					'Outside its box',
					el,
					`${Math.round(Math.max(box.right - area.right, box.bottom - area.bottom))}px over`
				);
			// Stops at the first box that scrolls: what it hides can be reached.
			for (let at = widget && el.parentElement; at && root.contains(at); at = at.parentElement) {
				const { overflowY } = getComputedStyle(at);
				if (/auto|scroll/.test(overflowY)) break;
				const over = box.bottom - at.getBoundingClientRect().bottom;
				if (/hidden|clip/.test(overflowY) && over > 2) {
					report('Cut off at the bottom', el, `${Math.round(over)}px hidden`);
					break;
				}
			}
			const size = parseFloat(style.fontSize);
			if (!widget && !TYPE_SCALE.includes(size)) report('Off the type scale', el, `${size}px`);

			const chain = ancestors(el);
			const picture = chain.some((at) => getComputedStyle(at).backgroundImage !== 'none');
			if (!picture && !el.closest(':disabled, [aria-disabled="true"]')) {
				const behind = chain
					.reverse()
					.reduce((under, at) => over(rgba(fillOf(at)), under), rgba(backdrop));
				const alpha = chain.reduce((sum, at) => sum * Number(getComputedStyle(at).opacity), 1);
				const ink = rgba(el instanceof SVGElement ? style.fill : style.color);
				const front = over([ink[0], ink[1], ink[2], ink[3] * alpha], behind);
				const [hi, lo] = [luminance(front), luminance(behind)].sort((a, b) => b - a);
				const ratio = (hi + 0.05) / (lo + 0.05);
				const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
				if (ratio < (large ? 3 : 4.5))
					report('Low contrast', el, `${ratio.toFixed(1)}:1, needs ${large ? 3 : 4.5}:1`);
			}
		}

		if (el.matches('button, input, select, textarea, a[href], [role="button"]')) {
			const name =
				el.getAttribute('aria-label') ||
				el.getAttribute('aria-labelledby') ||
				(el.labels && [...el.labels].map((label) => label.textContent).join('')) ||
				el.title ||
				el.textContent;
			if (!name?.trim()) report('No accessible name', el, el.outerHTML.slice(0, 80));
			const target = el.closest('label')?.getBoundingClientRect() ?? box;
			if (!widget && (target.height < 24 || target.width < 16))
				report(
					'Small target',
					el,
					`${Math.round(target.width)}×${Math.round(target.height)}px, needs 24px`
				);
		}
	}
	return found;
}

/**
 * How the widgets of a set sit together. Runs inside the page too.
 * @param {Element} root the element that holds the set
 * @returns {{ issues: { rule: string, what: string, detail: string, count: number }[],
 *   box: { x: number, y: number, width: number, height: number } | null }}
 */
export function inspectSet(root) {
	const widgets = [...root.querySelectorAll('.widget[data-type]')]
		.map((el) => ({ el, type: el.dataset.type, box: el.getBoundingClientRect() }))
		.filter(({ type }) => type !== 'spacer');
	const issues = [];
	const report = (rule, what, detail) => issues.push({ rule, what, detail, count: 1 });
	const shown = [];
	for (const widget of widgets) {
		const { el, type, box } = widget;
		// Groups are boxes around other widgets, not widgets themselves.
		if (!type || el.querySelector('.widget')) continue;
		if (box.width < 2 || box.height < 2) {
			report('No room', type, `${Math.round(box.width)}×${Math.round(box.height)}px`);
			continue;
		}
		const drawn = [...el.querySelectorAll('*')].some((part) => {
			if (part.matches('canvas, svg, img, input, button, iframe')) return true;
			const { borderTopWidth, backgroundColor } = getComputedStyle(part);
			return parseFloat(borderTopWidth) > 0 || !/^(transparent|.*, 0\))$/.test(backgroundColor);
		});
		if (!el.textContent.trim() && !drawn) report('Nothing drawn', type, 'no text or picture');
		for (const part of [el, ...el.querySelectorAll('*')]) {
			const hidden = part.scrollHeight - part.clientHeight;
			if (hidden > 2 && /auto|scroll/.test(getComputedStyle(part).overflowY)) {
				report('Needs scrolling', type, `${hidden}px out of sight`);
				break;
			}
		}
		if (box.left < -1 || box.top < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1)
			report('Off the screen', type, `ends at ${Math.round(box.right)},${Math.round(box.bottom)}`);
		for (const other of shown) {
			const across = Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left);
			const down = Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top);
			if (across > 1 && down > 1)
				report(
					'Overlap',
					`${other.type} and ${type}`,
					`${Math.round(across)}×${Math.round(down)}px`
				);
		}
		shown.push(widget);
	}
	if (!shown.length) return { issues, box: null };
	const x = Math.min(...shown.map(({ box }) => box.left));
	const y = Math.min(...shown.map(({ box }) => box.top));
	return {
		issues,
		box: {
			x,
			y,
			width: Math.max(...shown.map(({ box }) => box.right)) - x,
			height: Math.max(...shown.map(({ box }) => box.bottom)) - y
		}
	};
}
