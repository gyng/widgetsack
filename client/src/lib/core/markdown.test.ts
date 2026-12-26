import { describe, expect, it } from 'vitest';
import { parseInline, parseMarkdown } from './markdown';

describe('parseInline', () => {
	it('finds strong, emphasis and code, and leaves arithmetic alone', () => {
		expect(parseInline('Use **bold**, *soft* and `a * b`.')).toEqual([
			{ text: 'Use ' },
			{ text: 'bold', style: 'strong' },
			{ text: ', ' },
			{ text: 'soft', style: 'em' },
			{ text: ' and ' },
			{ text: 'a * b', style: 'code' },
			{ text: '.' }
		]);
		expect(parseInline('2 * 3 * 4 and 2*3*4')).toEqual([{ text: '2 * 3 * 4 and 2*3*4' }]);
	});

	it('writes out where a link goes', () => {
		expect(parseInline('[Docs](https://a.dev/x) or [https://a.dev](https://a.dev)')).toEqual([
			{ text: 'Docs (https://a.dev/x) or https://a.dev' }
		]);
		expect(parseInline('[x](javascript:alert)')).toEqual([{ text: '[x](javascript:alert)' }]);
	});
});

describe('parseMarkdown', () => {
	it('splits a reply into paragraphs, headings, lists and code', () => {
		const reply =
			'## Plan ##\nFirst line\nsecond line\n\n- one\n- two\n\n3. three\n4. four\n```js\na\n\nb\n```\nEnd';
		expect(parseMarkdown(reply)).toEqual([
			{ kind: 'heading', text: [{ text: 'Plan' }] },
			{ kind: 'p', text: [{ text: 'First line\nsecond line' }] },
			{ kind: 'list', ordered: false, start: 1, items: [[{ text: 'one' }], [{ text: 'two' }]] },
			{ kind: 'list', ordered: true, start: 3, items: [[{ text: 'three' }], [{ text: 'four' }]] },
			{ kind: 'code', code: 'a\n\nb' },
			{ kind: 'p', text: [{ text: 'End' }] }
		]);
	});

	it('takes a code block that has not ended yet', () => {
		expect(parseMarkdown('```\nhalf')).toEqual([{ kind: 'code', code: 'half' }]);
		expect(parseMarkdown('')).toEqual([]);
	});
});
