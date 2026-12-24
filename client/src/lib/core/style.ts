// Theming injection helpers (Phase 7). `scopeCss` wraps a user CSS block so it's scoped
// to one widget via native CSS nesting; `assembleStyles` builds the full stylesheet for a
// monitor in cascade order (global theme → per-def → per-instance). Pure, ZERO Svelte/
// Tauri — the Svelte <StyleLayer> just injects the returned string; a React port reuses
// this verbatim. Co-located vitest tests in style.test.ts.

import {
	type Leaf,
	type LayoutNode,
	type Library,
	type MonitorLayout,
	isContainer,
	isGroup,
	isLeaf
} from './layoutTree';
import { DEFAULT_TOKENS, fontAxisCss, tokensToCss } from './tokens';

/** A CSS name character: `url(` only starts a url token when `url` is a whole identifier. */
const NAME_CHAR = /[\w\u0080-\uffff-]/;

/** Whether an UNQUOTED url token (`url(` + optional whitespace + not a quote) starts at `i`. */
function unquotedUrlAt(css: string, i: number): boolean {
	if (css.slice(i, i + 4).toLowerCase() !== 'url(' || NAME_CHAR.test(css[i - 1] ?? ''))
		return false;
	let j = i + 4;
	while (/\s/.test(css[j] ?? '')) j++;
	return css[j] !== '"' && css[j] !== "'";
}

/**
 * Whether a CSS fragment's `{`/`}` are balanced the way the BROWSER's tokenizer will see them:
 * braces inside `/* … *\/` comments, quoted strings, escapes (`\{`) and an unquoted `url( … )` body
 * are ignored — but a string ends at an unescaped NEWLINE too (a "bad string" in CSS), so
 * `content: "` + newline can't hide a closing brace from us that the browser would honour. An
 * unclosed comment or unquoted `url(` is flagged too: concatenated with the CSS after it in the same
 * <style>, it would swallow the next rule. An open string needs no check — every fragment is joined
 * to what follows by a newline, which ends it. Returns the reason the fragment is NOT
 * self-contained, or null when it is. Pure.
 */
export function cssBraceImbalance(css: string): string | null {
	let depth = 0;
	let quote: string | null = null;
	let open: string | null = null;
	const n = css.length;
	let i = 0;
	while (i < n) {
		const c = css[i];
		if (quote) {
			// An escaped char (incl. an escaped newline, a legal string continuation) is skipped; a
			// bare newline terminates a (bad) string.
			if (c === '\\') i++;
			else if (c === quote || c === '\n') quote = null;
			i++;
		} else if (c === '\\') {
			i += 2; // an escape outside a string makes the next character literal (`\{`, `\'`)
		} else if (c === '/' && css[i + 1] === '*') {
			const end = css.indexOf('*/', i + 2);
			if (end === -1) open = 'an unclosed "/*" comment';
			i = end === -1 ? n : end + 2;
		} else if (unquotedUrlAt(css, i)) {
			// An unquoted url body is ONE token up to `)` (escapes honoured): `/*`, quotes and braces
			// inside it are not comments, strings or blocks. (`url("…")` is an ordinary function.)
			let j = i + 4;
			while (j < n && css[j] !== ')') j += css[j] === '\\' ? 2 : 1;
			if (j >= n) open = 'an unclosed "url("';
			i = j + 1;
		} else {
			if (c === '"' || c === "'") quote = c;
			else if (c === '{') depth++;
			else if (c === '}' && --depth < 0) return 'a "}" closes more blocks than were opened';
			i++;
		}
	}
	if (depth > 0) return `${depth} unclosed "{"`;
	return open;
}

/**
 * Escape `value` for use inside a DOUBLE-QUOTED CSS attribute selector (`[data-w="<value>"]`). Ids
 * come from shared sacks / packages, so a raw `"` would close the string and let the rest of the id
 * write top-level rules. A backslash and `"` are backslash-escaped; control chars (incl. newline,
 * which would end the string) and `<` (the HTML parser ends a <style> at `</style` even inside a CSS
 * string) become hex escapes — NUL as U+FFFD, like `CSS.escape`. Pure (core has no DOM `CSS.escape`).
 */
export function cssAttrValue(value: string): string {
	let out = '';
	for (const c of value) {
		const code = c.charCodeAt(0);
		if (c === '\\' || c === '"') out += `\\${c}`;
		else if (c === '<' || code < 0x20 || code === 0x7f)
			out += `\\${(code === 0 ? 0xfffd : code).toString(16)} `;
		else out += c;
	}
	return out;
}

/**
 * Scope a user CSS block to `selector` via native CSS nesting: `selector { <css> }`. Both
 * bare declarations (`color: red`) and nested selectors (`.value { … }`) work inside the
 * wrapper in a WebView2/Chromium runtime. Returns '' for empty/whitespace css. Pure.
 * (`@keyframes`/`@font-face` can't be nested — those belong in the global theme.)
 *
 * Widget/def CSS can arrive from a shared sack or a plugin package, and `} body { … } .x {` would
 * close the wrapper early and style the WHOLE studio/overlay — so a fragment whose braces don't
 * balance is REFUSED (returns '' and calls `report` with the reason) instead of being wrapped.
 */
