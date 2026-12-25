// The MCP tools Studio answers, on top of a few editor actions Studio supplies (studio/useAgentStudio.ts). Their names and
// inputs are listed for agents in widgetsack/src/mcp/tools.json.
import { isBuiltinLayout } from '../core/builtinLayouts';
import { builtinCss } from '../core/builtinThemes';
import { spanOf, type Cells } from '../core/cells';
import { didYouMean } from '../core/closest';
import { filterLogs, formatLogLine } from '../core/diagnosticsReport';
import { inboxText, needsApproval, type Approval, type InboxItem } from '../core/inbox';
import { cellsFor, floatingBox, modeOf } from '../core/layoutMode';
import type { Rect } from '../core/layout';
import type { MonitorLayout, WidgetDef } from '../core/layoutTree';
import { readEffect, type Effect, type EffectTrial } from '../core/effect';
import { studioCatalog, type CatalogContext, type CatalogRequest } from '../core/studioCatalog';
import {
	applyStudioOps,
	decodeStudioOps,
	sensorsIn,
	type StudioOp,
	type StudioOpsResult
} from '../core/studioOps';
import { LOG_LEVELS, type LogLevel, type LogRecord } from '../core/logs';
import type { MenuBarConfig } from '../core/menuBar';
import { editMenuBar, IMAGE_SET } from '../core/studioMenuBar';
import { outlineNode, readNode } from '../core/studioOutline';
import {
	describeTheme,
	effectReport,
	themeNamed,
	themeToSave,
	themeTokenEdits,
	type ThemeRequest,
	type ThemeState
} from '../core/studioTheme';
import type { StudioVerification } from '../core/studioVerification';
import type { Tokens } from '../core/tokens';
import { studioIntegrationTool } from './studioIntegrationTools';
import type { StudioSnapshot } from './verifyStudioSnapshot';

export type StudioActions = {
	read(): StudioSnapshot;
	/** Ids of what the user has selected. */
	selected(): string[];
	/** Put an edited layout in the editor as one undo step. False when the editor has moved on. */
	commit(next: StudioOpsResult, expected: StudioSnapshot): boolean;
	/** Wait until the last change is on screen, then measure it. */
	verify(expected: StudioSnapshot, signal?: AbortSignal): Promise<StudioVerification>;
	ready(signal?: AbortSignal): Promise<void>;
	catalog(): CatalogContext;
	theme(): ThemeState;
	setTheme(name: string): Promise<void>;
	setTokens(tokens: Tokens): void;
	saveTheme(name: string, css: string): Promise<void>;
	/** The stylesheet of one of the user's themes. */
	readTheme(name: string): Promise<string>;
	/** Compile an effect and measure it, without showing it. */
	tryEffect(effect: Effect): Promise<EffectTrial>;
	/** The overlay leaves effects out, because the widgets are above other windows. */
	effectHiddenByLayer(): boolean;
	/** Why an effect is off, if it is. */
	effectProblem(hash: string): string | undefined;
	openMonitor(key: string): Promise<void>;
	openWidget(id: string): void;
	newWidget(name: string, size?: { w: number; h: number }): Promise<void>;
	closeWidget(): void;
	undo(): boolean;
	redo(): boolean;
	save(): Promise<boolean>;
	/** Where a node, or the canvas, is in the Studio window, in CSS pixels. */
	region(id?: string): { x: number; y: number; w: number; h: number } | null;
	makeId(type: string): string;
	/** File names in the user's wallpapers folder. */
	wallpapers(): Promise<string[]>;
	/** Layouts kept under a name; the built-in ones can only be loaded. */
	layouts: {
		list(): Promise<string[]>;
		load(name: string): Promise<MonitorLayout>;
		save(name: string, monitor: MonitorLayout, replace: boolean): Promise<void>;
	};
	inbox(signal?: AbortSignal): Promise<InboxItem[]>;
	/** What allowing an item is doing, or how it failed. */
	inboxRun(id: string): { busy: boolean; error: string } | undefined;
	/** Allow it for the user. Rejects unless they turned on yolo mode. */
	allow(
		item: Exclude<Approval, { kind: 'package' }>,
		signal: AbortSignal
	): Promise<'allowed' | 'running'>;
	logs(): Promise<LogRecord[]>;
	/** Null where there is no menu bar to edit. */
	menuBar: {
		read(): Promise<MenuBarConfig>;
		save(config: MenuBarConfig): Promise<MenuBarConfig>;
		/** An icon from SVG code or an image data URL. */
		image(source: string): Promise<{ image: string; tint: boolean }>;
	} | null;
};

