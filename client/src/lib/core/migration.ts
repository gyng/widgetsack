import { normalizeGridTrackCount } from './gridDimensions';
// Version-aware parse + v1→v2 migration. v1 (flat `widgets[]` per monitor) migrates to
// v2 by dropping every widget into the `floating` layer (absolute rects unchanged) under
// an empty flow root — so existing/demo layouts render identically. v2 is validated
// structurally; individually malformed leaves are dropped (mirrors the v1 convention).
// Pure; ZERO Svelte/Tauri. Co-located vitest tests in migration.test.ts.
//
// Lives alongside ./layout.ts (v1) and ./layoutTree.ts (v2). The v1 `parseLayout` in
// layout.ts is left intact for v1-only callers; `parseLayoutAny` is the new
// version-aware front door the editor uses — it always normalises to v2.

import {
	type Layout as LayoutV1,
	type WidgetInstance,
	parseLayout as parseLayoutV1
} from './layout';
import { LAYOUT_MODES } from './layoutTree';
import {
	type Align,
	type Container,
	type Group,
	type Justify,
	type LayoutNode,
	type LayoutV2,
	type Leaf,
	type Length,
	type MonitorLayout,
	type Pad,
	emptyRoot
} from './layoutTree';
import { parseBackgroundSpec } from './background';
import { parseGridSpec } from './cells';
import { parseCondition } from './condition';

export type AnyLayout = LayoutV1 | LayoutV2;

// ---- public: version-aware entry -----------------------------------------

/**
 * Parse raw JSON into a v2 `LayoutV2` regardless of stored version (so callers deal
 * with one shape). v1 (or a missing/undefined version with `widgets[]`) is validated by
 * the existing v1 `parseLayout` then migrated; v2 is validated directly. Returns null
 * only on unrecoverable structural failure (the caller falls back to a default).
 */
export function parseLayoutAny(raw: unknown): LayoutV2 | null {
	if (typeof raw !== 'object' || raw === null) return null;
	const obj = raw as Record<string, unknown>;
	const version = obj.version;

	if (version === 2) return parseLayoutV2(obj);
	if (version !== undefined && version !== 1) return null; // unknown / non-numeric version

	// Treat v1, or a legacy file with no version but a widgets[] shape, as v1.
	const v1raw = version === undefined ? { version: 1, ...obj } : raw;
	const v1 = parseLayoutV1(v1raw);
	if (v1 === null) return null;
	return migrateV1(v1);
}

// ---- v1 → v2 migration (no data moves) -----------------------------------

/** Wrap one v1 widget as a floating leaf (absolute rect preserved verbatim). */
function floatingLeafOf(w: WidgetInstance): Leaf {
	return { id: w.id, unit: w };
}

/**
 * Migrate a validated v1 Layout to v2: every widget becomes a floating leaf; root empty.
 * Widgets whose `rect` is not a full numeric rect are dropped (v1's `isWidgetInstance`
 * only checks that `rect` is an object, so a malformed `rect:{}` could otherwise reach
 * the solver as a Rect with undefined coords).
 */
export function migrateV1(v1: LayoutV1): LayoutV2 {
	const monitors: Record<string, MonitorLayout> = {};
	for (const [id, mon] of Object.entries(v1.monitors)) {
		const floating = mon.widgets.filter((w) => isRect(w.rect)).map(floatingLeafOf);
		monitors[id] = { root: emptyRoot(), floating };
	}
	return { version: 2, monitors };
}

// ---- monitor-key migration (index → stable device key) --------------------

