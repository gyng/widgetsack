// Studio as an outside agent sees it over MCP: what is open, and the actions it can take. Every call reads
// the editor as it is then, so a request that takes several renders never works on an old one.
import { useEffect, useRef, type RefObject } from 'react';
import { listenMcpStudio, mcpStudioPorts } from '../bridge/mcp';
import { loadMenuBarConfig, saveMenuBarConfig } from '../bridge/menubar';
import { loadThemeCss } from '../bridge/themes';
import { listWallpapers } from '../bridge/wallpapers';
import { packLayout, unpackLayout } from '../core/savedLayout';
import { listLayouts, readLayout, saveLayoutAs } from '../overlay';
import type { Effect } from '../core/effect';
import type { InboxItem } from '../core/inbox';
import type { Rect } from '../core/layout';
import { fitted } from '../core/layoutMode';
import type { Library, MonitorLayout } from '../core/layoutTree';
import { screenRectToLayout } from '../core/measureMath';
import { menuBarImageFrom } from '../widgets/menuBarImage';
import { isMacWebview } from '../core/platform';
import { sourceCatalogIds } from '../core/plugin';
import { verifyStudioLayout, type StudioMeasurement } from '../core/studioVerification';
import type { TelemetryHub } from '../core/telemetry';
import { listMetas } from '../core/widget';
import { getLogs } from '../logs';
import { createMcpStudioController } from '../llm/mcpStudioController';
import { createStudioTools, type StudioActions } from '../llm/studioTools';
import { verifyStudioSnapshot, type StudioSnapshot } from '../llm/verifyStudioSnapshot';
import { contentOverflows } from '../widgets/canvas/contentOverflow';
import { rand } from '../widgets/canvas/editorOps';
import type { EditorState, MonitorOption } from '../widgets/canvas/types';
import type { DefEditor } from '../widgets/canvas/useDefEditor';
import type { EditorOps } from '../widgets/canvas/useEditorModel';
import type { Themes } from '../widgets/canvas/useThemes';
import { packagesSettled } from '../widgets/plugins/packages';
import { allowForAgent } from './inboxActions';
import { inboxRead, runsStore } from './inboxState';
import { waitForStudioRender } from '../widgets/canvas/waitForStudioRender';
import type { LayoutOp } from '../widgets/ops';
import { effectProblem } from '../widgets/shader/effectState';
import { holdStills } from '../widgets/shader/stills';

type Options = {
	/** What is on the stage, as in `monitor:default` or `widget:Clock`. */
	target: string;
	/** The custom widget open for editing. */
	editing: string | undefined;
	/** That, or a group: nothing in it floats. */
	docksOnly: boolean;
	previewing: boolean;
	dirty: boolean;
	hub: TelemetryHub;
	stateRef: RefObject<EditorState>;
	monitorRef: RefObject<MonitorLayout>;
	myMonitorRef: RefObject<string>;
	library: Library | undefined;
	monitors: MonitorOption[];
	worldRef: RefObject<HTMLElement | null>;
	workArea: Rect;
	solved: ReadonlyMap<string, Rect>;
	zoom: number;
	widgetTypes: string[];
	ops: EditorOps;
	handleOp: (op: LayoutOp) => void;
	undo: () => void;
	redo: () => void;
	defs: DefEditor;
	themes: Themes;
	/** An effect is left out on the desktop: the widgets are above other windows. */
	effectHidden: boolean;
	tryEffect: (effect: Effect) => ReturnType<StudioActions['tryEffect']>;
	openMonitor: (key: string) => boolean;
	save: () => Promise<boolean>;
	inbox: InboxItem[];
};

const guides: Record<string, () => Promise<string>> = {
	effects: async () => (await import('../core/effectDocs')).effectGuideMarkdown(),
	theming: async () => (await import('../core/themingDocs')).themingReferenceMarkdown()
};
const templating = async () =>
	(await import('../core/templatingDocs')).templatingReferenceMarkdown(listMetas());

/** Everything on the stage: where it is, and what is wrong with it. */
function measure(world: HTMLElement | null, zoom: number): Record<string, StudioMeasurement> {
	const found: Record<string, StudioMeasurement> = {};
	if (!world) return found;
	const origin = world.getBoundingClientRect();
	for (const element of world.querySelectorAll<HTMLElement>('[data-id], [data-w]')) {
		const { display, visibility } = getComputedStyle(element);
		const error = element.querySelector<HTMLElement>('.widget-error');
		found[(element.dataset.id ?? element.dataset.w)!] = {
			rect: screenRectToLayout(element.getBoundingClientRect(), origin, zoom),
			hidden: display === 'none' || visibility === 'hidden',
			overflow: contentOverflows(element),
			...(error ? { error: error.title || 'Widget failed to render' } : {})
		};
	}
	return found;
}

