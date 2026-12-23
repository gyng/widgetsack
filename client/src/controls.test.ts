import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(process.cwd(), 'src');
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' });
const read = (file: string) => readFileSync(join(SRC, file), 'utf8');
const css = files
	.filter((file) => file.endsWith('.css'))
	.map((file) => ({ file, text: read(file).replace(/\/\*[\s\S]*?\*\//g, '') }));

// Controls that are deliberately not the shared kind: window buttons, the crash screen (which must
// render without Studio's styles), inline text links, theme cards, preview tiles and the select itself.
const EXCEPTIONS =
	/winbtn|error-boundary|editing-context|theme-row|preview-tiles|np-select|^\.canvas\.studio\.edit :is\(.*\) select/;
const CONTROL = /(?<![\w-])(button|input|textarea|select)(?![\w-])[^\s>+~]*$/;
const SKIN = /(?:^|;)\s*(background|border|border-color|border-radius|font-family|min-height)\s*:/;

describe('Studio design system', () => {
	it('styles controls only in controls.css', () => {
		const offenders = css
			.filter(({ file }) => /^lib[\\/]widgets[\\/][^\\/]+\.css$/.test(file))
			.flatMap(({ file, text }) =>
				[...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
					.map(([, selector, body]) => ({ selector: selector.replace(/\s+/g, ' ').trim(), body }))
					.filter(
						({ selector, body }) =>
							CONTROL.test(selector) && SKIN.test(body) && !EXCEPTIONS.test(selector)
					)
					.map(({ selector }) => `${file}: ${selector}`)
			);
		expect(offenders).toEqual([]);
	});

	it('uses only chrome tokens that exist', () => {
		const defined = new Set(
			css.flatMap(({ text }) => [...text.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]))
		);
		// Meters own a few component variables with inline fallbacks; only Studio's stylesheets are checked.
		const missing = css
			.filter(({ file }) => !file.includes('meters'))
			.flatMap(({ file, text }) =>
				[...text.matchAll(/var\(\s*(--(?:ui|space|text|line|radius|control|motion)[\w-]*)/g)]
					.filter((match) => !defined.has(match[1]))
					.map((match) => `${file}: ${match[1]}`)
			);
		expect(missing).toEqual([]);
	});
});
