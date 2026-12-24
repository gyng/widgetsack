import { describe, expect, it } from 'vitest';
import type { WidgetInstance } from './layout';
import { container, emptyRoot, group, leaf, type Library, type MonitorLayout } from './layoutTree';
import { BUILTIN_THEMES } from './builtinThemes';
import { safeTokenEntry, tokensToCss } from './tokens';
import { assembleStyles, cssAttrValue, cssBraceImbalance, scopeCss } from './style';

const prim = (id: string, css?: string): WidgetInstance => ({
	id,
	type: 'gauge',
	rect: { x: 0, y: 0, w: 10, h: 10 },
	config: {},
	...(css ? { css } : {})
});

describe('scopeCss', () => {
	it('wraps css in the selector', () => {
		expect(scopeCss('color: red', '[data-w="x"]')).toBe('[data-w="x"] {\ncolor: red\n}');
	});
	it('returns empty for blank css', () => {
		expect(scopeCss(undefined, '[data-w="x"]')).toBe('');
		expect(scopeCss('   ', '[data-w="x"]')).toBe('');
	});

	it('refuses css whose braces would escape the scope wrapper, reporting why', () => {
		const reasons: string[] = [];
		const escape = 'color: red } body { background: url(https://evil.example/x) } .x {';
		expect(scopeCss(escape, '[data-w="x"]', (r) => reasons.push(r))).toBe('');
		expect(reasons).toEqual(['a "}" closes more blocks than were opened']);
		// an unclosed block is refused too (it would swallow everything after the wrapper)
		expect(scopeCss('.a { color: red', '[data-w="x"]')).toBe('');
		expect(cssBraceImbalance('.a { .b { color: red }')).toBe('1 unclosed "{"');
	});

	it('balances the way the browser tokenizes: comments and strings are opaque, a bare newline ends a string', () => {
		// braces inside comments / quoted strings are not blocks
		expect(cssBraceImbalance('.a { content: "}"; /* } */ }')).toBeNull();
		expect(cssBraceImbalance(".a { content: '{'; }")).toBeNull();
		// an escaped quote or an escaped newline continues the string
		expect(cssBraceImbalance('.a { content: "a\\"}"; }')).toBeNull();
		expect(cssBraceImbalance('.a { content: "a\\\nb}"; }')).toBeNull();
		// an unterminated comment swallows the rest (like the browser) — the open block stays open
		expect(cssBraceImbalance('.a { /* never closed }')).toBe('1 unclosed "{"');
		// BUT a bare newline terminates a bad string, so the `}` after it is real and escapes
		const badString = 'color: red; content: "\n} body { color: red } .x {';
		expect(cssBraceImbalance(badString)).toBe('a "}" closes more blocks than were opened');
		expect(scopeCss('.value { fill: red }', '[data-w="x"]')).toContain('fill: red');
	});

	it('flags an unclosed comment even when the braces balance (it would swallow what follows)', () => {
		expect(cssBraceImbalance('.a { color: red } /* open')).toBe('an unclosed "/*" comment');
		expect(cssBraceImbalance('.a { color: red } /* ok */')).toBeNull();
	});

	// CSS the browser accepts must not be refused: a refused theme is dropped WHOLE.
	it.each([
		[
			'a quote in a // pseudo-comment line',
			".a { color: red; }\n// don't do this\n.b { color: blue }"
		],
		['an escaped quote outside a string', ".it\\'s { color: red }"],
		['an escaped brace outside a string', '.a\\{b { color: red }'],
		['an unquoted url() with /* in it', '.a { background: url(https://x/a/*b.png) }'],
		['an unquoted url() with a quote and braces in it', ".a { background: url(a'b}{.png) }"],
		['an unquoted url() with an escaped paren', '.a { background: url(a\\)}.png) }'],
		['a quoted url() whose string holds a brace', '.a { background: url( "a}.png" ) }'],
		['an upper-case URL()', '.a { background: URL(x/*y) }'],
		['a url() at the very start', 'url(a/*b{.png) .a { color: red }'],
		['a string left open at the end (the joining newline ends it)', '.a { color: red } "open'],
		['a bad string ended by a newline', '"open\n.a { color: red }']
	])('accepts %s', (_, css) => {
		expect(cssBraceImbalance(css)).toBeNull();
	});

	it.each([
		['a missing "}"', '.a { color: red', '1 unclosed "{"'],
		['an extra "}"', '.a { color: red } }', 'a "}" closes more blocks than were opened'],
		['an unclosed comment', '.a { color: red } /* open', 'an unclosed "/*" comment'],
		[
			'a function named like url (not a url token)',
			'.a { x: 1 } myurl(/*)',
			'an unclosed "/*" comment'
		],
		['an unclosed comment inside an open block', '.a { /* open', '1 unclosed "{"'],
		['an unterminated url() swallowing a brace', '.a { background: url(x }', '1 unclosed "{"'],
		[
			'an unterminated url() swallowing what follows',
			'.a { color: red } url(x',
			'an unclosed "url("'
		],
		['an empty url( at the very end', '.a { color: red } url(  ', 'an unclosed "url("']
	])('rejects %s', (_, css, reason) => {
		expect(cssBraceImbalance(css)).toBe(reason);
	});

	it('accepts every token block tokensToCss emits, including escapes outside strings', () => {
		const tokens = { '--a': "\\'x", '--b': '\\{', '--d': '"}"' };
		for (const v of Object.values(tokens)) expect(safeTokenEntry('--k', v), v).toBe(true);
		expect(cssBraceImbalance(tokensToCss(tokens))).toBeNull();
	});

	it('accepts every built-in theme', () => {
		for (const t of BUILTIN_THEMES) expect(cssBraceImbalance(t.css), t.id).toBeNull();
	});
});

