// Reads the widgets' shapes off the page, in pixels of the shader canvas. The elements stay in place and
// keep their size and color; the theme only makes them transparent while a shader draws them.
import {
	circlePoints,
	handPoints,
	parseLight,
	rectPoints,
	type Point,
	type TracePath
} from '../../core/traceScene';
import { traceOf } from './traces';

const BOXES =
	'.np-bar > .fill, .linear-fill, .gpu-util-fill, .disk-fill, .bat-fill, .np-button, .np-ha-light, .np-ha-switch, .np-ha-scene, .np-ha-lock, .np-ha-fan, .hi-toggle, .hi-press, .cal-today .cal-number';
const TEXT_COLORED = /np-button|np-ha-|hi-|cal-number/;
const ARC_STEPS = 48;

/** The lit length of a dashed stroke, in the units of its path. */
function dashLength(el: SVGGeometryElement, total: number): number {
	const dash = parseFloat(getComputedStyle(el).strokeDasharray);
	if (!Number.isFinite(dash)) return total;
	const unit = el.pathLength.baseVal;
	return Math.min(total, unit ? (dash / unit) * total : dash);
}

/** What a condition has hidden keeps its place on the page. */
const shown = <E extends Element>(list: NodeListOf<E>): E[] =>
	[...list].filter((el) => el.checkVisibility({ visibilityProperty: true }));

export function collectPaths(root: Element, canvas: HTMLCanvasElement): TracePath[] {
	const view = canvas.getBoundingClientRect();
	const sx = canvas.width / view.width;
	const sy = canvas.height / view.height;
	const place = (x: number, y: number): Point => [(x - view.left) * sx, (y - view.top) * sy];
	const paths: TracePath[] = [];
	const box = (el: Element) => {
		const r = el.getBoundingClientRect();
		const [x, y] = place(r.left, r.top);
		return { x, y, w: r.width * sx, h: r.height * sy };
	};

	for (const el of shown(
		root.querySelectorAll<SVGGeometryElement>(
			'.np-gauge svg :is(.arc, .needle)[data-part="fill"], .dial-left'
		)
	)) {
		const color = parseLight(getComputedStyle(el).stroke);
		const matrix = el.getScreenCTM();
		const total = el.getTotalLength();
		const length = dashLength(el, total);
		if (!color || !matrix || length < 0.5) continue;
		const steps = el.tagName === 'line' ? 1 : Math.max(2, Math.ceil((ARC_STEPS * length) / total));
		const points = Array.from({ length: steps + 1 }, (_, i) => {
			const p = el.getPointAtLength((length * i) / steps).matrixTransform(matrix);
			return place(p.x, p.y);
		});
		paths.push({ kind: 'line', points, color });
	}

	for (const el of shown(root.querySelectorAll(BOXES))) {
		const style = getComputedStyle(el);
		const text = TEXT_COLORED.test(el.className);
		const color = parseLight(text ? style.color : style.backgroundColor);
		const { x, y, w, h } = box(el);
		if (!color || w < 1 || h < 1) continue;
		paths.push({ kind: 'outline', points: rectPoints(x, y, w, h), color });
		if (!text)
			paths.push({
				kind: 'tint',
				points: [
					[x, y],
					[x + w, y + h]
				],
				color
			});
	}

	for (const el of shown(root.querySelectorAll('.np-sparkline-canvas'))) {
		const trace = traceOf(el);
		const color = parseLight(getComputedStyle(el).color);
		if (!trace || !color) continue;
		const { x, y, w, h } = box(el);
		const points = trace.points.map(([px, py]): Point => [
			x + (px / trace.width) * w,
			y + (py / trace.height) * h
		]);
		paths.push({ kind: 'line', points, color });
	}

	for (const face of shown(root.querySelectorAll<HTMLElement>('.np-clock-face'))) {
		const { x, y, w } = box(face);
		const [cx, cy, r] = [x + w / 2, y + w / 2, w / 2];
		const rim = parseLight(getComputedStyle(face).borderTopColor);
		if (rim) paths.push({ kind: 'line', points: circlePoints(cx, cy, r), color: rim });
		for (const wrap of face.querySelectorAll<HTMLElement>('.np-clock-handwrap')) {
			const hand = wrap.firstElementChild as HTMLElement;
			const color = parseLight(getComputedStyle(hand).backgroundColor);
			const angle = parseFloat(/rotate\(([-\d.]+)/.exec(wrap.style.transform)?.[1] ?? '0');
			const length = (hand.offsetHeight / face.offsetHeight) * w;
			if (color) paths.push({ kind: 'line', points: handPoints(cx, cy, length, angle), color });
		}
	}
	return paths;
}