function actions(live: RefObject<Options>): StudioActions {
	const read = (): StudioSnapshot => {
		const now = live.current;
		return {
			target: now.target,
			editing: now.editing,
			docksOnly: now.docksOnly,
			editable: !now.previewing,
			unsaved: now.dirty,
			area: now.workArea,
			boxes: now.solved,
			monitors: now.monitors.map(({ key, label }) => ({
				key,
				label,
				current: key === now.myMonitorRef.current
			})),
			monitor: now.monitorRef.current,
			library: now.library
		};
	};
	const verify = (current: StudioSnapshot) => {
		const { worldRef, workArea, zoom, library, widgetTypes } = live.current;
		// A hidden window lays nothing out, so there is nothing to measure.
		const hidden = document.visibilityState === 'hidden';
		return verifyStudioLayout(
			current.monitor,
			library,
			hidden ? { ...workArea, w: 0 } : workArea,
			hidden ? {} : measure(worldRef.current, zoom),
			widgetTypes
		);
	};
	return {
		read,
		commit(next, expected) {
			const now = read();
			if (
				expected.target !== now.target ||
				expected.monitor !== now.monitor ||
				expected.library !== now.library
			)
				return false;
			const { monitorRef, ops } = live.current;
			monitorRef.current = next.monitor;
			// Each edit was settled to the mode as it was made; what is on screen is from before them.
			ops.commitOp(
				(s) => ({
					monitor: next.monitor,
					...(next.library && { library: next.library }),
					selectedId: next.addedIds[0] ?? s.selectedId
				}),
				undefined,
				null
			);
			return true;
		},
		verify: (expected, signal) =>
			verifyStudioSnapshot(expected, { ready: waitForStudioRender, read, measure: verify }, signal),
		selected: () => live.current.stateRef.current.selectedIds,
		ready: waitForStudioRender,
		catalog: () => {
			const { widgetTypes, library, hub, themes } = live.current;
			return {
				types: widgetTypes,
				library,
				sensorIds: [...new Set([...hub.sensorIds(), ...sourceCatalogIds()])].sort(),
				readSensor: (id) => hub.sensor(id).getSnapshot().value,
				userThemes: themes.themeList,
				docs: (topic) => (guides[topic] ?? templating)()
			};
		},
		theme: () => {
			const { selectedTheme, tokenOverrides } = live.current.stateRef.current;
			const { themeCss, themeList } = live.current.themes;
			return {
				theme: selectedTheme,
				css: themeCss,
				overrides: tokenOverrides,
				userThemes: themeList
			};
		},
		setTheme: (name) => live.current.themes.setTheme(name),
		setTokens: (tokens) => live.current.handleOp({ op: 'setTokens', tokens }),
		saveTheme: (name, css) => live.current.themes.saveTheme(name, css),
		readTheme: (name) => loadThemeCss(name, true),
		tryEffect: (effect) => live.current.tryEffect(effect),
		effectProblem,
		effectHiddenByLayer: () => live.current.effectHidden,
		async openMonitor(key) {
			live.current.openMonitor(key);
		},
		openWidget: (id) => live.current.defs.openExistingDef(id),
		async newWidget(name, size) {
			const state = () => live.current.stateRef.current;
			if (state().library?.defs.some((d) => d.name === name))
				throw new Error(`My widgets already has "${name}". Open it, or choose another name.`);
			live.current.defs.startNewWidget();
			await waitForStudioRender();
			const { mode } = state();
			if (mode.kind !== 'definition') throw new Error('Studio could not start a new widget.');
			live.current.handleOp({ op: 'renameDef', defId: mode.defId, name });
			if (size) live.current.handleOp({ op: 'setDefSize', defId: mode.defId, ...size });
		},
		closeWidget: () => live.current.defs.foldOpenDef(),
		undo() {
			const possible = live.current.stateRef.current.undoStack.length > 0;
			if (possible) live.current.undo();
			return possible;
		},
		redo() {
			const possible = live.current.stateRef.current.redoStack.length > 0;
			if (possible) live.current.redo();
			return possible;
		},
		save: () => live.current.save(),
		async inbox(signal) {
			// Studio may have opened for this call.
			await Promise.all([inboxRead, packagesSettled()]);
			await waitForStudioRender(signal);
			return live.current.inbox;
		},
		inboxRun: (id) => runsStore.getSnapshot()[id],
		allow: allowForAgent,
		logs: getLogs,
		region(id) {
			holdStills(); // this is asked right before the picture is taken
			const name = id && CSS.escape(id);
			const element = name
				? live.current.worldRef.current?.querySelector(
						`:is([data-id="${name}"], [data-w="${name}"])`
					)
				: live.current.worldRef.current;
			const box = element?.getBoundingClientRect();
			return box?.width && box.height ? { x: box.x, y: box.y, w: box.width, h: box.height } : null;
		},
		menuBar: isMacWebview(navigator.userAgent)
			? { read: loadMenuBarConfig, save: saveMenuBarConfig, image: menuBarImageFrom }
			: null,
		makeId: (type) => `${type}-${rand()}`,
		wallpapers: listWallpapers,
		layouts: {
			list: () => listLayouts(true),
			async load(name) {
				const raw = await readLayout(name);
				const monitor = raw ? unpackLayout(raw) : null;
				if (!monitor) throw new Error(`Studio could not read the saved layout "${name}".`);
				const { workArea: area, library } = live.current;
				return fitted(monitor, { area, library });
			},
			async save(name, monitor, replace) {
				const json = JSON.stringify(packLayout(monitor, name), null, '\t');
				if (!(await saveLayoutAs(name, json, replace)))
					throw new Error(`Studio could not save a layout as "${name}". Try another name.`);
			}
		}
	};
}

export function useAgentStudio(options: Options): void {
	const live = useRef(options);
	useEffect(() => {
		live.current = options;
	});
	useEffect(() => {
		const controller = createMcpStudioController(mcpStudioPorts, createStudioTools(actions(live)));
		const listening = listenMcpStudio((request) => {
			void controller.handle(request).catch((error) => console.warn('MCP reply failed', error));
		});
		listening.catch((error) => console.warn('MCP listener failed', error));
		return () => {
			controller.dispose();
			void listening.then((stop) => stop()).catch(() => undefined);
		};
	}, []);
}