it("puts a widget's own font weight on all of its text", () => {
	const unit = { ...prim('w'), tokens: { '--np-font-weight': '700' } };
	const css = assembleStyles({ monitor: { root: emptyRoot(), floating: [leaf(unit)] } });
	expect(css).toContain(
		'[data-w="w"][data-w="w"] :where(*) { font-weight: var(--np-font-weight); }'
	);
});

describe('assembleStyles', () => {
	it('orders theme → def → instance, each scoped correctly', () => {
		const lib: Library = {
			version: 1,
			defs: [
				{
					id: 'cg',
					name: 'cg',
					size: { w: 1, h: 1 },
					child: leaf(prim('x')),
					css: '.value { fill: red }'
				}
			]
		};
		const monitor: MonitorLayout = {
			root: container('root', 'col', [leaf(prim('flowA', 'color: lime'))]),
			floating: [
				leaf(prim('floatB', 'opacity: 0.5')),
				leaf(
					group('grp', { w: 1, h: 1 }, leaf(prim('inner')), { def: 'cg', css: 'filter: blur(1px)' })
				)
			]
		};
		const css = assembleStyles({ themeCss: ':root { --np-accent: gold }', library: lib, monitor });

		expect(css).toContain(':root { --np-accent: gold }');
		expect(css).toContain('[data-def="cg"] {\n.value { fill: red }\n}');
		expect(css).toContain('[data-w="flowA"] {\ncolor: lime\n}');
		expect(css).toContain('[data-w="floatB"] {\nopacity: 0.5\n}');
		expect(css).toContain('[data-group][data-id="grp"] {\nfilter: blur(1px)\n}');
		// theme first, instance css after the def css
		expect(css.indexOf(':root')).toBeLessThan(css.indexOf('[data-def='));
		expect(css.indexOf('[data-def=')).toBeLessThan(css.indexOf('[data-w="flowA"'));
	});

	it('collects css of widgets nested INSIDE a group (recurses the group child tree)', () => {
		// A group is a leaf in its parent tree but owns a nested child tree; its inner widgets' css must
		// still be assembled, scoped to each inner [data-w] — in flow AND floating groups. Regression:
		// the demoSeed now-playing widget (a floating group) rendered unstyled (two covers) because the
		// inner leaf's crossfade css was skipped.
		const monitor: MonitorLayout = {
			root: container('root', 'col', [
				leaf(group('gFlow', { w: 1, h: 1 }, leaf(prim('deep', 'color: red')), {}))
			]),
			floating: [leaf(group('gFloat', { w: 1, h: 1 }, leaf(prim('floatDeep', 'opacity: 0')), {}))]
		};
		const css = assembleStyles({ monitor });
		// Inner ids are namespaced by the group leaf id + '/', matching FlowNode's rendered data-w.
		expect(css).toContain(scopeCss('color: red', '[data-w="gFlow/deep"]'));
		expect(css).toContain(scopeCss('opacity: 0', '[data-w="gFloat/floatDeep"]'));
	});

	it('scopes per-widget token overrides to [data-w], before that widget css', () => {
		const w: WidgetInstance = {
			id: 'w1',
			type: 'gauge',
			rect: { x: 0, y: 0, w: 10, h: 10 },
			config: {},
			tokens: { '--np-accent': 'gold' },
			css: 'color: lime'
		};
		const monitor: MonitorLayout = { root: emptyRoot(), floating: [leaf(w)] };
		const css = assembleStyles({ monitor });
		expect(css).toContain('[data-w="w1"] {\n\t--np-accent: gold;\n}');
		// the scoped tokens come before the widget's own css
		expect(css.indexOf('--np-accent: gold')).toBeLessThan(css.indexOf('color: lime'));
	});

	it('scopes per-group token overrides to [data-group]', () => {
		const monitor: MonitorLayout = {
			root: emptyRoot(),
			floating: [
				leaf(group('g1', { w: 1, h: 1 }, leaf(prim('inner')), { tokens: { '--np-fg': '#000' } }))
			]
		};
		const css = assembleStyles({ monitor });
		expect(css).toContain('[data-group][data-id="g1"] {\n\t--np-fg: #000;\n}');
	});

	it('omits a scoped token block when tokens is empty', () => {
		const w: WidgetInstance = {
			id: 'w2',
			type: 'gauge',
			rect: { x: 0, y: 0, w: 10, h: 10 },
			config: {},
			tokens: {}
		};
		const monitor: MonitorLayout = { root: emptyRoot(), floating: [leaf(w)] };
		expect(assembleStyles({ monitor })).toBe('');
	});

	it('is empty when there is no theme and no css anywhere', () => {
		const monitor: MonitorLayout = { root: emptyRoot(), floating: [leaf(prim('a'))] };
		expect(assembleStyles({ monitor })).toBe('');
	});

	it('skips a library def with no css (nothing pushed for its [data-def] block)', () => {
		const lib: Library = {
			version: 1,
			defs: [{ id: 'blank', name: 'blank', size: { w: 1, h: 1 }, child: leaf(prim('x')) }]
		};
		const monitor: MonitorLayout = { root: emptyRoot(), floating: [] };
		expect(assembleStyles({ library: lib, monitor })).toBe('');
	});

	it('skips a node that is neither a container nor a leaf (malformed/stale layout data)', () => {
		// LayoutNode is nominally Container | Leaf, but a hand-edited or stale widgets.json could carry
		// a node satisfying neither shape (no `kind` in row/col/grid, no `unit`); walk() must degrade to
		// a no-op for it rather than throwing.
		const ghost = { id: 'ghost' } as unknown as ReturnType<typeof leaf>;
		const monitor: MonitorLayout = {
			root: container('root', 'col', [leaf(prim('a', 'color: red')), ghost]),
			floating: []
		};
		expect(() => assembleStyles({ monitor })).not.toThrow();
		const css = assembleStyles({ monitor });
		expect(css).toContain('[data-w="a"]');
		expect(css).not.toContain('ghost');
	});

	it('drops a def / instance css block that would escape its scope, reporting the selector', () => {
		const escape = 'color: red } body { display: none } .x {';
		const lib: Library = {
			version: 1,
			defs: [{ id: 'bad', name: 'bad', size: { w: 1, h: 1 }, child: leaf(prim('x')), css: escape }]
		};
		const monitor: MonitorLayout = {
			root: container('root', 'col', [leaf(prim('ok', 'color: lime'))]),
			floating: [leaf(prim('evil', escape))]
		};
		const rejected: string[] = [];
		const css = assembleStyles({
			library: lib,
			monitor,
			onRejectCss: (sel, reason) => rejected.push(`${sel}: ${reason}`)
		});
		expect(css).toBe('[data-w="ok"] {\ncolor: lime\n}');
		expect(rejected).toEqual([
			'[data-def="bad"]: a "}" closes more blocks than were opened',
			'[data-w="evil"]: a "}" closes more blocks than were opened'
		]);
		// without a reporter the block is still dropped, silently
		expect(assembleStyles({ library: lib, monitor })).toBe('[data-w="ok"] {\ncolor: lime\n}');
	});

	it.each([
		['an unclosed block', ':root { --np-accent: gold', '1 unclosed "{"'],
		['an unclosed comment', ':root { --np-accent: gold } /* note', 'an unclosed "/*" comment']
	])(
		'drops a theme with %s (reported) so it cannot swallow the tokens and widget css after it',
		(_, theme, reason) => {
			const lib: Library = {
				version: 1,
				defs: [
					{ id: 'd', name: 'd', size: { w: 1, h: 1 }, child: leaf(prim('x')), css: 'color: red' }
				]
			};
			const rejected: string[] = [];
			const css = assembleStyles({
				themeCss: theme,
				tokenCss: ':root { --np-fg: white }',
				library: lib,
				monitor: { root: emptyRoot(), floating: [] },
				onRejectCss: (sel, r) => rejected.push(`${sel}: ${r}`)
			});
			expect(css).toBe(':root { --np-fg: white }\n[data-def="d"] {\ncolor: red\n}');
			expect(rejected).toEqual([`theme: ${reason}`]);
		}
	);

	it('emits token overrides after the theme so they win the cascade', () => {
		const css = assembleStyles({
			themeCss: ':root { --np-fg: red }',
			tokenCss: ':root { --np-fg: white }',
			monitor: { root: emptyRoot(), floating: [] }
		});
		expect(css).toBe(':root { --np-fg: red }\n:root { --np-fg: white }');
	});

	it('prepends the DEFAULT_TOKENS :root base when includeDefaults, before the theme', () => {
		const monitor: MonitorLayout = { root: emptyRoot(), floating: [] };
		const css = assembleStyles({
			themeCss: ':root { --np-accent: gold }',
			monitor,
			includeDefaults: true
		});
		// the default accent appears first (the base), the theme override after it (theme wins)
		expect(css.indexOf('--np-accent: rgb(119, 196, 211)')).toBeLessThan(
			css.indexOf('--np-accent: gold')
		);
		expect(css.startsWith(':root {')).toBe(true);
	});
});

