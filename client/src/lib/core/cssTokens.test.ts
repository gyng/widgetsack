import { describe, expect, it } from 'vitest';
import { cssTokens } from './cssTokens';

const kinds = (css: string) =>
	cssTokens(css).map(({ kind, text, open }) => [kind, text, ...(open ? ['open'] : [])]);

describe('cssTokens', () => {
	it.each([
		['a comment mark in a string is text', `"/*" b "*/"`, ['string', 'text', 'string']],
		['a string in a comment is a comment', `/* " */ b`, ['comment', 'text']],
		['an unquoted url holds comment marks and quotes', `url( /*") b`, ['text', 'url', 'text']],
		['however url is spelled', String.raw`\75 R\6c(/*) b`, ['text', 'url', 'text']],
		['a quoted url is a function', `url("/*") b`, ['text', 'string', 'text']],
		['another function is not a url', `xurl(a"/*")`, ['text', 'string', 'text']]
	])('%s', (_name, css, expected) => {
		expect(cssTokens(css).map(({ kind }) => kind)).toEqual(expected);
	});

	it('ends a string where a browser does', () => {
		expect(kinds(`"a\nb`)).toEqual([
			['string', '"a'],
			['text', '\nb']
		]);
		// Escaped, a line break goes on, as does one that only ends a hex escape.
		expect(kinds('"a\\\r\nb"')).toEqual([['string', '"a\\\nb"']]);
		expect(kinds("'\\41\fb'")).toEqual([['string', "'\\41\nb'"]]);
	});

	it('says what never ends', () => {
		expect(kinds('a /* b')).toEqual([
			['text', 'a '],
			['comment', '/* b', 'open']
		]);
		expect(kinds('url(a').at(-1)).toEqual(['url', '(a', 'open']);
		expect(kinds('url(a\\').at(-1)).toEqual(['url', '(a\\', 'open']);
	});
});