/**
 * Remap legacy monitor keys to the stable identity keys of today, using `mapping` (legacy key →
 * stable key) gathered by the adapter from the CURRENT enumeration. Two legacy generations exist:
 * the NUMERIC `availableMonitors()` index ('1' — reshuffled across reboots/hot-plugs) and the GDI
 * device tag ('DISPLAY3' — re-numbered by Windows whenever displays re-enumerate, which on
 * 2026-09-19 put a layout on the wrong monitor). Positionally correct at migration time, stable
 * ever after. 'default' (the primary) and any key the mapping doesn't name pass through; a legacy
 * key with no current monitor (unplugged) is kept as-is so its layout isn't orphaned silently.
 * When two legacy keys in the file map to one stable key, only one can move there: a key in
 * `preferred` (pinned to the monitor by saved window evidence — `LegacyKeyMapping.evidence`) beats
 * one that merely carries the monitor's name today, and otherwise the first in file order wins;
 * the loser keeps its legacy key rather than silently vanishing. Returns null when nothing
 * needed remapping (caller skips the save). Pure, and generic over the monitor VALUE so the
 * adapter can remap the raw on-disk JSON record without round-tripping it through the parser
 * (which would strip fields the structural whitelist doesn't know).
 */
export function migrateMonitorKeys<T>(
	monitors: Record<string, T>,
	mapping: Record<string, string>,
	preferred: ReadonlySet<string> = new Set()
): Record<string, T> | null {
	// Any non-default key the mapping names is legacy: a pre-device-key enumeration index ('1')
	// or a GDI device tag ('DISPLAY3') from before stable identity keys — Windows re-numbers those.
	const target = (key: string): string | undefined => {
		const next = key !== 'default' && Object.hasOwn(mapping, key) ? mapping[key] : undefined;
		return typeof next === 'string' && next && next !== key && next !== '__proto__'
			? next
			: undefined;
	};
	// Decide the winner per stable key up front (preferred keys first, then file order) so the
	// output can still be built in file order. An existing (already-migrated) entry is never
	// clobbered by a remapped legacy one.
	const winner = new Map<string, string>(); // stable key → the legacy key that moves there
	const legacyKeys = Object.keys(monitors).filter((k) => target(k) !== undefined);
	for (const key of [...legacyKeys.filter((k) => preferred.has(k)), ...legacyKeys]) {
		const next = target(key)!;
		if (!Object.hasOwn(monitors, next) && !winner.has(next)) winner.set(next, key);
	}
	let changed = false;
	const out: Record<string, T> = {};
	for (const [key, mon] of Object.entries(monitors)) {
		// JSON.parse keeps "__proto__" as an own key; assigning it would rewrite the map's prototype.
		if (key === '__proto__') continue;
		const next = target(key);
		if (next !== undefined && winner.get(next) === key) {
			out[next] = mon;
			changed = true;
		} else {
			out[key] = mon;
		}
	}
	return changed ? out : null;
}

// ---- v2 structural validation --------------------------------------------

// A structurally broken monitor entry is DROPPED rather than failing the
// whole file: one hand-edited or truncated record must not take every other monitor's layout down
// with it. The caller can tell "dropped" from "absent" by checking the raw `monitors` keys — the
// useLayoutDocument backs the file up + loads an empty root for a dropped entry instead of the demo seed.
function parseLayoutV2(obj: Record<string, unknown>): LayoutV2 | null {
	if (typeof obj.monitors !== 'object' || obj.monitors === null || Array.isArray(obj.monitors)) {
		return null;
	}
	const monitors: Record<string, MonitorLayout> = {};
	for (const [id, mon] of Object.entries(obj.monitors as Record<string, unknown>)) {
		const parsed = parseMonitor(mon);
		// JSON.parse keeps "__proto__" as an own key; assigning it would rewrite the map's prototype.
		if (parsed === null || id === '__proto__') {
			continue;
		}
		monitors[id] = parsed;
	}
	return { version: 2, monitors };
}

function parseMonitor(raw: unknown): MonitorLayout | null {
	if (typeof raw !== 'object' || raw === null) return null;
	const o = raw as Record<string, unknown>;

	const root = parseContainer(o.root);
	if (root === null) return null;

	const floatingRaw = o.floating;
	if (floatingRaw !== undefined && !Array.isArray(floatingRaw)) return null;
	const floating: Leaf[] = Array.isArray(floatingRaw)
		? floatingRaw.map((raw) => parseLeaf(raw)).filter((l): l is Leaf => l !== null)
		: [];

	// The per-monitor wallpaper layer (optional). A malformed background is dropped (→ undefined),
	// never fatal to the monitor.
	const background = parseBackgroundSpec(o.background);
	const mode = LAYOUT_MODES.find((known) => known === o.mode);
	const grid = parseGridSpec(o.grid);

	// Per-monitor theme override (optional). A bare string is kept verbatim ('' = explicit default,
	// distinct from absent = inherit the top-level theme); any non-string is dropped to undefined.
	const theme = typeof o.theme === 'string' ? (o.theme as string) : undefined;

	return {
		root,
		floating,
		...(mode ? { mode } : {}),
		...(grid ? { grid } : {}),
		...(background ? { background } : {}),
		...(theme !== undefined ? { theme } : {})
	};
}

