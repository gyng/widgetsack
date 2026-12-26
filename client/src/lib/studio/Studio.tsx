// Studio: one ordinary window that edits any monitor's layout, the user's own widgets, themes and
// settings. This owns the state and says which part shows; the parts are in the files beside it.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import '../widgets/windowSetup';
import { toggleOverlayEdit } from '../bridge/editMode';
import { onSetup, type SetupTarget } from '../bridge/setup';
import { fitted, modeOf } from '../core/layoutMode';
import type { Effect } from '../core/effect';
import { findNode } from '../core/layoutEdit';
import {
	editedLibrary,
	desktopMonitor,
	openPanel,
	previewDefinition,
	styledMonitor
} from '../core/editorMode';
import { drawSize, effectScale } from '../core/gpuLimits';
import { DEFAULT_MONITOR, type Rect } from '../core/layout';
import { keys } from '../keyNames';
import {
	emptyMonitorLayout,
	emptyRoot,
	isGroup,
	isLeaf,
	monitorHasWidgets,
	type LayoutMode,
	type Leaf,
	type MonitorLayout
} from '../core/layoutTree';
import { arrangeScreens } from '../core/desk';
import { scopeSheet } from '../core/style';
import { collectContainerRects, type Solved } from '../core/solve';
import { firstWidgets } from '../widgets/canvas/install';
import { createTelemetryHub } from '../core/telemetry';
import { copyToClipboard, monitorParam } from '../overlay';
import StyleLayer from '../widgets/StyleLayer';
import type { SettingsTab } from '../widgets/canvas/settingsPages';
import ContextMenu from '../widgets/canvas/ContextMenu';
import { buildDebugInfo } from '../widgets/canvas/debugInfo';
import DefBanner from '../widgets/canvas/DefBanner';
import { decideDesignerLeave } from '../widgets/canvas/designerLeave';
import DragHint from '../widgets/canvas/DragHint';
import { currentContainer, lookup } from '../widgets/canvas/editorOps';
import { sendToMonitor } from '../widgets/canvas/sendToMonitor';
import { focusCatalogSearch } from '../widgets/canvas/focusCatalog';
import LayoutReadStatus from '../widgets/canvas/LayoutReadStatus';
import { measureContent } from '../widgets/canvas/measureContent';
import { disambiguate, menuStack } from '../widgets/canvas/menuStack';
import { useOverlayPrefs } from '../widgets/canvas/overlayPrefs';
import PropertiesPanel from '../widgets/canvas/PropertiesPanel';
import { readStudioMonitor } from '../widgets/canvas/studioMonitorPref';
import type { SectionId } from '../widgets/canvas/studioSections';
import type { MonitorOption } from '../widgets/canvas/types';
import { useControls } from '../widgets/canvas/useControls';
import { useDefinitionUsage } from '../widgets/canvas/useDefinitionUsage';
import { useEditorModel } from '../widgets/canvas/useEditorModel';
import { useLatest } from '../widgets/canvas/useLatest';
import { useLayoutSession } from '../widgets/canvas/useLayoutSession';
import { usePaneSizes } from '../widgets/canvas/usePaneSizes';
import { useStageEditor } from '../widgets/canvas/useStageEditor';
import { useStageSize } from '../widgets/canvas/useStageSize';
import { useStudioInit } from '../widgets/canvas/useStudioInit';
import { useThemes } from '../widgets/canvas/useThemes';
import { boundingBox, GLIDE, useZoomFit } from '../widgets/canvas/useZoomFit';
import type { LayoutOp } from '../widgets/ops';
import { listPlugins } from '../widgets/plugin';
import { initPackages } from '../widgets/plugins/packages';
import { paletteItems } from '../widgets/registry';
import Stage from '../widgets/stage/Stage';
import { useStageLayout } from '../widgets/stage/useStageLayout';
import { useStageLook } from '../widgets/stage/useStageLook';
import { TelemetryHubContext } from '../widgets/telemetryContext';
import { useWindowDiagnostics } from '../widgets/useWindowDiagnostics';
import { Action } from './kit';
import { McpInvite } from './McpSwitch';
import LeftColumn from './LeftColumn';
import StudioDialogs from './StudioDialogs';
import StudioFrame from './StudioFrame';
import StudioPages from './StudioPages';
import StudioScreens, { type OtherScreen } from './StudioScreens';
import StudioStageLayer from './StudioStageLayer';
import { useAgentStudio } from './useAgentStudio';
import { useCatalogDrop } from './useCatalogDrop';
import { usePluginStudio } from './usePluginStudio';
import { useInbox } from './useInbox';
import { useLanguageSwitch } from './useLanguageSwitch';
import { useStudioDevices } from './useStudioDevices';
import { useShowWallpaper } from './useShowWallpaper';
import { useStudioNav } from './useStudioNav';
import Welcome, { useWelcome } from './Welcome';
import Toasts from './Toasts';

