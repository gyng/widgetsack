// treeThreats.ts — a pure scanner for UNTRUSTED layout trees: a widget def arriving in a shared sack,
// a plugin package's template tree, or a layout the AI assistant proposes. A tree is not just
// geometry — its units can carry capabilities: an `iframe` unit embeds a web page (unsandboxed
// and/or click-catching if its config says so), an `image` unit or a monitor `background` fetches
// a remote URL (an IP-leaking beacon the moment the layout renders), a `button` unit carries a
// macro of Home Assistant / media service calls fired on press, and any unit's `css` / `tokens`
// is injected into the page (the same reach a theme has — see cssThreats.ts). None of that is
// scanned by the structural parser (migration.ts), so this module reports it for a consent
// dialog and `sanitizeImportedTree` forces the iframe sandbox on before the tree is merged.
// Pure (no I/O, no DOM), unit-tested in treeThreats.test.ts.

import type { WidgetInstance } from './layout';
import {
	type Container,
	type Group,
	type LayoutNode,
	type Leaf,
	type MonitorLayout,
	type WidgetDef,
	isContainer,
	isGroup,
	isLeaf
} from './layoutTree';
import { isRemoteTarget, scanCssThreats, type CssThreat } from './cssThreats';
import { isWebPage, itemName, launcherItems } from './launcher';
import { normalizeMacro, openedBy, opensApp } from './macro';
import { usageProviders } from './aiUsage';

export type TreeThreatKind =
	| 'custom-html' // isolated inline HTML/JavaScript, still active imported content
	| 'iframe' // an embedded web page (its URL)
	| 'iframe-unsandboxed' // `sandbox: false` — the page runs same-origin-capable, can open popups
	| 'iframe-interactive' // `interact: true` — the frame catches clicks on the passive overlay
	| 'remote-image' // an image unit with an http(s) / protocol-relative src
	| 'remote-background' // a monitor wallpaper (`background.src`) that is a remote URL
	| 'service-check' // a configured HTTP endpoint contacted automatically by Service Health
	| 'ping' // a host contacted for as long as the widget shows
	| 'song-lookup' // tells a lyrics service which songs are played
	| 'open-app' // a button or launcher item that starts an app or opens a file
	| 'button-macro' // a button carrying service calls (domain.service list)
	| 'shell-command'
	| 'parameter-controls'
	| 'css'; // unit / def css or token values with CSS threats (cssThreats.ts)

export type TreeThreat = {
	kind: TreeThreatKind;
	/** The unit (or def) id the threat lives on. */
	id: string;
	/** A human-readable, already-truncated description for a confirm() dialog. */
	detail: string;
	/** Exact executable/config source for change-sensitive consent; never shown as dialog prose. */
	content?: string;
};

/** What `scanTreeThreats` accepts: a bare layout node, a library def, or a whole monitor layout. */
export type ScannableTree = LayoutNode | WidgetDef | MonitorLayout;

/** True for a URL that leaves the app (any non-local scheme, or scheme-relative `//` / `\\host`) —
 * a wallpapers/ filename, relative path, data:, blob:, asset: or app-host URL is not. See
 * `isRemoteTarget` (cssThreats.ts) for the exact rules. */
export function isRemoteUrl(v: unknown): v is string {
	return typeof v === 'string' && isRemoteTarget(v);
}

/** First ~80 chars, whitespace-collapsed, for a readable dialog line. */
function snippet(s: string): string {
	const one = s.replace(/\s+/g, ' ').trim();
	return one.length > 80 ? `${one.slice(0, 77)}…` : one;
}

/** Hosts a tree pings: by its Ping widgets, or by naming a `net.ping.<host>` sensor anywhere (a reading, a
 * formula, a parameter). The default host tells its owner nothing about who made the tree. */
