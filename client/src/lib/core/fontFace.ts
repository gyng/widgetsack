// Installed-font → @font-face rules (the pure half of bridge/fonts.ts ensureFont). Mirrors the Rust
// `SystemFont` in widgetsack/src/command/fonts.rs. Chromium's sandboxed webview renders MACHINE-wide
// fonts by name (with every weight), but not PER-USER installed ones — so only those get rules, one
// per face with its real weight/style/stretch, instead of one rule that maps the whole family to
// whichever face happened to be listed first (often Bold).

import { BUNDLED_FONTS } from './bundledFonts';
import { firstFontFamily } from './tokens';

export type SystemFont = {
	/** Family name (CSS `font-family`). */
	name: string;
	/** PostScript name (often a spaceless variant of the family). */
	fontName: string;
	/** Absolute path to the font file. */
	path: string;
	/** OS/2 weight class (100–900). */
	weight: number;
	style: 'normal' | 'italic' | 'oblique';
	/** CSS `font-stretch` percentage (50–200). */
	stretch: number;
	/** The weights a variable font covers, lightest first. */
	weights?: [number, number] | null;
	/** The widths a variable font covers, as CSS percentages. */
	widths?: [number, number] | null;
	/** Installed for this user only (outside the Windows fonts dir). */
	perUser: boolean;
};

const normFont = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The faces `family` names: every face of a matching family, else the face whose PostScript name
 * matches (normalized, so a spaced family resolves its spaceless PostScript face). Pure. */
export function matchFontFaces(fonts: readonly SystemFont[], family: string): SystemFont[] {
	const want = normFont(family);
	const byFamily = fonts.filter((f) => normFont(f.name) === want);
	return byFamily.length ? byFamily : fonts.filter((f) => normFont(f.fontName) === want);
}

// A single-quoted CSS string: backslash-escape `\` and `'`, hex-escape control chars (incl. newline).
const cssString = (s: string): string => {
	let body = '';
	for (const c of s) {
		const code = c.charCodeAt(0);
		if (c === '\\' || c === "'") body += `\\${c}`;
		else if (code < 0x20 || code === 0x7f) body += `\\${code.toString(16)} `;
		else body += c;
	}
	return `'${body}'`;
};

// Characters that could end or confuse a quoted url('…') token, percent-encoded.
const safeUrl = (u: string): string =>
	u.replace(
		/['"()\\\s]/g,
		(c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`
	);

/** One @font-face per PER-USER face, all under `family`, carrying the face's own weight / style /
 * stretch so the browser picks the right file per request. `toUrl` maps a file path to a loadable
 * URL (the asset protocol). '' when there is nothing to load. Pure. */
export function fontFaceCss(
	family: string,
	faces: readonly SystemFont[],
	toUrl: (path: string) => string
): string {
	return faces
		.filter((f) => f.perUser)
		.map((f) => {
			const fmt = f.path.toLowerCase().endsWith('.otf') ? 'opentype' : 'truetype';
			return (
				`@font-face { font-family: ${cssString(family)}; src: url('${safeUrl(toUrl(f.path))}') ` +
				`format('${fmt}'); font-weight: ${(f.weights ?? [f.weight]).join(' ')}; font-style: ${f.style}; ` +
				`font-stretch: ${(f.widths ?? [f.stretch]).map((w) => `${w}%`).join(' ')}; font-display: swap; }`
			);
		})
		.join('\n');
}

export const FONT_WEIGHTS = [
	{ value: '100', label: 'Thin' },
	{ value: '200', label: 'Extra light' },
	{ value: '300', label: 'Light' },
	{ value: '400', label: 'Regular' },
	{ value: '500', label: 'Medium' },
	{ value: '600', label: 'Semibold' },
	{ value: '700', label: 'Bold' },
	{ value: '800', label: 'Extra bold' },
	{ value: '900', label: 'Black' }
];
export const FONT_WIDTHS = [
	{ value: '50%', label: 'Ultra condensed' },
	{ value: '62.5%', label: 'Extra condensed' },
	{ value: '75%', label: 'Condensed' },
	{ value: '87.5%', label: 'Semi-condensed' },
	{ value: '100%', label: 'Normal' },
	{ value: '112.5%', label: 'Semi-expanded' },
	{ value: '125%', label: 'Expanded' },
	{ value: '150%', label: 'Extra expanded' }
];
type Step = { value: string; label: string };
/** `shapes`: whether it is the bundled pixel font, whose shape can be set. */
export type FontSteps = { weights: Step[]; widths: Step[]; shapes?: boolean };

/** The named weights and widths the first available font of a CSS `font-family` list really has. A
 * font with one of either has nothing to choose, so that list is empty. */
export function fontSteps(fonts: readonly SystemFont[], stack: string): FontSteps {
	const steps = (all: Step[], ranges: (readonly [number, number])[]) => {
		const has = all.filter(({ value }) =>
			ranges.some(([min, max]) => parseFloat(value) >= min && parseFloat(value) <= max)
		);
		return has.length > 1 ? has : [];
	};
	for (const name of stack.split(',')) {
		const family = firstFontFamily(name);
		// A generic name is the system's own font, whose weights vary and whose widths can't be known.
		if (!family || family === 'Geist') return { weights: FONT_WEIGHTS, widths: [] };
		if (BUNDLED_FONTS.has(family)) return { weights: [], widths: [], shapes: true };
		const faces = matchFontFaces(fonts, family);
		if (faces.length)
			return {
				weights: steps(
					FONT_WEIGHTS,
					faces.map((f) => f.weights ?? [f.weight, f.weight])
				),
				widths: steps(
					FONT_WIDTHS,
					faces.map((f) => f.widths ?? [f.stretch, f.stretch])
				)
			};
	}
	return { weights: FONT_WEIGHTS, widths: [] };
}