// Tolerate a missing/non-object root by substituting an empty root; reject a present
// root with a bad `kind` (a structural authoring error) by failing the monitor.
function parseContainer(raw: unknown, depth = 0): Container | null {
	if (typeof raw !== 'object' || raw === null) return emptyRoot();
	const o = raw as Record<string, unknown>;
	const kind = o.kind;
	if (kind !== 'row' && kind !== 'col' && kind !== 'grid') return null;
	if (typeof o.id !== 'string') return null;

	const childrenRaw = o.children;
	const children: LayoutNode[] = Array.isArray(childrenRaw)
		? childrenRaw.map((raw) => parseNode(raw, depth + 1)).filter((n): n is LayoutNode => n !== null)
		: [];

	const c: Container = { id: o.id, kind, children };
	if (isLength(o.basis)) c.basis = o.basis as Length;
	if (typeof o.cols === 'number') c.cols = normalizeGridTrackCount(o.cols);
	if (typeof o.rows === 'number') c.rows = normalizeGridTrackCount(o.rows);
	if (typeof o.gap === 'number') c.gap = o.gap;
	if (isPad(o.pad)) c.pad = o.pad as Pad;
	if (isPad(o.margin)) c.margin = o.margin as Pad;
	if (isAlign(o.align)) c.align = o.align as Align;
	if (isJustify(o.justify)) c.justify = o.justify as Justify;
	if (isRect(o.bounds)) c.bounds = o.bounds as Container['bounds'];
	if (typeof o.overlap === 'boolean') c.overlap = o.overlap;
	// Grid cell sizing + per-track weights — these MUST be whitelisted or a saved grid silently loses
	// its non-uniform sizing on reload (the whitelist is the persistence contract; see parseLeaf).
	if (typeof o.cellW === 'number') c.cellW = o.cellW;
	if (typeof o.cellH === 'number') c.cellH = o.cellH;
	if (typeof o.aspect === 'number') c.aspect = o.aspect;
	if (isNumberArray(o.colFr)) c.colFr = o.colFr;
	if (isNumberArray(o.rowFr)) c.rowFr = o.rowFr;
	const condition = parseCondition(o.condition);
	if (condition) c.condition = condition;
	if (typeof o.pair === 'object' && o.pair !== null)
		c.pair = Object.fromEntries(
			Object.entries(o.pair).map(([id, basis]) => [id, isLength(basis) ? (basis as Length) : null])
		);
	return c;
}

/** A finite-number array (grid track weights colFr/rowFr). */
function isNumberArray(v: unknown): v is number[] {
	return Array.isArray(v) && v.every((n) => typeof n === 'number' && Number.isFinite(n));
}

/**
 * Parse ONE layout node (container or leaf) through the same structural whitelist the v2
 * layout file goes through — for callers validating a node-shaped JSON outside a full layout
 * (a plugin package's template tree, core/pluginPackage.ts). Malformed children inside a
 * container are dropped (the v2 convention); a malformed root returns null. Never throws.
 */
export function parseLayoutNode(raw: unknown): LayoutNode | null {
	return parseNode(raw);
}

function parseNode(raw: unknown, depth = 0): LayoutNode | null {
	if (depth > 64) return null;
	if (typeof raw !== 'object' || raw === null) return null;
	const o = raw as Record<string, unknown>;
	if (o.kind === 'row' || o.kind === 'col' || o.kind === 'grid') return parseContainer(o, depth);
	if ('unit' in o) return parseLeaf(o, depth);
	return null;
}