describe('selector escaping', () => {
	const evil = 'x"],body{background:url(https://evil.example/p.png)}[y="';

	it('cssAttrValue escapes quotes, backslashes, control chars and < so a value stays inside its attribute selector', () => {
		expect(cssAttrValue('plain-id_1/x')).toBe('plain-id_1/x');
		expect(cssAttrValue('a"b')).toBe(String.raw`a\"b`);
		expect(cssAttrValue(String.raw`a\b`)).toBe(String.raw`a\\b`);
		expect(cssAttrValue('a\nb\u0000c\u007f')).toBe(String.raw`a\a b\fffd c\7f `);
		expect(cssAttrValue('</style>')).toBe(String.raw`\3c /style>`);
	});

	it('an adversarial def / widget / group id cannot escape its scope into a top-level rule', () => {
		const mon: MonitorLayout = {
			root: container('r', 'row', [
				leaf(prim(evil, 'color: red')),
				leaf(
					group(evil + 'g', { w: 1, h: 1 }, emptyRoot(), {
						css: 'color: blue',
						tokens: { '--np-fg': 'red' }
					})
				)
			]),
			floating: []
		};
		const library: Library = {
			version: 1,
			defs: [{ id: evil, name: 'd', size: { w: 1, h: 1 }, child: emptyRoot(), css: 'color: green' }]
		};
		const css = assembleStyles({ library, monitor: mon });
		expect(css).not.toMatch(/[^\\]"\],body/);
		expect(css).toContain(`[data-def="${cssAttrValue(evil)}"]`);
		// every rule must start with one of our scoped attribute selectors — no bare `body{` rule
		for (const line of css.split('\n').filter((l) => l.endsWith('{'))) {
			expect(line).toMatch(/^\[data-(def|w|group)/);
		}
		expect(
			assembleStyles({
				library: { version: 1, defs: [{ ...library.defs[0], id: '</style><b>' }] },
				monitor: { root: emptyRoot(), floating: [] }
			})
		).not.toContain('<');
	});
});
