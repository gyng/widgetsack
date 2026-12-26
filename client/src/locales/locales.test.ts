// Every language has every text. The finder is what a build translates with, so it can't disagree with it.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { textsOf, translated } from '../../scripts/textPlugin.mjs';
import { LANGUAGES, type Messages } from '../lib/core/i18n';

const root = new URL('../', import.meta.url);
const texts = new Set(
	readdirSync(root, { recursive: true, encoding: 'utf8' })
		.map((file) => file.replaceAll('\\', '/'))
		.filter((file) => /\.tsx?$/.test(file) && !/\.test\.|testHub|devMock/.test(file))
		.flatMap((file) => textsOf(file, readFileSync(new URL(file, root), 'utf8')).texts)
		.map(({ text }) => text)
);
const valuesIn = (text: string) => [...new Set(text.match(/\{\d+\}/g))].sort();
/** `{1}` in `{0} widget{1}` is the English plural. */
const plural = (text: string) => [...text.matchAll(/[a-z](\{\d+\})(?![a-z])/gi)].map((m) => m[1]);

describe.each(Object.keys(LANGUAGES).filter((tag) => tag !== 'en'))('%s', (tag) => {
	const messages: Messages = JSON.parse(readFileSync(new URL(`locales/${tag}.json`, root), 'utf8'));

	it('has every text, and none that is gone', () => {
		expect([...texts].filter((text) => !Object.hasOwn(messages, text))).toEqual([]);
		expect(Object.keys(messages).filter((text) => !texts.has(text))).toEqual([]);
	});

	it('keeps the values of each', () => {
		const wrong = Object.entries(messages).flatMap(([text, message]) => {
			const counted = typeof message !== 'string';
			const forms = counted ? Object.values(message) : [message];
			const may = new Set(valuesIn(text));
			const must = [...may].filter(
				(value) => !plural(text).includes(value) && !(counted && value === '{0}')
			);
			const fine = forms.every((form) => {
				const has = valuesIn(form);
				return form.trim() && has.every((v) => may.has(v)) && must.every((v) => has.includes(v));
			});
			return fine ? [] : [text];
		});
		expect(wrong).toEqual([]);
	});
});

describe('the finder', () => {
	const change = (source: string, file = 'lib/a.tsx') =>
		translated(file, source, 'i18n')?.replace(/^import .*?;/, '');

	it('sends what people read through the translation', () => {
		expect(change('<b title="Add it">Hello {name}!</b>')).toBe(
			'<b title={__t("Add it")}>{__tx("Hello {0}!", name)}</b>'
		);
		expect(change("const a = { label: 'gap', kind: 'number' }")).toBe(
			'const a = { label: __t("gap"), kind: \'number\' }'
		);
		expect(change('say(`Added ${n} of ${all}`)')).toBe('say(__t("Added {0} of {1}", n, all))');
		expect(change("add(`${n} widget${n === 1 ? '' : 's'}`)")).toBe(
			"add(__t(\"{0} widget{1}\", n, n === 1 ? '' : 's'))"
		);
	});

	it('keeps a sentence whole around the elements in it', () => {
		const source = '<p>\n\tPress <kbd>A</kbd> to\n\tadd.\n</p>';
		const changed = change(source) ?? '';
		expect(changed.replaceAll('\n', '')).toBe('<p>{__tx("Press {0} to add.", <kbd>A</kbd>)}</p>');
		// So that an error names the right line.
		expect(changed.split('\n').length).toBe(source.split('\n').length);
	});

	it('tells the two meanings of a word apart', () => {
		expect(change("say({ label: 'Clear' })", 'lib/core/weather.ts')).toBe(
			'say({ label: __t("Clear ## weather") })'
		);
		expect(change("t('Left')", 'lib/meters/AiUsage.tsx')).toBe('t("Left ## remaining")');
	});

	it('leaves alone what the program reads', () => {
		for (const source of [
			"if (key === 'Delete it') go()",
			"console.log('Not for people')",
			"import a from 'Some file'",
			'<path d="M3 5h14v3H3z" className="Some thing" />',
			"const url = 'https://example.com'"
		])
			expect(change(source), source).toBeUndefined();
		expect(change("const a = 'For an agent'", 'lib/core/llm.ts')).toBeUndefined();
	});

	it('lists the options of a setting without changing what is saved', () => {
		const source = "const field = { options: ['compact', 'btt:x'] }";
		expect(textsOf('lib/a.ts', source).texts.map((found) => found.text)).toEqual(['compact']);
		expect(change(source, 'lib/a.ts')).toBeUndefined();
	});
});