function parseLeaf(raw: unknown, depth = 0): Leaf | null {
	if (typeof raw !== 'object' || raw === null) return null;
	const o = raw as Record<string, unknown>;
	let unit = o.unit;
	if (!isUnit(unit)) return null;
	if ((unit as Group).kind === 'group') {
		const source = unit as Record<string, unknown>;
		const child = parseNode(source.child, depth + 1);
		const def = typeof source.def === 'string' ? source.def : undefined;
		if (!child && !def) return null;
		const size = source.size as Record<string, unknown> | undefined;
		unit = {
			...source,
			def,
			child: child ?? emptyRoot(),
			size:
				size &&
				typeof size.w === 'number' &&
				Number.isFinite(size.w) &&
				typeof size.h === 'number' &&
				Number.isFinite(size.h)
					? { w: size.w, h: size.h }
					: { w: 0, h: 0 }
		};
	}
	const id = typeof o.id === 'string' ? o.id : (unit as { id: string }).id;
	const lf: Leaf = { id, unit: unit as WidgetInstance | Group };
	if (isLength(o.basis)) lf.basis = o.basis as Length;
	// Per-side box + placement persist with the leaf (the whitelist must list every kept field, or it
	// silently drops on reload). `isPad` covers both number and {t,r,b,l} for margin/pad.
	if (isPad(o.margin)) lf.margin = o.margin as Pad;
	if (isPad(o.pad)) lf.pad = o.pad as Pad;
	if (isHAlign(o.halign)) lf.halign = o.halign as Leaf['halign'];
	if (isVAlign(o.valign)) lf.valign = o.valign as Leaf['valign'];
	return lf;
}

// A unit is either a primitive WidgetInstance or a Group. A group needs a `def` id OR a
// non-null inline `child` (a `child: null` group has nothing to render).
function isUnit(u: unknown): boolean {
	if (typeof u !== 'object' || u === null) return false;
	const o = u as Record<string, unknown>;
	if (o.kind === 'group') {
		return (
			typeof o.id === 'string' &&
			(typeof o.def === 'string' || (o.child !== undefined && o.child !== null))
		);
	}
	return (
		typeof o.id === 'string' &&
		typeof o.type === 'string' &&
		isRect(o.rect) &&
		typeof o.config === 'object' &&
		o.config !== null
	);
}

// ---- small validators ----------------------------------------------------

function isRect(r: unknown): boolean {
	if (typeof r !== 'object' || r === null) return false;
	const o = r as Record<string, unknown>;
	return (
		typeof o.x === 'number' &&
		typeof o.y === 'number' &&
		typeof o.w === 'number' &&
		typeof o.h === 'number'
	);
}

function isPad(p: unknown): boolean {
	if (typeof p === 'number') return true;
	if (typeof p !== 'object' || p === null) return false;
	const o = p as Record<string, unknown>;
	return ['t', 'r', 'b', 'l'].every((k) => typeof o[k] === 'number');
}

function isAlign(a: unknown): boolean {
	return a === 'start' || a === 'center' || a === 'end' || a === 'stretch';
}

function isHAlign(a: unknown): boolean {
	return a === 'left' || a === 'right' || a === 'center' || a === 'fill';
}

function isVAlign(a: unknown): boolean {
	return a === 'top' || a === 'middle' || a === 'bottom' || a === 'fill';
}

function isJustify(j: unknown): boolean {
	return j === 'start' || j === 'center' || j === 'end' || j === 'between' || j === 'around';
}

function isLength(b: unknown): boolean {
	// Length = number | 'auto' | 'content' | { fr }. Omitting 'content' here silently DROPPED a hug
	// (content) basis on every load (parseLeaf / parseContainer), so a hugged widget/group looked
	// right in the studio (in-memory) but clipped on the overlay (re-parsed) — the Network "hug
	// clips" bug.
	if (b === 'auto' || b === 'content' || typeof b === 'number') return true;
	return typeof b === 'object' && b !== null && typeof (b as { fr?: unknown }).fr === 'number';
}