/** Every part has its own loading boundary, so a slow chunk never hides the frame or the other parts.
 * Loading them all once the window is up makes going between them immediate. */
const warmUp = () =>
	Promise.all([
		import('../widgets/Inspector'),
		import('../widgets/Outline'),
		import('../widgets/WidgetCatalog'),
		import('./pages/ThemesPage'),
		import('./pages/SensorsPage'),
		import('./pages/SavedSharedPage'),
		import('../widgets/StudioSettingsPanel'),
		import('../widgets/BackgroundPanel'),
		import('../widgets/PluginsPanel'),
		import('../widgets/DesignerListPanel'),
		import('../widgets/MultiInspector')
	]);
/** What the banner over a custom widget covers. */
const BANNER_HEIGHT = 48;
/** ...and the list of monitors above the open screen. */
const NAME_HEIGHT = 48;
/** A monitor that has nothing yet. */
const BARE = emptyMonitorLayout();
const screenName = (m: MonitorOption, all: readonly MonitorOption[]) => {
	const name = m.friendly || m.name;
	// Two of one model: say which.
	return all.some((other) => other !== m && (other.friendly || other.name) === name)
		? m.label
		: name;
};

export default function Studio() {
	const [hub] = useState(createTelemetryHub);
	const [paletteTypes] = useState(() => paletteItems());
	const [plugins] = useState(listPlugins);
	const [prefs, setPrefs] = useOverlayPrefs();
	const controls = useControls();
	const { overridesRef, reloadControls } = controls;
	const overrides = useCallback(() => overridesRef.current, [overridesRef]);
	const devices = useStudioDevices();
	useWindowDiagnostics(hub, prefs.debugWindowed);
	useEffect(() => void initPackages(hub), [hub]);
	useEffect(() => void warmUp().catch(() => undefined), []);

	// --- the document --------------------------------------------------------------------------------
	const [firstMonitor] = useState(() => monitorParam() ?? readStudioMonitor() ?? DEFAULT_MONITOR);
	const [monitors, setMonitors] = useState<MonitorOption[]>([]);
	const seed = useMemo<Leaf[]>(() => (monitorParam() ? [] : firstWidgets()), []);
	const readSensor = useCallback((id: string) => hub.sensor(id).getSnapshot().value, [hub]);
	const { state, ...ops } = useEditorModel(true, seed, readSensor);
	const { dispatch, commitOp } = ops;
	const monitorKey = state.monitorKey ?? firstMonitor;
	const { monitor, library, selectedId, selectedTheme, tokenOverrides, savedBaseline } = state;
	const themes = useThemes({ selectedTheme, dispatch, commitOp });
	const { applyTheme, themeEditorOpen } = themes;
	const closeMenuRef = useRef(() => {});
	const session = useLayoutSession({
		state,
		myMonitor: monitorKey,
		dispatch,
		stateThemeRef: themes.themeRef,
		adoptTheme: themes.adoptTheme,
		applyTheme,
		onMonitorSwitch: () => closeMenuRef.current()
	});
	const onLanguage = useLanguageSwitch(session);
	const { switchMonitor, monitorRef, stateRef, myMonitorRef } = session;

	// The canvas and its columns wait for the layout and the themes.
	const [ready, setReady] = useState(false);
	useStudioInit({
		hub,
		reloadLayout: session.reloadLayout,
		retryLayout: session.retryLayout,
		reloadControls,
		applyTheme,
		setThemeList: themes.setThemeList,
		onReady: () => setReady(true),
		setMonitorOptions: setMonitors,
		flushPreviewWrite: session.flushPreviewWrite,
		onForeignLayoutChange: () => session.onForeignLayoutChangeRef.current()
	});
	// The monitor picked last time may be gone, or is unplugged now. Its layout stays in the draft.
	const gone =
		state.mode.kind === 'layout' &&
		state.monitorKey !== undefined &&
		monitors.length > 0 &&
		!monitors.some((m) => m.key === state.monitorKey);
	useEffect(() => {
		if (gone) switchMonitor(DEFAULT_MONITOR);
	}, [gone, switchMonitor]);

	// --- the canvas: a monitor, or a custom widget at its own size --------------------------------------
	const preview = previewDefinition(state.mode);
	const openDefId = state.mode.kind === 'definition' ? state.mode.defId : null;
	const openDef = preview ?? library?.defs.find((d) => d.id === openDefId) ?? null;
	const panel = openPanel(state.mode);
	const opened = openDef ?? (panel && { name: panel.name, size: panel.rect });
	const designing = opened !== null;
	const previewing = preview !== null;
	const current = monitors.find((m) => m.key === monitorKey);
	const monitorSize = useMemo(
		() => (current ? { w: current.w, h: current.h } : { w: 1920, h: 1080 }),
		[current]
	);
	const { w, h } = opened?.size ?? monitorSize;
	const size = useMemo(() => ({ w, h }), [w, h]);
	const workArea = useMemo((): Rect => ({ x: 0, y: 0, w, h }), [w, h]);
	const startWith = useCallback(
		(layout: MonitorLayout) => {
			if (stateRef.current.undoStack.length) return;
			const fit = fitted(layout, { area: { x: 0, y: 0, ...monitorSize }, library });
			dispatch({ type: 'load', patch: { monitor: fit } });
			dispatch({ type: 'resetHistory' });
			dispatch({ type: 'setBaseline' });
		},
		[stateRef, monitorSize, library, dispatch]
	);
	const welcome = useWelcome(
		session.isNew,
		session.savedFlash,
		commitOp,
		ready && current ? startWith : null,
		{
			key: monitorKey,
			// Not a custom widget that is open, and not a monitor that was emptied on purpose.
			bare:
				session.unsavedMonitor === monitorKey &&
				state.mode.kind === 'layout' &&
				!state.undoStack.length &&
				!!savedBaseline &&
				![monitor, savedBaseline.monitor].some(monitorHasWidgets)
		}
	);
	const nav = useStudioNav(designing);
	const inbox = useInbox(hub, plugins, nav.section === 'inbox');
	const { section, setSection } = nav;
	const onStage = section === 'layouts' || section === 'widget-designer' || designing;
	const editable = !previewing && (section === 'layouts' || designing);

	// The other monitors stand around the open one, as on the desk.
	const desk = useMemo(() => arrangeScreens(monitors), [monitors]);
	const here = desk.get(monitorKey);
	const several = monitors.length > 1 && !!here && !designing;
	const screens = useMemo(() => {
		if (!several) return undefined;
		const all = boundingBox(
			monitors.map(({ key, desk: { w, h } }) => ({ ...desk.get(key)!, w, h }))
		)!;
		return { key: monitorKey, at: here, all };
	}, [several, monitors, desk, monitorKey, here]);
	const others = useMemo((): OtherScreen[] => {
		if (!several) return [];
		return monitors
			.filter((m) => m.key !== monitorKey)
			.map((m) => {
				const at = desk.get(m.key)!;
				const scale = at.scale / here.scale;
				const layout = state.others?.[m.key] ?? BARE;
				return {
					key: m.key,
					name: screenName(m, monitors),
					rect: {
						x: (at.x - here.x) / here.scale,
						y: (at.y - here.y) / here.scale,
						w: m.w * scale,
						h: m.h * scale
					},
					at: m.at,
					scale,
					monitor: layout,
					theme: state.themeLock ? selectedTheme : (layout.theme ?? state.globalTheme ?? '')
				};
			});
	}, [
		several,
		monitors,
		monitorKey,
		desk,
		here,
		state.others,
		state.themeLock,
		state.globalTheme,
		selectedTheme
	]);
	const [boxes] = useState(() => new Map<string, Solved>());
	const beside = useMemo(
		() =>
			others.map(({ key, name, rect, scale }) => ({
				key,
				name,
				rect,
				scale,
				boxes: () => boxes.get(key) ?? new Map()
			})),
		[others, boxes]
	);

	const { ref: surfaceRef, stageW, stageH } = useStageSize();
	const worldRef = useRef<HTMLDivElement | null>(null);
	const { fit, fitAll, fitRect, enterNext, ...camera } = useZoomFit({
		studio: true,
		// Fits again when a custom widget opens or closes.
		myMonitor: designing ? `def:${panel?.id ?? openDefId}` : monitorKey,
		monSize: size,
		stageW,
		stageH,
		canvasRef: surfaceRef,
		coveredTop: designing ? BANNER_HEIGHT : several ? NAME_HEIGHT : 0,
		screens,
		// The edges of its neighbours stay in view.
		margin: several ? 0.88 : undefined,
		overrides
	});
	const { zoom, setPan, now: viewNow, hold } = camera;
	const view = useMemo(
		() =>
			({
				width: `${w}px`,
				height: `${h}px`
			}) as CSSProperties,
		[w, h]
	);
	const layout = useStageLayout({
		hub,
		monitor,
		library,
		worldRef,
		workArea,
		// What a condition hides must still be there to edit.
		conditionsActive: !ready
	});
	const { solved } = layout;
	const containers = useMemo(() => collectContainerRects(monitor, solved), [monitor, solved]);
	const [effectDraft, setEffectDraft] = useState<Effect | null>(null);
	useEffect(() => {
		if (!themeEditorOpen) setEffectDraft(null);
	}, [themeEditorOpen]);
	const [wallpaper, toggleWallpaper] = useShowWallpaper();
	const styled = useMemo(() => styledMonitor(state.mode, monitor), [state.mode, monitor]);
	const look = useStageLook({
		monitor: styled,
		library,
		selectedTheme,
		themeCss: themes.themeCss,
		tokenOverrides,
		prefs,
		showBackground: true,
		at: monitors.find((m) => m.key === monitorKey)?.at,
		showDesktop: wallpaper && !designing,
		trial: themeEditorOpen ? { effect: effectDraft } : undefined
	});
	// This one's rules must not reach the pictures of the others: a saved layout can be on two of them.
	const ownCss = useMemo(
		() =>
			several && 'CSSScopeRule' in window
				? scopeSheet(look.styleCss, ':root', '.screen')
				: look.styleCss,
		[several, look.styleCss]
	);
	const tryEffect = async (effect: Effect) => {
		const { tryEffect: run } = await import('../widgets/shader/tryEffect');
		const scale = effectScale(prefs.gpuScale, effect.still);
		const { w: mw, h: mh } = monitorSize;
		return run(effect, drawSize(mw, mh, window.devicePixelRatio, scale), mw, look.picture ?? null);
	};

	// --- editing ---------------------------------------------------------------------------------------
	/** The custom widget to ask about, because editing it changes every copy. */
	const [sharedEdit, setSharedEdit] = useState<string | null>(null);
	/** What is selected shows on the canvas, with its properties beside it. */
	const showProperties = useCallback(() => {
		if (!designing) setSection('layouts');
	}, [designing, setSection]);
	const intercept = useCallback(
		(op: LayoutOp) => {
			if (op.op === 'select') showProperties();
			if (op.op !== 'editDef') return false;
			setSharedEdit(op.defId);
			return true;
		},
		[showProperties]
	);
	const stageRef = useLatest({ stageW, stageH });
	const reveal = useCallback(
		(rect: Rect) => {
			const at = viewNow();
			const { stageW: sw, stageH: sh } = stageRef.current;
			const left = rect.x * at.zoom + at.panX;
			const top = rect.y * at.zoom + at.panY;
			const right = left + rect.w * at.zoom;
			const bottom = top + rect.h * at.zoom;
			if ((left >= 0 && top >= 0 && right <= sw && bottom <= sh) || !sw || !sh) return;
			setPan((cur) => ({
				...cur,
				panX: sw / 2 - (rect.x + rect.w / 2) * cur.zoom,
				panY: sh / 2 - (rect.y + rect.h / 2) * cur.zoom
			}));
		},
		[viewNow, stageRef, setPan]
	);
	const editor = useStageEditor({
		studio: true,
		active: ready,
		previewing,
		shown: onStage,
		editable,
		state,
		ops,
		monitorRef,
		stateRef,
		monitorKey,
		layout,
		containers,
		surfaceRef,
		worldRef,
		size,
		workArea,
		camera,
		beside,
		openMonitor: switchMonitor,
		overrides,
		intercept,
		onSelect: showProperties,
		reveal,
		dirty: session.dirty,
		keys: {
			'global.toggleEdit': () => {
				toggleOverlayEdit().catch((err) => console.warn('toggle_overlay_edit failed', err));
			},
			'studio.save': session.commitSave,
			'studio.sectionNext': () => nav.cycleSection(1),
			'studio.sectionPrev': () => nav.cycleSection(-1)
		},
		gotoSection: nav.gotoSection
	});
	const { handleOp, undo, redo, defs, defDirty, pointer, drag, setMenu, menu, targets } = editor;
	const { foldOpenDef } = defs;
	useEffect(() => {
		closeMenuRef.current = () => setMenu(null);
	}, [setMenu]);
	const drop = useCatalogDrop(editor.live, drag, handleOp, switchMonitor);
	const enter = useCallback(
		(key: string) => {
			enterNext();
			switchMonitor(key);
		},
		[enterNext, switchMonitor]
	);

	// Where to go back to from a custom widget: the section, and the copy it was opened from.
	const origin = useRef<{ section: SectionId; selectedId: string | null }>({
		section: 'layouts',
		selectedId: null
	});
	useEffect(() => {
		if (!designing) origin.current = { section, selectedId };
	}, [designing, section, selectedId]);
	const finishWidget = (to: SectionId) => {
		const { selectedId: id } = origin.current;
		foldOpenDef();
		setSection(to);
		if (id) dispatch({ type: 'select', id });
	};
	/** False when an open custom widget stays open. */
	const navigate = (id: SectionId): boolean => {
		if (designing) {
			const open = { previewing, dirty: defDirty, name: opened.name };
			if (decideDesignerLeave(open, (question) => window.confirm(question)) === 'stay')
				return false;
			foldOpenDef();
		}
		setSection(id);
		return true;
	};
	const openSettings = (tab: SettingsTab) => {
		nav.setSettingsTab(tab);
		navigate('settings');
	};
	const setUpPlugin = (id: string) => {
		nav.setPluginId(id);
		navigate('plugins');
	};
	// Asked for by a widget on the desktop. A Studio that is only opening has no layout yet.
	const [asked, setAsked] = useState<SetupTarget | null>(null);
	useEffect(() => onSetup(setAsked), []);
	const setUpRef = useLatest((target: SetupTarget) => {
		if ('plugin' in target) return setUpPlugin(target.plugin);
		if (!navigate('layouts') || !switchMonitor(target.monitor)) return;
		const { root, floating } = stateRef.current.monitor;
		if (floating.some((leaf) => leaf.id === target.widget) || findNode(root, target.widget))
			editor.select([target.widget]);
	});
	useEffect(() => {
		if (!asked || !ready) return;
		setAsked(null);
		setUpRef.current(asked);
	}, [asked, ready, setUpRef]);
	const clearMonitor = () => {
		if (
			window.confirm(
				`Remove all widgets on this monitor?\n\nThe desktop overlay changes immediately. Press ${keys('Ctrl+Z')} to undo before you open the widget editor or reload the layout.`
			)
		)
			commitOp(() => ({
				monitor: { ...stateRef.current.monitor, root: emptyRoot(), floating: [] },
				selectedId: null,
				selectedIds: []
			}));
	};
	/** With nothing selected the right column is the catalog. What it adds goes where it would have gone:
	 * into the selected container, or the last one added to. */
	const openCatalog = () => {
		const addTarget = currentContainer(stateRef.current)?.id ?? null;
		editor.clearSelection();
		dispatch({ type: 'patch', patch: { addTarget } });
		if (welcoming) welcome.close();
		if (!designing) setSection('layouts');
		focusCatalogSearch();
	};
	/** The natural sizes of what is being arranged, while that dialog is open. */
	const [arranging, setArranging] = useState<ReadonlyMap<string, Rect> | null>(null);
	const moveToMonitor = (id: string, key: string) => {
		const to = monitors.find((m) => m.key === key);
		const rect = solved.get(id);
		if (!to || !rect) return;
		const area = { x: 0, y: 0, w: to.w, h: to.h };
		const sent = sendToMonitor(stateRef.current, [{ id, rect }], {
			key,
			area,
			boxes: boxes.get(key) ?? new Map()
		});
		if (!sent) return;
		commitOp(() => ({ monitor: sent.monitor, others: sent.others }));
		if (switchMonitor(key)) editor.select(sent.ids);
	};

	const selected = selectedId ? lookup(selectedId, monitor) : null;
	const selectedDef = selected && isLeaf(selected) && isGroup(selected.unit) && selected.unit.def;
	const usage = useDefinitionUsage(
		sharedEdit ?? openDefId ?? library?.defs.find((def) => def.id === selectedDef)?.id ?? null,
		monitorKey,
		desktopMonitor(state),
		editedLibrary(state),
		state.others
	);

	// --- what plugins and agents do ----------------------------------------------------------------------
	usePluginStudio({ plugins, monitorRef, previewing, commitOp });
	useAgentStudio({
		inbox,
		target: preview
			? `preview:${preview.name}`
			: openDef
				? `widget:${openDef.name}`
				: panel
					? `group:${panel.name}`
					: `monitor:${monitorKey}`,
		editing: (openDef && openDefId) || undefined,
		docksOnly: !!openDef || !!panel,
		previewing,
		dirty: session.dirty,
		hub,
		stateRef,
		monitorRef,
		myMonitorRef,
		library,
		monitors,
		worldRef,
		workArea,
		solved,
		zoom,
		widgetTypes: paletteTypes.map((item) => item.type),
		ops,
		handleOp,
		undo,
		redo,
		defs,
		themes,
		effectHidden: prefs.overlayLayer === 'top',
		tryEffect,
		openMonitor: (key) => {
			enterNext(0);
			return switchMonitor(key);
		},
		save: session.commitSave
	});

	// --- on screen -----------------------------------------------------------------------------------------
	const { vars, startResize, resizeKey } = usePaneSizes();
	const developer = prefs.developerMode;
	const [menuPreview, setMenuPreview] = useState<LayoutOp | null>(null);
	const setMode = (mode: LayoutMode) => handleOp({ op: 'setMode', mode });
	const zoomToContent = () => {
		const rects = targets.flatMap((id) => solved.get(id) ?? []);
		const box = boundingBox(rects.length ? rects : layout.renderables.map((r) => r.rect));
		if (box) fitRect(box);
		else fit();
	};
	const copyDebug = async () => {
		const text = buildDebugInfo({
			designing,
			editingDef: openDef,
			monitorKey,
			workArea,
			stageSize: size,
			...viewNow(),
			monitor,
			solved,
			selectedId,
			defs: library?.defs ?? []
		});
		console.log(text);
		window.alert(
			(await copyToClipboard(text))
				? 'Debug info copied — paste it to the assistant.'
				: 'Copy failed; the debug info was logged to the devtools console (Inspect).'
		);
	};
	const classes = [
		'canvas',
		ready && 'edit',
		'studio',
		pointer.panning && 'panning',
		editor.spaceDown && 'panmode',
		designing && 'designing',
		(onStage || section === 'settings') && 'listed',
		!editable && 'no-right',
		!onStage && 'covered'
	];
	const { marquee } = pointer;
	/** Until something is selected: then its properties show. */
	const welcoming = welcome.open && !designing && !selectedId;
	const monitorName = current?.friendly || current?.name || '';

	return (
		<TelemetryHubContext.Provider value={hub}>
			<div
				className={classes.filter(Boolean).join(' ')}
				ref={surfaceRef}
				style={vars}
				onContextMenu={editor.onSurfaceContextMenu}
				onPointerDownCapture={hold}
				onMouseDown={pointer.onCanvasMouseDown}
				{...drop}
			>
				<StyleLayer css={ownCss} />
				{ready && several && onStage && (
					<StudioScreens
						open={monitorKey}
						monitors={monitors}
						others={others}
						over={drag.over}
						onOpen={enter}
						hub={hub}
						library={library}
						theme={selectedTheme}
						themeCss={themes.themeCss}
						tokenOverrides={tokenOverrides}
						prefs={prefs}
						wallpaper={wallpaper}
						boxes={boxes}
					/>
				)}
				{session.layoutReadFailed && (
					<LayoutReadStatus loaded={!!savedBaseline} onRetry={() => void session.retryLayout()} />
				)}
				<Stage
					hub={hub}
					monitorKey={monitorKey}
					monitor={monitor}
					library={library}
					layout={layout}
					look={look}
					worldRef={worldRef}
					view={view}
					frame={workArea}
					frameId={panel?.id}
					editing={editor.editing}
					inert={previewing}
					solid
					profile
				>
					<StudioStageLayer
						monitor={monitor}
						solved={solved}
						containers={containers}
						workArea={workArea}
						zoom={zoom}
						selectedId={selectedId}
						ops={ops}
						editor={editor}
						preview={menuPreview}
					/>
				</Stage>
				{section === 'layouts' && !designing && !monitorHasWidgets(monitor) && (
					<div
						className={`st stage-empty ${several ? 'on-screen' : ''}`}
						role="note"
						style={several ? ({ '--w': w, '--h': h } as CSSProperties) : undefined}
						hidden={several && w * zoom < 360}
					>
						<div className="empty-body">
							<h2 className="st-title">Nothing here yet</h2>
							<p className="st-mute">Add a widget, then drag it into place.</p>
							<Action tone="primary" onClick={openCatalog}>
								Add a widget
							</Action>
							<McpInvite onFail={() => navigate('mcp')} />
						</div>
					</div>
				)}
				{marquee && (
					<div
						className="marquee"
						style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }}
					/>
				)}
				{ready && (
					<>
						<StudioFrame
							session={session}
							onLanguage={onLanguage}
							welcoming={editable && welcoming}
							stage={
								onStage && !previewing
									? {
											canUndo: state.undoStack.length > 0,
											canRedo: state.redoStack.length > 0,
											undo,
											redo,
											zoom,
											fit: () => fit(GLIDE),
											fitAll: several ? () => fitAll(GLIDE) : undefined,
											zoomToContent,
											selection: targets.length > 0,
											wallpaper: designing ? undefined : { on: wallpaper, toggle: toggleWallpaper },
											arrange:
												designing || !editable
													? undefined
													: { mode: modeOf(monitor), set: setMode },
											copyDebug: developer ? () => void copyDebug() : undefined
										}
									: undefined
							}
							rightOpen={editable}
							startResize={startResize}
							resizeKey={resizeKey}
						/>
						{drag.hint && <DragHint {...drag.hint} />}
						{preview && (
							<DefBanner previewing name={preview.name} size={size}>
								<Action onClick={defs.clonePreview}>Clone to edit</Action>
								<Action tone="quiet" onClick={defs.closePreview}>
									Close
								</Action>
							</DefBanner>
						)}
						{panel && (
							<DefBanner name={panel.name} size={size}>
								<Action
									onClick={() => {
										foldOpenDef();
										setSection('layouts');
									}}
								>
									Done
								</Action>
							</DefBanner>
						)}
						{openDefId && (
							<DefBanner name={openDef?.name ?? openDefId} size={size} usage={usage.label}>
								<Action tone="quiet" onClick={() => finishWidget('layouts')}>
									Back to layout
								</Action>
								<Action onClick={() => finishWidget(origin.current.section)}>Done</Action>
							</DefBanner>
						)}
						<StudioDialogs
							session={session}
							monitorKey={monitorKey}
							state={state}
							stateRef={stateRef}
							solved={solved}
							ops={ops}
							editor={editor}
							monitors={monitors}
							usage={usage}
							sharedEdit={sharedEdit}
							onSharedEdit={setSharedEdit}
							arranging={arranging}
							onArranging={setArranging}
							themes={themes}
							tryEffect={tryEffect}
							onTrial={setEffectDraft}
						/>
						<div className="st">
							<LeftColumn
								nav={nav}
								inbox={inbox.length}
								onNavigate={navigate}
								onStage={onStage}
								state={state}
								editor={editor}
								widget={opened && { name: opened.name, previewing }}
								developer={developer}
								onAdd={openCatalog}
								onEditWidget={setSharedEdit}
							/>
							<StudioPages
								open={!onStage}
								solved={solved}
								nav={nav}
								inbox={inbox}
								openSettings={openSettings}
								hub={hub}
								plugins={plugins}
								state={state}
								editingDefId={openDefId}
								monitorRef={monitorRef}
								monitor={{ key: monitorKey, name: monitorName, size: monitorSize }}
								monitors={monitors}
								onMonitor={switchMonitor}
								look={look}
								themes={themes}
								prefs={prefs}
								setPrefs={setPrefs}
								controls={controls}
								onLanguage={onLanguage}
								ops={ops}
								onOp={handleOp}
							/>
						</div>
						{editable && welcoming && (
							<Welcome
								welcome={welcome}
								onSave={() => void session.commitSave()}
								onAgent={() => navigate('mcp')}
							/>
						)}
						{editable && !welcoming && (
							<PropertiesPanel
								state={state}
								solved={solved}
								hub={hub}
								paletteTypes={paletteTypes}
								monitorName={monitorName || monitorKey}
								floatingIds={editor.floatingIds}
								cells={editor.cells}
								grid={editor.grid}
								developer={developer}
								addTarget={editor.addTarget}
								dispatch={dispatch}
								commitOp={commitOp}
								onOp={handleOp}
								onDelete={editor.deleteSelected}
								onAdd={openCatalog}
								studio={{
									editingName: opened?.name ?? null,
									usage,
									devices,
									plugins,
									onEditDefinition: setSharedEdit,
									onArrange: () =>
										setArranging(measureContent(worldRef.current!, monitor, targets, solved)),
									onClear: clearMonitor,
									onDeleteDef: defs.deleteWidget,
									onPreviewTemplate: defs.previewTemplate,
									onSetUp: setUpPlugin
								}}
							/>
						)}
						<Toasts
							inbox={inbox}
							inboxOpen={nav.section === 'inbox' && !designing}
							onInbox={() => navigate('inbox')}
							onSettings={() => openSettings('general')}
						/>
						<ContextMenu
							target={menu}
							onTarget={setMenu}
							monitor={monitor}
							selected={editor.selected}
							clipboard={editor}
							floatingIds={editor.floatingIds}
							developer={developer}
							nested={state.mode.kind !== 'layout'}
							onOp={handleOp}
							onAdd={openCatalog}
							stack={
								menu
									? disambiguate(
											menuStack(menu.world, monitor, layout.renderables, containers),
											developer
										)
									: undefined
							}
							onPreview={setMenuPreview}
							otherMonitors={monitors
								.filter((m) => m.key !== monitorKey)
								.map((m) => ({ key: m.key, name: m.name || m.label }))}
							onMoveToMonitor={moveToMonitor}
						/>
					</>
				)}
			</div>
		</TelemetryHubContext.Provider>
	);
}