export type McpStudioTools = {
	call(name: string, args: unknown, signal: AbortSignal, requestId: string): Promise<unknown>;
	forget(revision: string): void;
};

const REVISIONS = 16;
const text = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** Counted from 1, as people do. */
const cellAt = (rect: Rect, cells: Cells) => {
	const { col, row, w, h } = spanOf(rect, cells);
	return { col: col + 1, row: row + 1, w, h };
};

/** How often to look for a new theme before giving up: a few seconds. */
const MAX_THEME_WAITS = 100;

export function createStudioTools(
	studio: StudioActions,
	integrations: typeof studioIntegrationTool = studioIntegrationTool
): McpStudioTools {
	const revisions = new Map<string, StudioSnapshot>();
	const remember = (revision: string, snapshot: StudioSnapshot) => {
		if (revisions.size >= REVISIONS) revisions.delete(revisions.keys().next().value!);
		revisions.set(revision, snapshot);
		return revision;
	};

	const describe = (snapshot: StudioSnapshot, revision: string) => {
		const { monitor, library, boxes: _boxes, ...rest } = snapshot;
		const layout = outlineNode(monitor.root, library);
		const cells = snapshot.docksOnly ? null : cellsFor(monitor, snapshot.area);
		return {
			...rest,
			myWidgets: library?.defs.map((d: WidgetDef) => ({ id: d.id, name: d.name })) ?? [],
			theme: describeTheme(studio.theme()).theme,
			layout,
			floating: monitor.floating.map((node) => ({
				...outlineNode(node, library),
				...(cells && { cells: cellAt(floatingBox(node, library), cells) })
			})),
			...(!snapshot.docksOnly && { mode: modeOf(monitor) }),
			...(cells && { grid: { cols: cells.cols, rows: cells.rows, gap: cells.gap } }),
			...(monitor.background && { background: monitor.background }),
			revision
		};
	};

	const read = (args: { id?: unknown }, revision: string) => {
		const snapshot = studio.read();
		if (args.id === undefined) {
			const selected = studio.selected();
			return {
				...describe(snapshot, remember(revision, snapshot)),
				...(selected.length ? { selected } : {})
			};
		}
		const { monitor, library } = snapshot;
		const id = String(args.id);
		for (const top of [monitor.root, ...monitor.floating]) {
			const node = readNode(top, id, library);
			if (node) return { id, node, revision: remember(revision, snapshot) };
		}
		throw new Error(`There is no node "${id}". studio_read without an id lists them.`);
	};

	const apply = async (
		args: { revision?: string; ops?: unknown },
		signal: AbortSignal,
		revision: string
	) => {
		const ops: StudioOp[] = decodeStudioOps(args.ops);
		const expected = args.revision ? revisions.get(args.revision) : undefined;
		if (!expected)
			throw new Error('That revision is missing or expired. Call studio_read for a new one.');
		if (!expected.editable)
			throw new Error(
				'A template preview cannot be edited. Use studio_open to open something else.'
			);
		await knownFiles(ops);
		const result = applyStudioOps(
			expected.monitor,
			ops,
			studio.makeId,
			expected.library,
			studio.catalog().readSensor,
			expected.editing,
			expected.docksOnly,
			{ area: expected.area, boxes: expected.boxes }
		);
		if (result.errors.length)
			throw new Error(
				`Nothing was changed; fix these and send the batch again with the same revision:\n${result.errors.join('\n')}`
			);
		if (!studio.commit(result, expected))
			throw new Error('The layout changed since that revision. Call studio_read again.');
		revisions.delete(args.revision!);
		const known = studio.catalog().sensorIds;
		const warnings = sensorsIn(ops)
			.filter((id) => !known.includes(id))
			.map((id) => `No sensor "${id}" has been seen.${didYouMean(id, known)}`);
		const base = { applied: result.applied, addedIds: result.addedIds, refs: result.refs };
		// The edit is in: a failed measurement must not read as a failed edit.
		try {
			await studio.ready(signal);
			const snapshot = studio.read();
			const { issues, measured } = await studio.verify(snapshot, signal);
			const touched = [
				...result.addedIds,
				...ops.flatMap((op) =>
					'id' in op ? [op.id.replace(/^\$(.*)/, (_, r) => result.refs[r])] : []
				)
			];
			const near = (id: string) => touched.some((t) => id === t || id.startsWith(`${t}/`));
			return {
				...base,
				warnings,
				measured,
				issues: issues.filter((issue) => near(issue.id) || near(issue.other ?? '')),
				revision: remember(revision, snapshot)
			};
		} catch (error) {
			return { ...base, warnings: [...warnings, `Not measured: ${String(error)}`] };
		}
	};

	/** Pictures and videos an agent names must be the user's own. */
	const knownFiles = async (ops: StudioOp[]) => {
		for (const op of ops) {
			if (op.op !== 'setBackground' || !op.background || op.background.kind === 'color') continue;
			const files = await studio.wallpapers();
			const src = String(op.background.src);
			if (!files.includes(src))
				throw new Error(
					`Nothing was changed: the wallpapers folder has no "${src}".${didYouMean(src, files)} Files: ${files.join(', ') || 'none'}`
				);
		}
	};

	const layouts = async (args: Record<string, unknown>, signal: AbortSignal, revision: string) => {
		const { action = 'list', name } = args;
		const saved = await studio.layouts.list();
		if (action === 'list') return { layouts: saved };
		if (action !== 'load' && action !== 'save')
			throw new Error('"action" must be list, load or save.');
		if (!text(name) || !name.trim()) throw new Error('"name" is missing.');
		const { editable, docksOnly, monitor } = studio.read();
		if (!editable || docksOnly)
			throw new Error('Go back to the layout first, with studio_open {}.');
		if (action === 'save') {
			if (isBuiltinLayout(name.trim()))
				throw new Error(`"${name}" comes with the app and stays as it is. Choose another name.`);
			const exists = saved.some((known) => known.toLowerCase() === name.trim().toLowerCase());
			if (exists && args.replace !== true)
				throw new Error(
					`There is a saved layout "${name}". Ask the user, then pass "replace": true.`
				);
			await studio.layouts.save(name.trim(), monitor, exists);
			return { saved: name.trim() };
		}
		if (!saved.includes(name))
			throw new Error(
				`There is no saved layout "${name}".${didYouMean(name, saved) || ` Layouts: ${saved.join(', ')}.`}`
			);
		const next = await studio.layouts.load(name);
		const now = studio.read();
		if (!studio.commit({ monitor: next, applied: 1, addedIds: [], refs: {}, errors: [] }, now))
			throw new Error('The layout changed meanwhile. Try again.');
		await studio.ready(signal);
		return { loaded: name, ...read({}, revision) };
	};

	const theme = async (request: ThemeRequest, signal: AbortSignal) => {
		const state = studio.theme();
		const { userThemes } = state;
		const saving = await themeToSave(request, userThemes, studio.readTheme);
		const wanted = request.theme === undefined ? undefined : themeNamed(request.theme, userThemes);
		const target = saving?.name ?? wanted;
		// Everything is checked against the theme it will apply to before anything changes.
		themeTokenEdits(
			request,
			target === undefined
				? state
				: {
						...state,
						theme: target,
						css: saving?.css ?? builtinCss(target) ?? (target && (await studio.readTheme(target)))
					}
		);
		const tried =
			saving?.effect &&
			effectReport(
				saving.effect,
				await studio.tryEffect(saving.effect),
				studio.catalog().sensorIds
			);
		if (saving) await studio.saveTheme(saving.name, saving.css);
		else if (wanted !== undefined) await studio.setTheme(wanted);
		await studio.ready(signal);
		// A busy graphics card can delay the render that brings the new theme in.
		const shown = () => {
			const { theme, css } = studio.theme();
			return target === undefined || (theme === target && (!saving || css === saving.css));
		};
		for (let tries = 0; !shown(); tries++) {
			if (tries === MAX_THEME_WAITS) throw new Error(`Studio did not show "${target}" in time.`);
			// A real pause: a hidden Studio is always "ready", and would never get to render.
			await new Promise((resolve) => setTimeout(resolve, 30));
			await studio.ready(signal);
		}
		const edits = themeTokenEdits(request, studio.theme());
		if (Object.keys(edits).length) {
			studio.setTokens(edits);
			await studio.ready(signal);
		}
		const now = studio.theme();
		const effect = readEffect(now.css);
		const off = effect && studio.effectProblem(effect.hash);
		return {
			...describeTheme(now),
			...(off && { effectIsOff: off }),
			...(effect &&
				studio.effectHiddenByLayer() && {
					notOnDesktop:
						'The effect shows in Studio only. The user keeps widgets above other windows, where it would cover them. They can change Widget layer in Settings.'
				}),
			// The agent has just sent the source.
			...(tried && { effect: undefined, effectResult: tried })
		};
	};

	const open = async (
		args: { monitor?: unknown; widget?: unknown; create?: unknown; size?: unknown },
		signal: AbortSignal,
		revision: string
	) => {
		const { monitors, library } = studio.read();
		if (text(args.create)) {
			const size = args.size as { w: number; h: number } | undefined;
			if (size && !(size.w >= 1 && size.h >= 1 && size.w <= 10_000 && size.h <= 10_000))
				throw new Error('"size" must be {w,h} from 1 to 10000.');
			await studio.newWidget(args.create, size);
		} else if (text(args.widget)) {
			const defs = library?.defs ?? [];
			const def = defs.find((d) => d.id === args.widget || d.name === args.widget);
			if (!def) {
				const names = defs.map((d) => d.name);
				throw new Error(`My widgets has no "${args.widget}".${didYouMean(args.widget, names)}`);
			}
			studio.openWidget(def.id);
		} else {
			// Back to the layout, where a monitor can be chosen.
			studio.closeWidget();
			await studio.ready(signal);
			const current = monitors.find((m) => m.current)?.key;
			if (text(args.monitor) && args.monitor !== current) {
				if (!monitors.some((m) => m.key === args.monitor))
					throw new Error(
						`There is no monitor "${args.monitor}". Monitors: ${monitors.map((m) => m.key).join(', ')}`
					);
				await studio.openMonitor(args.monitor);
			}
		}
		await studio.ready(signal);
		return read({}, revision);
	};

	const history = async (action: unknown, signal: AbortSignal, revision: string) => {
		if (action === 'save') {
			if (!(await studio.save())) throw new Error('Studio could not save the layout.');
			await studio.ready(signal);
			const saved = studio.read();
			return { done: action, unsaved: saved.unsaved, revision: remember(revision, saved) };
		} else if (action === 'undo' || action === 'redo') {
			if (!studio[action]()) throw new Error(`There is nothing to ${action}.`);
		} else throw new Error('"action" must be undo, redo or save.');
		await studio.ready(signal);
		return { done: action, ...read({}, revision) };
	};

	const inbox = async (args: Record<string, unknown>, signal: AbortSignal) => {
		const items = await studio.inbox(signal);
		const told = (some: InboxItem[]) =>
			some.map((item) => {
				const run = studio.inboxRun(item.id);
				return {
					id: item.id,
					...inboxText(item),
					...(run?.busy && { running: true }),
					...(run?.error && { failed: run.error })
				};
			});
		const waiting = {
			needsApproval: told(items.filter(needsApproval)),
			messages: told(items.filter((item) => !needsApproval(item)))
		};
		if (args.log === undefined) return waiting;
		if (!args.log || typeof args.log !== 'object') throw new Error('"log" must be an object.');
		const { level = 'warn', source = '', limit = 50 } = args.log as Record<string, unknown>;
		if (!LOG_LEVELS.includes(level as LogLevel))
			throw new Error(`"level" must be one of ${LOG_LEVELS.join(', ')}.`);
		if (typeof source !== 'string') throw new Error('"source" must be text.');
		if (!Number.isInteger(limit) || (limit as number) < 1 || (limit as number) > 200)
			throw new Error('"limit" must be a whole number from 1 to 200.');
		const lines = filterLogs(await studio.logs(), { minLevel: level as LogLevel, target: source });
		return { ...waiting, log: lines.slice(-(limit as number)).map(formatLogLine) };
	};

	const allow = async (args: Record<string, unknown>, signal: AbortSignal) => {
		const item = (await studio.inbox(signal)).find(({ id }) => id === args.id);
		if (!item || !needsApproval(item))
			throw new Error('Nothing with that id waits for approval. Read studio_inbox again.');
		if (item.kind === 'package')
			throw new Error('Only the user can review what a package may do, in the Inbox.');
		return { id: item.id, state: await studio.allow(item, signal) };
	};

	const menuBar = async (args: Record<string, unknown>) => {
		if (!studio.menuBar) throw new Error('The menu bar can be set up on macOS only.');
		const now = await studio.menuBar.read();
		// The icon's pixels mean nothing to an agent: only that there are some.
		const told = ({ look, ...rest }: MenuBarConfig) => ({
			...rest,
			look: { ...look, image: look.image && IMAGE_SET }
		});
		if (!Object.keys(args).length) return told(now);
		const { sensorIds, readSensor } = studio.catalog();
		const edited = editMenuBar(now, args, readSensor, studio.theme().userThemes);
		const asked = (args.look ?? {}) as Partial<MenuBarConfig['look']>;
		if (asked.image && asked.image !== IMAGE_SET)
			edited.look = {
				...edited.look,
				...(await studio.menuBar.image(asked.image)),
				...(asked.tint === undefined ? {} : { tint: asked.tint })
			};
		// So are the icons of the panel's widgets, which the backend draws while the panel is closed.
		for (const widget of edited.widgets)
			for (const key of ['iconOn', 'iconOff']) {
				const icon = widget.config[key];
				if (typeof icon === 'string' && icon && !icon.startsWith('data:image/png'))
					widget.config = { ...widget.config, [key]: (await studio.menuBar.image(icon)).image };
			}
		const next = await studio.menuBar.save(edited);
		const warnings = [...next.items, ...next.widgets]
			.flatMap(({ sensor }) => (sensor && !sensorIds.includes(sensor) ? [sensor] : []))
			.map((id) => `No sensor "${id}" has been seen.${didYouMean(id, sensorIds)}`);
		return { ...told(next), warnings };
	};

	return {
		forget: (revision) => void revisions.delete(revision),
		async call(name, raw, signal, requestId) {
			const args = (raw ?? {}) as Record<string, unknown>;
			switch (name) {
				case 'studio_read':
					return read(args, requestId);
				case 'studio_catalog':
					return studioCatalog(args as CatalogRequest, studio.catalog());
				case 'studio_apply':
					return apply(args, signal, requestId);
				case 'studio_verify':
					return studio.verify(studio.read(), signal);
				case 'studio_theme':
					return theme(args as ThemeRequest, signal);
				case 'studio_open':
					return open(args, signal, requestId);
				case 'studio_history':
					return history(args.action, signal, requestId);
				case 'studio_layouts':
					return layouts(args, signal, requestId);
				case 'studio_inbox':
					return inbox(args, signal);
				case 'studio_allow':
					return allow(args, signal);
				case 'studio_menu_bar':
					return menuBar(args);
				case 'studio_region': {
					await studio.ready(signal);
					const region = studio.region(text(args.id) ? args.id : undefined);
					if (!region) throw new Error(`"${String(args.id ?? 'The canvas')}" is not on screen.`);
					return region;
				}
				case 'studio_integrations':
				case 'studio_configure_integration':
				case 'studio_test_integration':
					return integrations(name, raw, signal);
				default:
					throw new Error('Unknown studio tool.');
			}
		}
	};
}
