// Single-stroke lettering on the targets' five by eight grid. A space lifts the pen.
const alphabet: Record<string, string> = {
	A: '080320305358 0555',
	B: '08004051534404 4455574808',
	C: '5140100107184857',
	D: '08003052563808',
	E: '50000858 0444',
	F: '500008 0444',
	G: '51401001071848575434',
	H: '0008 5058 0454',
	I: '0040 2028 0848',
	i: '1011 1318',
	s: '53130305054556574808',
	J: '10505748180706',
	K: '0008 500558',
	L: '000858',
	M: '080024345058',
	N: '08005850',
	O: '104051574818070110',
	P: '08004051534404',
	Q: '104051574818070110 3558',
	R: '08004051534404 2458',
	S: '514010010314445557481807',
	T: '0050 2028',
	U: '000718485750',
	V: '00283850',
	W: '000824345850',
	X: '0058 5008',
	Y: '00243450 2428',
	Z: '00500858',
	0: '104051574818070110 0652',
	1: '022028 0848',
	2: '011040515344070858',
	3: '005023435457481807',
	4: '400555 4048',
	5: '500003435457481807',
	6: '5040100107184857544303',
	7: '005018',
	8: '14445557481807051403011040515344',
	9: '54140301104051574818',
	'.': '',
	':': '',
	'/': '0850',
	'-': '0454',
	'+': '0454 2127',
	'%': '0850 0020220200 3656583836',
	'>': '015407',
	'<': '510457',
	'↑': '032053 2028',
	'↓': '052855 2028',
	'°': '0030320200',
	' ': '',
	_: '0858',
	'(': '30111738',
	')': '10313718'
};
const letters = new Map(
	Object.entries(alphabet).map(([key, data]) => [
		key,
		data ? data.split(' ').map((part) => Array.from(part, Number)) : []
	])
);
const advance = (ch: string) =>
	'.:'.includes(ch) ? 3.8 : ch === '°' ? 6.4 : ch === 'i' ? 4 : ch === ' ' ? 5 : 7.6;
export function measure(text: string, h: number) {
	let units = -2.6;
	for (const c of text) units += advance(c);
	return (Math.max(0, units) * h) / 8;
}

export const tau = 2 * Math.PI;
export const polar = (x: number, y: number, r: number, a: number) => [
	x + r * Math.sin(a),
	y - r * Math.cos(a)
];
type Stroke = { points: number[]; light: number; width: number };
type Caption = {
	text: string;
	x: number;
	y: number;
	h: number;
	light: number;
	w: number;
	pixel?: { size: number; digit: boolean };
};
export type PixelMetrics = { scale: number; width: (text: string, size: number) => number };

// Geist Pixel capitals have 19 rows of 38 units in a 1000-unit em. Snap to whole rows
// when close, but keep small labels readable and within their original line height.
function pixelRun(text: string, h: number, { scale, width }: PixelMetrics) {
	const height = h * scale;
	const grid = 19 * Math.round(height / 19);
	const cap = Math.abs(grid - height) <= height * 0.1 ? grid : Math.round(height);
	const size = cap / 0.722;
	// The font has no tabular figures. Reserve the width of its widest digit for each.
	const parts = text
		.split(/([0-9↑↓])/)
		.filter(Boolean)
		.map((word) => {
			const digit = /^[0-9]$/.test(word);
			const arrow = word === '↑' || word === '↓';
			const w = arrow ? (h * 5) / 8 : width(digit ? '4' : word, size) / scale;
			return { word, digit, arrow, w };
		});
	return { size, parts, natural: parts.reduce((sum, item) => sum + item.w, 0) };
}

export class Pen {
	constructor(
		private readonly cssScale = 1,
		private readonly pixel?: PixelMetrics
	) {}
	readonly strokes: Stroke[] = [];
	// Font captions share the stroke list's coordinates and baseline.
	readonly captions: Caption[] = [];
	measure(text: string, h: number) {
		return this.pixel ? pixelRun(text, h, this.pixel).natural : measure(text, h);
	}
	path(points: number[], light = 0.8, width = 1.8) {
		this.strokes.push({ points, light, width });
	}
	dot(x: number, y: number, r = 3) {
		this.path([x, y, x + 0.01, y], 1, 2 * r);
	}
	arc(x: number, y: number, r: number, end = tau, light = 0.3, width = 1.6) {
		const points = [];
		const n = Math.max(1, Math.ceil(end * Math.sqrt(r)));
		for (let i = 0; i <= n; i++) points.push(...polar(x, y, r, (i * end) / n));
		this.path(points, light, width);
	}
	private glyph(
		c: string,
		x: number,
		y: number,
		dx: number,
		h: number,
		light: number,
		weight: number
	) {
		for (const path of letters.get(c)!) {
			const points = [];
			for (let i = 0; i < path.length; i += 2)
				points.push(x + dx * path[i], y + ((path[i + 1] - 8) * h) / 8);
			this.path(points, light, weight);
		}
	}
	/** y is the baseline. Fit a long reading horizontally without shrinking its height. */
	label(
		text: string,
		x: number,
		y: number,
		h: number,
		light = 0.8,
		align: 'left' | 'center' | 'right' = 'left',
		max = Infinity
	) {
		if (!text) return;
		const weight = Math.min(5, 1.3 + h * 0.052);
		const anchor = align === 'center' ? 0.5 : align === 'right' ? 1 : 0;
		if (this.pixel) {
			const { size, parts, natural } = pixelRun(text, h, this.pixel);
			const fit = Math.min(1, max / natural);
			x -= anchor * Math.min(max, natural);
			for (const { word, digit, arrow, w: advance } of parts) {
				const w = advance * fit;
				// The bundled face has ° but no up/down arrows.
				if (arrow) this.glyph(word, x, y, w / 5, h, light, weight);
				else this.captions.push({ text: word, x, y, h, w, light, pixel: { size, digit } });
				x += w;
			}
			return;
		}
		const chars = Array.from(
			text
				.toUpperCase()
				.replace(/([KMGT])IB/g, '$1iB')
				.replaceAll('/S', '/s')
		);
		const natural = measure(chars.join(''), h);
		const w = Math.min(max, natural);
		x -= anchor * w;
		if (chars.some((c) => !letters.has(c))) {
			this.captions.push({ text, x, y, h, light, w });
			return;
		}
		const dx = (h / 8) * Math.min(1, max / natural);
		for (const c of chars) {
			// Centre the dwell between the previous digit's right edge and the next pen position.
			if (c === '.' || c === ':') {
				const radius = Math.max(0.85 / this.cssScale, weight * 0.7);
				const center = x + 0.6 * dx;
				if (c === ':') {
					this.dot(center, y - 0.72 * h, radius);
					this.dot(center, y - 0.2 * h, radius);
				} else this.dot(center, y, radius);
			}
			this.glyph(c, x, y, dx, h, light, weight);
			x += advance(c) * dx;
		}
	}
}