function pingedHosts(input: ScannableTree): Set<string> {
	const hosts = new Set<string>();
	JSON.stringify(input, function (key, value) {
		if (key === 'host' && typeof value === 'string' && value.trim()) hosts.add(value.trim());
		if (typeof value === 'string')
			for (const [, host] of value.matchAll(/net\.ping\.([\w.:-]+?)(?:\.(?:ms|up)\b|$)/g))
				hosts.add(host);
		return value;
	});
	hosts.delete('1.1.1.1');
	return hosts;
}

function isDef(x: ScannableTree): x is WidgetDef {
	return 'child' in x && 'size' in x && !('unit' in x) && !('kind' in x);
}

function isMonitor(x: ScannableTree): x is MonitorLayout {
	return 'root' in x && 'floating' in x;
}

/**
 * Walk a tree / def / monitor layout and report every capability-bearing unit. Group units are
 * descended into (their inline child tree ships with the def). A def's own `css` is scanned too.
 * De-duplicated by (kind, id, detail). Never throws on a malformed node — it is simply skipped.
 */
export function scanTreeThreats(input: ScannableTree): TreeThreat[] {
	const seen = new Set<string>();
	const out: TreeThreat[] = [];
	const add = (kind: TreeThreatKind, id: string, detail: string, content?: string): void => {
		const key = `${kind}:${id}:${detail}:${content ?? ''}`;
		if (seen.has(key)) return;
		seen.add(key);
		out.push({ kind, id, detail, ...(content === undefined ? {} : { content }) });
	};
	const addCss = (id: string, threats: CssThreat[]): void => {
		for (const t of threats) add('css', id, `${t.kind}: ${t.detail}`);
	};
	const scanStyle = (id: string, css: string | undefined, tokens: unknown): void => {
		addCss(id, scanCssThreats(css));
		if (tokens && typeof tokens === 'object') {
			for (const v of Object.values(tokens as Record<string, unknown>)) {
				if (typeof v === 'string') addCss(id, scanCssThreats(v));
			}
		}
	};
	const scanUnit = (unit: WidgetInstance | Group): void => {
		scanStyle(unit.id, unit.css, unit.tokens);
		if (isGroup(unit)) {
			// Instance param overrides are written into the def's tree at render time (params.ts), so a
			// string value can become an image src / iframe url / service endpoint the tree itself
			// never showed — flag the ones that point outside the app.
			if (unit.params && typeof unit.params === 'object') {
				for (const [key, v] of Object.entries(unit.params)) {
					if (isRemoteUrl(v)) add('parameter-controls', unit.id, snippet(`${key}: ${v}`));
					else scanValue(v);
				}
			}
			if (unit.child) walk(unit.child);
			return;
		}
		const cfg = (unit.config ?? {}) as Record<string, unknown>;
		if (unit.type === 'aiusage') {
			for (const provider of usageProviders(cfg.providers)) {
				if (provider.command) add('shell-command', unit.id, snippet(provider.command));
			}
		} else if (unit.type === 'command') {
			add(
				'shell-command',
				unit.id,
				typeof cfg.command === 'string' ? cfg.command : '(not configured)'
			);
		} else if (unit.type === 'customhtml') {
			const source = ['html', 'css', 'javascript', 'sensorIds'].map((key) =>
				typeof cfg[key] === 'string' ? cfg[key] : ''
			);
			add(
				'custom-html',
				unit.id,
				'isolated inline HTML/JavaScript with selected sensor access',
				JSON.stringify([...source, cfg.interact === true])
			);
		} else if (unit.type === 'iframe') {
			add('iframe', unit.id, snippet(typeof cfg.url === 'string' ? cfg.url : '(no url)'));
			if (cfg.sandbox === false) add('iframe-unsandboxed', unit.id, 'sandbox: false');
			if (cfg.interact === true) add('iframe-interactive', unit.id, 'interact: true');
		} else if (unit.type === 'image') {
			if (isRemoteUrl(cfg.src)) add('remote-image', unit.id, snippet(cfg.src));
		} else if (unit.type === 'servicehealth') {
			if (isRemoteUrl(cfg.url)) add('service-check', unit.id, snippet(cfg.url));
		} else if (unit.type === 'lyrics') {
			if (cfg.online) add('song-lookup', unit.id, 'lrclib.net');
		} else if (unit.type === 'launcher') {
			for (const item of launcherItems(cfg.items))
				if (item.target.trim() && !isWebPage(item.target))
					add('open-app', unit.id, snippet(`${itemName(item)}: ${item.target}`));
		} else if (unit.type === 'button') {
			const macro = normalizeMacro(cfg.actions);
			for (const action of macro.filter(opensApp))
				add('open-app', unit.id, snippet(openedBy(action)));
			if (macro.length) {
				add(
					'button-macro',
					unit.id,
					snippet(macro.map((a) => `${a.domain}.${a.service}`).join(', '))
				);
			}
		}
	};
	/** A parameter can hold a whole widget, or a list with some in it. */
	const scanValue = (value: unknown): void => {
		if (!value || typeof value !== 'object') return;
		const { kind, unit, type } = value as Record<string, unknown>;
		if (kind || unit) walk(value as LayoutNode);
		else if (typeof type === 'string') scanUnit({ id: 'parameter', ...value } as WidgetInstance);
		else Object.values(value).forEach(scanValue);
	};
	const walk = (node: LayoutNode): void => {
		if (!node || typeof node !== 'object') return;
		if (isContainer(node)) {
			if (Array.isArray(node.children)) node.children.forEach(walk);
			return;
		}
		if (isLeaf(node) && node.unit && typeof node.unit === 'object') scanUnit(node.unit);
	};

	for (const host of pingedHosts(input)) add('ping', 'ping', snippet(host));
	if (isMonitor(input)) {
		if (isRemoteUrl(input.background?.src)) {
			add('remote-background', 'background', snippet(input.background.src));
		}
		walk(input.root);
		input.floating.forEach(walk);
	} else if (isDef(input)) {
		for (const param of input.params ?? []) {
			const targets = param.targets ?? [param.target ?? `unit.config.${param.key}`];
			const capable = targets.some((target) => {
				const parts = target.split('.');
				return (
					parts.some((part) => ['css', 'tokens', 'actions'].includes(part)) ||
					/^\d+$/.test(parts.at(-1)!) || // a whole child
					[
						'unit',
						'child',
						'children',
						'config',
						'type',
						'sandbox',
						'url',
						'src',
						'host',
						'command',
						'providers',
						'actions',
						'items',
						'online',
						'target',
						'entity',
						'sources',
						'volumeTarget',
						'volumeDevice'
					].includes(parts.at(-1)!)
				);
			});
			if (capable) add('parameter-controls', input.id, JSON.stringify(param));
		}
		addCss(input.id, scanCssThreats(input.css));
		walk(input.child);
	} else {
		walk(input);
	}
	return out;
}