export function scopeCss(
	css: string | undefined,
	selector: string,
	report?: (reason: string) => void
): string {
	const c = (css ?? '').trim();
	if (!c) return '';
	const reason = cssBraceImbalance(c);
	if (reason !== null) {
		report?.(reason);
		return '';
	}
	return `${selector} {\n${c}\n}`;
}

/**
 * Assemble a monitor's full stylesheet. Order encodes the cascade:
 *   0. (opt-in) the DEFAULT_TOKENS base at `:root`, so the token vocabulary is the actual runtime
 *      source of truth — a meter can read bare `var(--np-accent)` and a theme/override still wins
 *      because it comes later in the cascade. Off by default so the unit tests (and any non-widget
 *      caller) get just the authored CSS.
 *   1. the global theme, verbatim (sets tokens + may target `np-*` hooks)
 *   2. each library def's css, scoped to `[data-def="<id>"]` (styles every instance)
 *   3. each instance's per-widget token overrides + css (`[data-w="<id>"]`) and each group
 *      instance's (`[data-group][data-id="<id>"]`), most-specific last so it wins. The scoped tokens come
 *      just before that unit's css and beat the global `:root` tokens for this widget's subtree.
 * Pure — the host carries the matching `data-w`/`data-def`/`data-group` attributes.
 */
export function assembleStyles(opts: {
	themeCss?: string;
	library?: Library;
	monitor: MonitorLayout;
	includeDefaults?: boolean;
	/** Generated global token overrides, emitted right after the theme (so they win) but checked
	 * separately, so a broken theme is dropped without taking the overrides with it. */
	tokenCss?: string;
	/** Called for each css block REFUSED (unbalanced braces / unclosed comment), with the
	 * selector it would have been scoped to (`theme` / `tokens` for the global blocks) — so the host
	 * can surface it instead of silently dropping the styles. */
	onRejectCss?: (selector: string, reason: string) => void;
}): string {
	const parts: string[] = [];

	if (opts.includeDefaults) parts.push(tokensToCss(DEFAULT_TOKENS));

	// The theme is user/sack-authored and shares ONE <style> with everything below: an unclosed
	// `{` or `/*` would swallow every token override and widget style after it, on every
	// monitor. Drop it (reported) instead; the defaults and scoped css still apply.
	const globals = [
		['theme', opts.themeCss],
		['tokens', opts.tokenCss]
	] as const;
	for (const [label, raw] of globals) {
		const block = (raw ?? '').trim();
		if (!block) continue;
		const reason = cssBraceImbalance(block);
		if (reason === null) parts.push(block);
		else opts.onRejectCss?.(label, reason);
	}

	for (const def of opts.library?.defs ?? []) {
		const defSel = `[data-def="${cssAttrValue(def.id)}"]`;
		const s = scopeCss(def.css, defSel, (r) => opts.onRejectCss?.(defSel, r));
		if (s) parts.push(s);
	}

	const leafCss = (lf: Leaf, prefix: string): void => {
		const fullId = cssAttrValue(prefix + lf.id);
		const sel = isGroup(lf.unit) ? `[data-group][data-id="${fullId}"]` : `[data-w="${fullId}"]`;
		const tk = lf.unit.tokens;
		if (tk && Object.keys(tk).length) {
			const own = tokensToCss(tk, sel);
			parts.push(own);
			const axes = fontAxisCss(own, sel);
			if (axes) parts.push(axes);
		}
		const s = scopeCss(lf.unit.css, sel, (r) => opts.onRejectCss?.(sel, r));
		if (s) parts.push(s);
	};
	const walk = (node: LayoutNode, prefix: string): void => {
		if (isContainer(node)) {
			node.children.forEach((c) => walk(c, prefix));
			return;
		}
		if (isLeaf(node)) {
			leafCss(node, prefix);
			// A group is a leaf here but owns a NESTED child tree whose widgets render with ids
			// NAMESPACED by the group leaf id + '/' (FlowNode's prefixing — the load-bearing data-id
			// invariant). Recurse with that same prefix so the inner css scopes to the [data-w] those
			// widgets ACTUALLY render with — without this, anything inside a group (incl. the demoSeed
			// templates) renders unstyled (e.g. a now-playing widget showing two stacked covers).
			if (isGroup(node.unit)) walk(node.unit.child, `${prefix}${node.id}/`);
		}
	};
	walk(opts.monitor.root, '');
	// Floating items can be groups too — walk (not just leafCss) so their nested widgets are collected.
	opts.monitor.floating.forEach((lf) => walk(lf, ''));

	return parts.join('\n');
}
