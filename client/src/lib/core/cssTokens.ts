// The few kinds of CSS token whose bodies hide what is in them, found the way a browser finds them.
// Checking a stranger's CSS depends on this: read one string or comment differently from the browser and
// a rule can be hidden from the check.

type Kind = 'comment' | 'string' | 'url' | 'text';
/** `open`: the CSS ended inside it. */
export type CssToken = { kind: Kind; text: string; open: boolean };

const ESCAPE = String.raw`\\(?:[0-9a-f]{1,6}\s?|[^])`;
const token = (source: string) => new RegExp(source, 'iy');
const COMMENT = token(String.raw`/\*[^]*?(\*/|$)`);
// A newline ends a string too, and is not part of it.
const STRING = token(
	`"(?:${ESCAPE}|[^"\\\\\\n])*("|(?=\\n)|$)|'(?:${ESCAPE}|[^'\\\\\\n])*('|(?=\\n)|$)`
);
const NAME = token(`(?:${ESCAPE}|[\\w\\u0080-\\uffff-])+`);
// Unquoted, everything up to the ")" is the address: quotes, braces and comment marks included.
const URL_BODY = token(String.raw`\(\s*(?!["'\s])(?:${ESCAPE}|[^\\)])*(\)|\\?$)`);

/** CSS escapes as the characters they stand for. */
export const decodeCssEscapes = (css: string): string =>
	// `\` + 1–6 hex digits + one optional whitespace char, or `\` + any other single char (which stands
	// for itself). A lone trailing `\` is dropped.
	css.replace(/\\(?:([0-9a-fA-F]{1,6})\s?|([\s\S]|$))/g, (_m, hex, ch) => {
		if (hex === undefined) return ch;
		const code = parseInt(hex, 16);
		return code === 0 || code > 0x10ffff ? '\ufffd' : String.fromCodePoint(code);
	});

/** Split CSS into comments, strings, unquoted urls and the text between them. */
export function cssTokens(source: string): CssToken[] {
	const css = source.replace(/\r\n?|\f/g, '\n'); // as a browser reads it
	const out: CssToken[] = [];
	let at = 0;
	const take = (pattern: RegExp) => {
		pattern.lastIndex = at;
		return pattern.exec(css);
	};
	const push = (kind: Kind, text: string, open = false) => {
		const last = out.at(-1);
		if (kind === 'text' && last?.kind === 'text') last.text += text;
		else out.push({ kind, text, open });
		at += text.length;
	};
	while (at < css.length) {
		const comment = take(COMMENT);
		const string = !comment && take(STRING);
		if (comment) push('comment', comment[0], !comment[1]);
		else if (string) push('string', string[0]);
		else {
			const name = take(NAME)?.[0];
			push('text', name ?? css[at]);
			const body = name && decodeCssEscapes(name).toLowerCase() === 'url' && take(URL_BODY);
			if (body) push('url', body[0], body[1] !== ')');
		}
	}
	return out;
}