/** Scan several defs (a sack's library) in one go. */
export function scanDefsThreats(defs: readonly WidgetDef[]): TreeThreat[] {
	return defs.flatMap(scanTreeThreats);
}

/**
 * A one-paragraph summary for a confirm() prompt, or '' when there is nothing to warn about. Counts
 * per kind, worded for a non-expert (what the content DOES, not the field name).
 */
export function treeThreatSummary(threats: readonly TreeThreat[]): string {
	if (!threats.length) return '';
	const n = (kind: TreeThreatKind) => threats.filter((t) => t.kind === kind).length;
	const plural = (count: number, one: string, many: string) =>
		`${count} ${count === 1 ? one : many}`;
	const bits: string[] = [];
	const customHtml = n('custom-html');
	if (customHtml)
		bits.push(
			plural(
				customHtml,
				'custom HTML widget that runs isolated code',
				'custom HTML widgets that run isolated code'
			)
		);
	const iframes = n('iframe');
	if (iframes) {
		const extras: string[] = [];
		if (n('iframe-unsandboxed')) extras.push('unsandboxed');
		if (n('iframe-interactive')) extras.push('click-catching');
		bits.push(
			plural(iframes, 'embedded web page', 'embedded web pages') +
				(extras.length ? ` (${extras.join(', ')})` : '')
		);
	}
	const remote = n('remote-image') + n('remote-background');
	if (remote) bits.push(plural(remote, 'remote image', 'remote images') + ' (could phone home)');
	const checks = n('service-check');
	if (checks)
		bits.push(
			plural(
				checks,
				'service endpoint check that sends HTTP requests',
				'service endpoint checks that send HTTP requests'
			)
		);
	const pings = n('ping');
	if (pings) bits.push(plural(pings, 'address it keeps pinging', 'addresses it keeps pinging'));
	const macros = n('button-macro');
	if (macros)
		bits.push(plural(macros, 'button that runs service calls', 'buttons that run service calls'));
	const songs = n('song-lookup');
	if (songs)
		bits.push(
			plural(
				songs,
				'widget that sends the names of the songs you play to a lyrics service',
				'widgets that send the names of the songs you play to a lyrics service'
			)
		);
	const apps = n('open-app');
	if (apps)
		bits.push(plural(apps, 'button that opens an app or file', 'buttons that open apps or files'));
	const commands = n('shell-command');
	if (commands)
		bits.push(
			plural(commands, 'widget that runs shell commands', 'widgets that run shell commands')
		);
	const parameters = n('parameter-controls');
	if (parameters)
		bits.push(
			plural(
				parameters,
				'parameter that can change widget types, network addresses, commands, or styles',
				'parameters that can change widget types, network addresses, commands, or styles'
			)
		);
	const css = n('css');
	if (css)
		bits.push(
			plural(css, 'CSS rule that reaches outside the app', 'CSS rules that reach outside the app')
		);
	return bits.join(', ');
}

/**
 * Force the iframe sandbox ON for every iframe unit in a tree / def / monitor layout — a stranger's
 * layout never gets to decide it runs unsandboxed. Returns a NEW value (the input is never mutated)
 * plus how many units were changed (0 = nothing to do; the input is returned as-is in that case).
 */
export function sanitizeImportedTree<T extends ScannableTree>(
	input: T
): { value: T; changed: number } {
	let changed = 0;
	const fixUnit = (unit: WidgetInstance | Group): WidgetInstance | Group => {
		if (isGroup(unit)) {
			if (!unit.child) return unit;
			const child = fixNode(unit.child);
			return child === unit.child ? unit : { ...unit, child };
		}
		// Anything but a literal `true` (false, 0, "false", null) reads as "off" downstream (`!!sandbox`);
		// an ABSENT key falls back to the meter's own `sandbox = true` default, so it needs no change.
		const sandbox = unit.config?.sandbox;
		if (unit.type === 'iframe' && sandbox !== undefined && sandbox !== true) {
			changed++;
			return { ...unit, config: { ...unit.config, sandbox: true } };
		}
		return unit;
	};
	const fixNode = (node: LayoutNode): LayoutNode => {
		if (!node || typeof node !== 'object') return node;
		if (isContainer(node)) {
			if (!Array.isArray(node.children)) return node;
			let touched = false;
			const children = node.children.map((c) => {
				const next = fixNode(c);
				if (next !== c) touched = true;
				return next;
			});
			return touched ? { ...node, children } : node;
		}
		if (isLeaf(node) && node.unit && typeof node.unit === 'object') {
			const unit = fixUnit(node.unit);
			return unit === node.unit ? node : { ...node, unit };
		}
		return node;
	};

	if (isMonitor(input)) {
		const root = fixNode(input.root) as Container;
		let touched = root !== input.root;
		const floating = input.floating.map((lf) => {
			const next = fixNode(lf) as Leaf;
			if (next !== lf) touched = true;
			return next;
		});
		return { value: touched ? { ...input, root, floating } : input, changed };
	}
	if (isDef(input)) {
		const child = fixNode(input.child);
		return { value: child === input.child ? input : { ...input, child }, changed };
	}
	const node = fixNode(input);
	return { value: node as T, changed };
}
