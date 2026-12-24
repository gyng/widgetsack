import SharedWidgetEditDialog from './SharedWidgetEditDialog';
import { makeIndependentCopy } from './canvas/widgetReuse';
import { canSaveSelectionWidget } from './canvas/selectionWidget';
import ArrangeSelectionDialog from './ArrangeSelectionDialog';
import { measureContent } from './canvas/measureContent';
import { useDefinitionUsage } from './canvas/useDefinitionUsage';
import { selectionBreadcrumb } from '../core/widgetContext';
import { useCanvasDrag } from './canvas/useCanvasDrag';
import {
	editingDefinitionId,
	definitionBaseline,
	previewDefinition,
	desktopMonitor,
	editedLibrary
} from '../core/editorMode';
// Canvas (organism): owns the telemetry hub, wires the backend source, and lays out this
// monitor's widgets. Holds the versioned v2 MonitorLayout (an in-flow root tree + a floating
// layer) in the editor model (useEditorModel); persists/loads widgets.json as v2 via parseLayoutAny.
// The solver (solveMonitor) positions the flow tree; floating widgets are free-moved. Edit mode
// shows the Outline (structure) + Inspector (props) which funnel every change through handleOp →
// core/layoutEdit. React port of Canvas.svelte (behaviour parity is paramount).
import {
	lazy,
	Profiler,
	Suspense,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState
} from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getVersion } from '@tauri-apps/api/app';
import { COMMANDS, EVENTS } from '../bridge/contract';
import { createTelemetryHub } from '../core/telemetry';
import { sourceCatalogEntries, sourceCatalogIds } from '../core/plugin';
import { actionHandlerFor, listPlugins, pluginSensorNames } from './plugin';
import type { StudioApi } from './plugin';
import '../telemetry/source'; // side-effect: registers the built-in `system` source
import { registerBuiltinPlugins } from './plugins';
import { initPackages, refreshPackages } from './plugins/packages';
import { DEFAULT_MONITOR, type Rect, type WidgetInstance } from '../core/layout';
import {
	emptyRoot,
	isContainer,
	isGroup,
	isLeaf,
	leaf,
	monitorHasWidgets,
	type Container,
	type Group,
	type Leaf,
	type WidgetDef
} from '../core/layoutTree';
import { starterWidgets } from '../core/starterPack';
import {
	collectContainerRects,
	collectGridPlaceholders,
	collectRenderables,
	collectSplitters,
	resolveGroup
} from '../core/solve';
import { assembleStyles } from '../core/style';
import { extractFontFamilies, tokensToCss } from '../core/tokens';
import { composeTheme, themeOptionEdit, themeSettings } from '../core/themeOptions';
import { loadThemeCss } from '../bridge/themes';
import { shaderOf } from '../core/traceScene';
import { readEffect, type Effect } from '../core/effect';
import { pictureFor } from '../core/effectScene';
import { drawSize, effectScale } from '../core/gpuLimits';
import { useDesktopPicture } from './canvas/useDesktopPicture';
import GpuLayer, { type GpuView } from './shader/GpuLayer';
import { effectProblem } from './shader/effectState';
import { holdStills } from './shader/stills';
import StageGrid from './canvas/StageGrid';
import BackgroundLayer from './BackgroundLayer';
import { findNode, findParent, removeNode } from '../core/layoutEdit';
import { PANEL_SELECTOR } from './canvas/stageHit';
import ErrorBoundary from './ErrorBoundary';
import { dismissFirstRun, isFirstRun } from './canvas/firstRun';
import { useMenuFocus } from './canvas/useMenuFocus';
import WidgetHost from './WidgetHost';
import FlowNode, { type RenderLeaf } from './FlowNode';
import { startWindowSource } from '../windows/source';
import { collectMonitorConditions } from './canvas/conditionVisibility';
import { useConditionHidden } from './canvas/useConditionHidden';
import GroupFrame from './GroupFrame';
import { useMeasuredRects } from './canvas/useMeasuredRects';
import { useOverlayPrefs } from './canvas/overlayPrefs';
import { useOverlayFocus } from './canvas/useOverlayFocus';
import {
	overlayPresentation,
	isWholeWindowInteractive,
	type PresentationInput
} from './canvas/overlayPresentation';
import { collectSensorRefs, sensorActivity } from '../core/sensorActivity';
import { SYSTEM_GROUP } from '../core/sensorList';
// StyleLayer renders on BOTH roles (overlay + studio), so it stays eager. The studio-only panels
// below are lazy()-loaded (see the const block after the imports) so the OVERLAY renderer never
// fetches/parses/retains them — they only load when this Canvas runs as the studio.
import StyleLayer from './StyleLayer';
import { startDiagResponder, startMemoryTrail } from '../diag';
import { paletteItems } from './registry';
import {
	verifyStudioLayout,
	type StudioMeasurement,
	type StudioVerification
} from '../core/studioVerification';
import { screenRectToLayout } from '../core/measureMath';
import { createMcpStudioController } from '../llm/mcpStudioController';
import { createStudioTools, type StudioActions } from '../llm/studioTools';
import { listenMcpStudio, mcpStudioPorts } from '../bridge/mcp';
import type { StudioSnapshot } from '../llm/verifyStudioSnapshot';
import { verifyStudioSnapshot } from '../llm/verifyStudioSnapshot';
import { currentWindowLabel } from '../bridge/studioWindow';
import { toggleOverlayEdit } from '../bridge/editMode';
import { contentOverflows } from './canvas/contentOverflow';
import { waitForStudioRender } from './canvas/waitForStudioRender';
import type { LayoutOp } from './ops';
import { sensorCatalog } from '../core/sensors';
import { getMeta, listMetas } from '../core/widget';
import { normalizeMacro, runMacro, type MacroAction } from '../core/macro';
import {
	copyToClipboard,
	ensureFont,
	monitorParam,
	monitorWorkArea,
	openDevtools,
	minimizeWindow,
	toggleMaximizeWindow,
	closeWindow,
	reconcileOverlays,
	setMainWindowVisible,
	syncInteractiveRects,
	applyOverlayPresentation,
	setOverlayFocusable
} from '../overlay';
import { useEditExitKeys } from '../appUpdate';
import { TelemetryHubContext } from './telemetryContext';
import { listMicrophones } from '../stt';
import {
	useEditorModel,
	lookup,
	editHelpers,
	bulkPatchConfig,
	bulkSetBasis
} from './canvas/useEditorModel';
import { useLayoutSession } from './canvas/useLayoutSession';
import { rebaselineOnEditToggle } from './canvas/overlayEditBaseline';
import { applyAssistantOps } from '../core/llm';
import { decideDesignerLeave } from './canvas/designerLeave';
import { useStageSize } from './canvas/useStageSize';
import { boundingBox, useZoomFit } from './canvas/useZoomFit';
import { useCanvasPointer } from './canvas/useCanvasPointer';
import { useKeyboard } from './canvas/useKeyboard';
import { useControls } from './canvas/useControls';
import { catalogDrag } from './canvas/catalogDrag';
import DragHint from './canvas/DragHint';
import { clampMenuToViewport, contextMenuAnchor } from './canvas/menuPosition';
import { buildMenuPreview } from './canvas/menuPreview';
import { innermostContainerAt } from './canvas/containerAt';
import { readStudioMonitor } from './canvas/studioMonitorPref';
import PalettePluginSetup from './PalettePluginSetup';
import { buildDebugInfo } from './canvas/debugInfo';
import { nodeName } from '../core/nodeName';
import { commonConfigFields, commonBasisMode } from './canvas/multiSelect';
import { usePaneSizes } from './canvas/usePaneSizes';
import { SECTIONS, type SectionId } from './canvas/studioSections';
import { Banner, BottomBar, StudioNav, TopBar } from '../studio/Frame';
import { Action, Head, Note } from '../studio/kit';
import InlineName from '../studio/InlineName';
import {
	BUILTIN_THEMES,
	DEFAULT_THEME_CSS,
	builtinGroupLabel,
	builtinGroups,
	builtinName
} from '../core/builtinThemes';
import { useThemes } from './canvas/useThemes';
import { useSacks } from './canvas/useSacks';
import { useSavedLayouts } from './canvas/useSavedLayouts';
import { useBackground } from './canvas/useBackground';
import { useAutoTheme } from './canvas/useAutoTheme';
import { useDefEditor } from './canvas/useDefEditor';
import { useSplitters } from './canvas/useSplitters';
import { useStudioInit } from './canvas/useStudioInit';
import { recordWidgetRender } from './canvas/widgetProfile';
import type { Extra, MonitorOption } from './canvas/types';
import Select from './Select';
import type { SettingsTab } from './StudioSettingsPanel';
import './Canvas.css';

// Register the built-in plugins (HA, Now Playing, MQTT, Stocks, AI Provider) before the first
// render. Idempotent + error-isolated: a plugin that throws during registration is recorded
// (pluginLoadErrors) and shown as "failed to load" in the Plugins list instead of taking
// Canvas down (it used to be five bare side-effect imports).
registerBuiltinPlugins();

// Lazy-loaded editor panels: each lives in its OWN chunk (loaded on demand) instead of the eager
// bundle. The PASSIVE overlay (not in edit mode) renders none of these, so it never loads them — that
// is the memory win. Most are studio-only; Inspector/Outline/MultiInspector ALSO render on an overlay
// IN EDIT MODE (Ctrl+E / tray "Edit layout"), so they load when edit mode is first entered — under the
// pane-local <Suspense> boundaries below, which keep the desktop widgets and Studio chrome visible
// while a chunk loads. The studio also warms these on mount (effect below) to reduce loading waits.
// StyleLayer is NOT lazy — both roles render it on every paint.
const Inspector = lazy(() => import('./Inspector'));
const ThemesPage = lazy(() => import('../studio/pages/ThemesPage'));
const SensorsPage = lazy(() => import('../studio/pages/SensorsPage'));
const SavedSharedPage = lazy(() => import('../studio/pages/SavedSharedPage'));
const ThemeEditorDialog = lazy(() => import('../studio/pages/ThemeEditorDialog'));
const Outline = lazy(() => import('./Outline'));
const WidgetCatalog = lazy(() => import('./WidgetCatalog'));
const StudioSettingsPanel = lazy(() => import('./StudioSettingsPanel'));
const BackgroundPanel = lazy(() => import('./BackgroundPanel'));
const PluginsPanel = lazy(() => import('./PluginsPanel'));
const DesignerListPanel = lazy(() => import('./DesignerListPanel'));
const MultiInspector = lazy(() => import('./MultiInspector'));

type Props = { studio?: boolean };

const GRID = 8;
// What counts as a widget's interactive control for passive click-through (its rendered rect, if
// visible, becomes a catch region). A widget with none of these but marked interactive catches over
// its whole box. data-seekable="true" is the now-playing seek bar; data-interactive is an opt-in.
const INTERACTIVE_SELECTOR =
	'button, a[href], input, select, textarea, [data-interactive], [data-seekable="true"]';
// Docked-panel selector (canvas/stageHit.PANEL_SELECTOR): a palette-widget drop / right-click over
// any of these is the panel's own (e.g. the Outline's container drop), so the stage-level handlers
// bail on it. Shared with the marquee's empty-canvas test so the two can't disagree.
const PANEL_SEL = PANEL_SELECTOR;
const place = (r: Rect) => ({ left: r.x, top: r.y, width: r.w, height: r.h });

// Dispatch ONE control action: a thin lookup into the plugin action-handler registry (the
// side-effecting Tauri calls live in the plugins' command adapters, AGENTS.md §5/§6). The
// Now Playing plugin claims `media`; Home Assistant claims the `*` catch-all (any other
// {domain, service} is an HA service call, with the `ha.<entity>` sensor fallback). Re-throws
// handler failures so a macro run can record the failed step; single callers wrap it.
async function dispatchControl(sensor: string | undefined, action: MacroAction): Promise<void> {
	const handler = actionHandlerFor(action.domain);
	if (!handler) {
		console.warn(`no action handler registered for control domain "${action.domain}"`, action);
		return;
	}
	await handler(action, { sensor });
}

export default function Canvas({ studio = false }: Props) {
	// The widget palette (built-ins + any registered plugin widgets), with labels (8a). Computed once.
	const widgetTypes = useMemo(() => paletteItems(), []);
	// Registered plugins (Home Assistant, Now Playing, …), for the studio's Plugins section. Once.
	const pluginList = useMemo(() => listPlugins(), []);

	// Stable telemetry hub (item 5): one per Canvas, provided via Context (replaces setContext).
	// Lazy useState (not useRef(...).current) so it isn't a ref read during render — the hub is
	// created once and never replaced, so the value is a stable reference exactly as before.
	const [hub] = useState(() => createTelemetryHub());

	// Diagnostics bridge: every window (overlay + main + studio) answers the studio's Diagnostics-panel
	// poll with its heap/counts and obeys targeted debug commands (open devtools / toggle click-through).
	// Mounted once here so it covers both roles. No StrictMode in this app, so a single mount is correct.
	useEffect(() => startDiagResponder(() => hub), [hub]);

	// This window's monitor key. In the studio this is switchable AND sticky across reloads (restored
	// from localStorage); overlays pin to their `?monitor=` param and ignore the stored choice.
	const [myMonitor, setMyMonitor] = useState<string>(
		() => monitorParam() ?? (studio ? readStudioMonitor() : null) ?? DEFAULT_MONITOR
	);
	const [monitorOptions, setMonitorOptions] = useState<MonitorOption[]>([]);

	// What a new install shows on the primary monitor (nothing on the others). Computed once.
	const seedFloating = useMemo<Leaf[]>(() => (monitorParam() ? [] : starterWidgets()), []);

	const readSensor = useCallback((id: string) => hub.sensor(id).getSnapshot().value, [hub]);
	const model = useEditorModel(studio, seedFloating, readSensor);
	const { state, dispatch, handleOp: dispatchOp, commitOp, mutateNoSave } = model;
	const {
		monitor,
		library,
		selectedId,
		selectedIds,
		selectedTheme,
		themeLock,
		tokenOverrides,
		savedBaseline,
		undoStack,
		redoStack,
		addTarget,
		justAdded
	} = state;
	const editingDefId = editingDefinitionId(state.mode);
	const defEditBaseline = definitionBaseline(state.mode);
	const previewDef = previewDefinition(state.mode);

	// Theme state + actions (CSS resolution, themes/ file I/O, the editor dialog) — canvas/useThemes.
	const {
		themeCss,
		themeList,
		setThemeList,
		userThemeSwatches,
		themeRef: stateThemeRef,
		applyTheme,
		themeLabel,
		adoptTheme,
		setTheme,
		themeEditorOpen,
		setThemeEditorOpen,
		themeDraft,
		setThemeDraft,
		themeDraftName,
		setThemeDraftName,
		themeEditorDirty,
		openThemeEditor,
		saveThemeEditor,
		saveTheme,
		duplicateTheme,
		deleteTheme
	} = useThemes({ studio, selectedTheme, dispatch, commitOp });
	// Every dismiss path of the theme editor (Escape / Cancel / ✕) asks before dropping edits.
	const closeThemeEditor = useCallback(() => {
		if (themeEditorDirty && !window.confirm('Discard theme edits?')) return;
		setThemeEditorOpen(false);
	}, [themeEditorDirty, setThemeEditorOpen]);

	// Theme lock (studio Settings): true = one theme across all monitors (default), false = per-monitor.
	// Theme-only change → commit (a history no-op that triggers the disk write), mirroring setTheme.
	const setThemeLock = useCallback(
		(lock: boolean) => {
			dispatch({ type: 'patch', patch: { themeLock: lock } });
			commitOp(() => ({}));
		},
		[dispatch, commitOp]
	);
	// Flat theme option list for the Settings picker: Default + every built-in + the user themes,
	// plus the current selection if it isn't otherwise listed (a removed/unknown name still shows).
	const themeOptions = useMemo(() => {
		const opts: { value: string; label: string }[] = [{ value: '', label: 'Default' }];
		for (const t of BUILTIN_THEMES) opts.push({ value: builtinName(t.id), label: t.name });
		for (const n of themeList) opts.push({ value: n, label: n });
		if (selectedTheme && !opts.some((o) => o.value === selectedTheme))
			opts.push({ value: selectedTheme, label: themeLabel(selectedTheme) });
		return opts;
	}, [themeList, selectedTheme, themeLabel]);

	// Edit mode (tray "Edit layout" / Ctrl+E). Entering disables click-through.
	const [editMode, setEditMode] = useState(false);
	// The overlay edit badge's "exit" keys: the configured global edit hotkey (hotkey.rs), re-read
	// each time this overlay enters edit mode so a change made in the studio shows up.
	const editExitKeys = useEditExitKeys(!studio && editMode);

	// Cross-highlight (studio): the id currently hovered in EITHER the Outline tree or on the stage.
	// Hovering a tree row glows the matching widget/container; hovering a widget glows its tree row.
	const [hoverId, setHoverId] = useState<string | null>(null);

	// Studio left-rail nav: which section's panel is showing. Transient UI — never in EditorState, so
	// it doesn't touch undo/redo or the dirty diff.
	const [sharedEditRequest, setSharedEditRequest] = useState<string | null>(null);
	const [arrangementNatural, setArrangementNatural] = useState<ReadonlyMap<string, Rect>>(
		() => new Map()
	);
	const [arrangementOpen, setArrangementOpen] = useState(false);
	const [navSection, setNavSection] = useState<SectionId>('layouts');
	// The left column shows what is on the monitor, or (while adding) the widget catalog.
	const [adding, setAdding] = useState(false);
	// The top-bar overflow (≡) menu: quick global access to the otherwise section-buried actions.
	const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
	// id → plugin name for the Sensors browser's "from X" badges. Built only while that section is
	// open (and rebuilt on entry, so a plugin connected/refreshed since launch gets badged); system
	// sensors map to none.
	const pluginSensorNameMap = useMemo(
		() => (navSection === 'sensors' ? pluginSensorNames() : new Map<string, string>()),
		[navSection]
	);
	// Which sensors stay sampled after the studio closes — and why. Walk THIS monitor's layout for each
	// widget's sensor demand (bound + formula refs); the per-sensor verdict (referenced → active &
	// names the widgets, cheap → always-on, else stops on close) feeds the Sensors list's status dots.
	const sensorRefs = useMemo(
		() =>
			collectSensorRefs(
				navSection === 'sensors' ? [{ key: myMonitor, layout: monitor }] : [],
				library
			),
		[navSection, myMonitor, monitor, library]
	);
	const sensorActivityFor = useCallback(
		(id: string) => sensorActivity(id, sensorRefs.get(id)),
		[sensorRefs]
	);
	// Plugins section: which plugin's detail/settings pane is showing (transient UI).
	const [selectedPluginId, setSelectedPluginId] = useState<string | null>(null);
	// Settings section: which subsection the side list has open, and the app version for About.
	const [settingsTab, setSettingsTab] = useState<SettingsTab>('display');
	const [appVersion, setAppVersion] = useState<string | null>(null);
	useEffect(() => {
		if (!studio) return; // the About pane is studio-only
		getVersion()
			.then(setAppVersion)
			.catch(() => undefined);
	}, [studio]);

	const {
		dismissLayoutBackup,
		dirty,
		overlayDirty,
		savedFlash,
		layoutBackup,
		layoutReadFailed,
		retryLayout,
		externalChange,
		reloadLayout,
		commitSave,
		cancelEdits,
		revertOverlayEdits,
		switchMonitor,
		reloadExternal,
		keepMine,
		flushPreviewWrite,
		onForeignLayoutChangeRef,
		monitorRef,
		myMonitorRef
	} = useLayoutSession({
		state,
		myMonitor,
		setMyMonitor,
		dispatch,
		stateThemeRef,
		adoptTheme,
		applyTheme,
		onMonitorSwitch: () => setMenu(null)
	});

	// The work area this overlay lays its flow tree into (logical px). Set on mount + resize.
	const [workArea, setWorkArea] = useState<Rect>({ x: 0, y: 0, w: 0, h: 0 });

	// The editor stage + zoom-to-fit.
	const { ref: canvasRef, stageW, stageH } = useStageSize();

	// The selected monitor's logical size (the world dimensions); falls back until loaded.
	const monSel = useMemo(
		() => monitorOptions.find((o) => o.key === myMonitor),
		[monitorOptions, myMonitor]
	);
	const monSize = useMemo(
		() => (monSel ? { w: monSel.w, h: monSel.h } : { w: 1920, h: 1080 }),
		[monSel]
	);
	const monName = monSel?.friendly || monSel?.name || '';

	// While designing a widget def, the stage is sized to the DEF (a widget-sized design canvas),
	// not the monitor — so the Widget designer is its own canvas in the window, not the monitor
	// overlay. Everything else (solve, world, zoom-to-fit) keys off `stageSize`.
	const editingDef = useMemo(
		() =>
			previewDef ??
			(editingDefId && library ? (library.defs.find((d) => d.id === editingDefId) ?? null) : null),
		[previewDef, editingDefId, library]
	);
	const designing = studio && editingDef != null;
	// A read-only template preview reuses the design canvas but locks editing (no Inspector/Outline,
	// no widget drag/menu/keyboard) until the user clones it into the library.
	const previewing = studio && previewDef != null;
	// --- conditional containers (show/hide a subtree at runtime) ---
	// Apply conditions only on the PASSIVE render (not while editing/previewing, and never in the
	// studio — there you must still see+edit hidden content). The set of hidden container ids drives
	// visibility:hidden in FlowNode; it recomputes as the referenced sensors / open-window list change.
	const conditionsActive = !editMode && !previewing;
	const conditions = useMemo(() => collectMonitorConditions(monitor, library), [monitor, library]);
	const hiddenIds = useConditionHidden(hub, conditions, conditionsActive);
	// Feed the open-window list (for appOpen conditions) only when it's actually needed.
	const hasAppOpenCondition = useMemo(
		() => conditions.some((c) => c.condition.kind === 'appOpen'),
		[conditions]
	);
	useEffect(() => {
		if (!conditionsActive || !hasAppOpenCondition) return;
		return startWindowSource(hub);
	}, [conditionsActive, hasAppOpenCondition, hub]);
	// Unsaved edits to the def open in the designer (its scoped tree vs the baseline captured on entry).
	// Drives the "save before leaving the designer?" prompt when a nav-rail icon is clicked mid-edit.
	const defDirty = editingDefId != null && defEditBaseline != null && monitor !== defEditBaseline;
	const stageSize = editingDef ? editingDef.size : monSize;

	// Control remaps (controls.json): overrides state + ref for the dispatch hooks (keyboard/pointer/
	// wheel read the ref synchronously), load/save helpers. setOverride/resetOverride/resetAll feed the
	// Settings → Controls panel (Phase 5); reloadControls is wired into useStudioInit (startup + watcher).
	const controls = useControls();
	const { overrides, overridesRef, reloadControls } = controls;

	const { panX, panY, zoom, setPan, fit, fitRect } = useZoomFit({
		studio,
		// Re-fit when entering/leaving design mode (the key folds in the design context + size).
		myMonitor: designing ? `def:${editingDefId}` : myMonitor,
		monSize: stageSize,
		stageW,
		stageH,
		canvasRef,
		coveredTop: editingDef ? 48 : 0, // the def-banner
		overrides: () => overridesRef.current
	});

	const worldStyle = (
		studio
			? {
					'--zoom': zoom,
					width: `${stageSize.w}px`,
					height: `${stageSize.h}px`,
					transform: `translate(${panX}px,${panY}px) scale(${zoom})`
				}
			: {}
	) as React.CSSProperties;

	// Studio lays out into the stage box — the monitor work area normally, the def's size while
	// designing a widget (so its flow tree solves at the widget's own dimensions). Done during render
	// (store-previous pattern) rather than in a layout effect, so workArea tracks a monitor<->def swap
	// in the SAME render pass (no one-frame mis-solve flash, and no post-commit setState cascade).
	const [prevStageSize, setPrevStageSize] = useState<{ w: number; h: number } | null>(null);
	if (studio && (prevStageSize?.w !== stageSize.w || prevStageSize?.h !== stageSize.h)) {
		setPrevStageSize({ w: stageSize.w, h: stageSize.h });
		setWorkArea({ x: 0, y: 0, w: stageSize.w, h: stageSize.h });
	}

	const updateWorkArea = useCallback(async () => {
		if (studio) return; // the effect above owns the studio work area
		const wa = await monitorWorkArea();
		setWorkArea(wa ?? { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight });
	}, [studio]);

	const worldRef = useRef<HTMLDivElement | null>(null);
	// `monitor` is deliberately NOT a dep: tree edits reach the hook as DOM mutations (see the hook).
	const { measured: measuredDom, measuredRef } = useMeasuredRects({
		worldRef,
		zoom: studio ? zoom : 1,
		deps: [workArea]
	});

	// --- derived layout (CSS-native; the solver is no longer used) ---
	// The browser lays out the flow tree AND floating GROUPS (FlowNode), and every rect is read back
	// by measuring the DOM (measuredDom). The only non-measured rects are floating PRIMITIVES, which
	// sit absolutely at their own stored rect. combinedSolved unions them into the single Solved-map
	// shape every consumer (renderables / containers / grid / drag / snap / click-through / float)
	// already reads — keyed exactly as the old solver keyed it.
	const floatingGroupBox = useCallback(
		(lf: Leaf): Rect => {
			const g = lf.unit as Group;
			const { size } = resolveGroup(g, library);
			const cfg = g.config ?? {};
			const num = (k: string, d: number) => (typeof cfg[k] === 'number' ? (cfg[k] as number) : d);
			return { x: num('x', 0), y: num('y', 0), w: num('w', size.w), h: num('h', size.h) };
		},
		[library]
	);
	const combinedSolved = useMemo(() => {
		const m = new Map(measuredDom);
		for (const lf of monitor.floating) {
			if (isGroup(lf.unit)) {
				if (!m.has(lf.id)) m.set(lf.id, floatingGroupBox(lf)); // seed box before the first measure
			} else {
				m.set(lf.id, { ...(lf.unit as WidgetInstance).rect }); // floating primitive: its stored rect
			}
		}
		return m;
	}, [measuredDom, monitor.floating, floatingGroupBox]);
	const openArrangement = useCallback(() => {
		const ids = selectedIds.length ? selectedIds : selectedId ? [selectedId] : [];
		setArrangementNatural(measureContent(monitor, ids, combinedSolved));
		setArrangementOpen(true);
	}, [monitor, selectedIds, selectedId, combinedSolved]);
	// Selecting something always lands on the canvas with its properties beside it.
	const showProperties = useCallback(() => {
		if (!designing) setNavSection('layouts');
	}, [designing]);
	const handleOp = useCallback(
		(op: LayoutOp) => {
			if (op.op === 'editDef' && studio) {
				setSharedEditRequest(op.defId);
				return;
			}
			if (op.op === 'select' && studio) {
				showProperties();
			}
			dispatchOp(op, {
				solved: combinedSolved,
				bounds: workArea.w > 0 && workArea.h > 0 ? workArea : { x: 0, y: 0, w: 1920, h: 1080 }
			});
		},
		[dispatchOp, combinedSolved, workArea, studio, showProperties]
	);
	// The sticky add target (the container the last palette add went into): its node, for the chip in
	// the stage subbar ("Adding into row · ✕") and for the Inspector's palette heading.
	const addTargetNode = useMemo(
		() => (addTarget ? findNode(monitor.root, addTarget) : null),
		[addTarget, monitor.root]
	);
	const addTargetContainer = addTargetNode && isContainer(addTargetNode) ? addTargetNode : null;
	// Friendly name for the Inspector's palette heading / chip ("Adding into: row").
	const addTargetLabel = addTargetContainer
		? addTargetContainer.id === monitor.root.id
			? 'the layout'
			: addTargetContainer.kind === 'col'
				? 'column'
				: addTargetContainer.kind
		: undefined;
	const clearAddTarget = useCallback(
		() => dispatch({ type: 'patch', patch: { addTarget: null } }),
		[dispatch]
	);
	const setAddTarget = useCallback(
		(id: string) => dispatch({ type: 'patch', patch: { addTarget: id } }),
		[dispatch]
	);
	// The selected FLOATING widgets (multi-select align / distribute act on these only).
	const floatingSelectedIds = useMemo(
		() => selectedIds.filter((id) => monitor.floating.some((l) => l.id === id)),
		[selectedIds, monitor.floating]
	);
	const renderables = useMemo(
		() => collectRenderables(monitor, combinedSolved, library),
		[monitor, combinedSolved, library]
	);
	const containerRects = useMemo(
		() => (studio ? collectContainerRects(monitor, combinedSolved) : []),
		[studio, monitor, combinedSolved]
	);
	const gridPlaceholders = useMemo(
		() => (studio ? collectGridPlaceholders(monitor, combinedSolved) : []),
		[studio, monitor, combinedSolved]
	);
	// Draggable boundaries between adjacent fr children of a row/col (custom proportions + snap).
	const splitters = useMemo(
		() => (studio ? collectSplitters(monitor, combinedSolved) : []),
		[studio, monitor, combinedSolved]
	);
	// Splitter drag/keyboard/reset: live resize between adjacent fr children (or grid tracks),
	// committed on release — canvas/useSplitters.
	const { onSplitDown, onSplitMove, onSplitUp, onSplitReset, onSplitKey } = useSplitters({
		zoom,
		commitOp,
		mutateNoSave
	});
	// Look up a flow primitive's renderable (for selectId / group + def hooks) when FlowNode hands us
	// a leaf by its namespaced id.
	const renderablesById = useMemo(() => new Map(renderables.map((r) => [r.id, r])), [renderables]);
	// Overlay rendering prefs (taskbar awareness + z-order layer). Set from studio Settings, read on
	// the overlay (synced cross-window via the 'storage' event).
	const [overlayPrefs, setOverlayPrefs] = useOverlayPrefs();
	// Instance ids (`gauge-3f2a…`) in labels are a developer affordance (Settings → Developer mode).
	const showIds = overlayPrefs.developerMode ?? false;
	// Freshest prefs for the stable syncRects callback (which reads them without re-subscribing).
	// Mirrored in the commit effect S1 below (not during render).
	const overlayPrefsRef = useRef(overlayPrefs);
	// Windowed-debug mode paints an opaque background (styles.css) so the otherwise see-through overlay
	// surface reads as a normal window. The actual window flags are applied by the presentation effect
	// (below, once editMode/syncRects are in scope). The studio never participates.
	useEffect(() => {
		if (studio) return;
		const el = document.documentElement;
		el.classList.toggle('overlay-windowed', overlayPrefs.debugWindowed);
		return () => el.classList.remove('overlay-windowed');
	}, [studio, overlayPrefs.debugWindowed]);
	// Memory trail: persist this window's diagnostics to the rotating log file every interval so an
	// unattended (e.g. overnight) leak's climb survives a crash for post-mortem. Gated on windowed-debug
	// mode — off in normal runs so they stay quiet. (NB: it logs the JS heap, so it can't see a native
	// WebView2/compositor leak; cross-check the renderer's RSS in Task Manager for those.)
	useEffect(() => {
		if (!overlayPrefs.debugWindowed) return;
		return startMemoryTrail(() => hub);
	}, [hub, overlayPrefs.debugWindowed]);
	// The studio listens for each overlay's last layer-apply result (broadcast by applyOverlayLayer)
	// so Settings can show whether the wallpaper/below mode actually took on the overlay.
	const [layerStatus, setLayerStatus] = useState<string>('');
	useEffect(() => {
		if (!studio) return;
		const un = listen<{ layer: string; ok: boolean; detail: string; label: string }>(
			EVENTS.overlayLayerStatus,
			(e) => {
				const { layer, ok, detail, label } = e.payload;
				setLayerStatus(`${label}: ${layer} — ${ok ? 'ok' : 'FAILED'} (${detail})`);
			}
		);
		return () => {
			un.then((f) => f()).catch(() => undefined);
		};
	}, [studio]);
	const tokenCss = useMemo(
		() => (Object.keys(tokenOverrides).length ? tokensToCss(tokenOverrides) : ''),
		[tokenOverrides]
	);
	// The selected theme with the simple options (font, colors, style) applied.
	const composedTheme = useMemo(
		() => composeTheme(selectedTheme, selectedTheme ? themeCss : DEFAULT_THEME_CSS, tokenOverrides),
		[selectedTheme, themeCss, tokenOverrides]
	);
	const shader = useMemo(
		() => shaderOf(`${composedTheme}\n${tokenCss}`),
		[composedTheme, tokenCss]
	);
	const effect = useMemo(
		() => readEffect(`${composedTheme}\n${tokenCss}`),
		[composedTheme, tokenCss]
	);
	const styleCss = useMemo(
		() =>
			assembleStyles({
				// Inject the DEFAULT_TOKENS :root base so the token vocabulary is the real runtime source
				// of truth — meters resolve bare var(--np-*) to a defined value, and the theme + overrides
				// (appended after) still win via the cascade.
				// The token overrides go separately so a broken theme (dropped) can't take them with it.
				themeCss: composedTheme,
				tokenCss,
				library,
				monitor,
				includeDefaults: true,
				// Widget/def CSS that would escape its scope wrapper (unbalanced braces) is dropped by
				// assembleStyles; say so, or a sack's CSS silently does nothing.
				onRejectCss: (sel, reason) => console.warn(`[style] dropped css for ${sel}: ${reason}`)
			}),
		[composedTheme, tokenCss, library, monitor]
	);

	// Load every font family named ANYWHERE in the assembled stylesheet — the font tokens AND any
	// font-family set by raw theme/def/instance CSS — so a themed font actually @font-faces instead of
	// silently rendering as a fallback. Scans the same string that gets injected; ensureFont is
	// idempotent, so re-scanning on each change is cheap.
	useEffect(() => {
		for (const family of extractFontFamilies(styleCss)) ensureFont(family);
	}, [styleCss]);

	// --- background (wallpaper) layer ---------------------------------------------------------------
	// The spec lives on the monitor; the asset-URL cache, file list and patch helpers live in
	// canvas/useBackground. The overlay only shows a background when it sits BELOW windows (a
	// full-bleed in top-overlay mode would cover the user's apps); the studio always previews it.
	const { bg, resolveWallpaper, wallpaperFiles, refreshWallpapers, patchBg, setBgKind, clearBg } =
		useBackground({ studio, navSection, monitor, handleOp });
	// Wallpaper auto-theme (issue #15) — shared by the Background panel + the Themes section's token
	// overrides. Applies the derived map above any active theme via the setTokens op.
	const autoTheme = useAutoTheme({
		bg,
		resolveWallpaper,
		applyTokens: (tokens) => handleOp({ op: 'setTokens', tokens })
	});
	const onTop = overlayPrefs.overlayLayer === 'top';
	const showBackground = studio || !onTop;

	// --- GPU themes: the limits from Settings, and what a theme's own effect falls on ---------------
	const { gpuFps, gpuScale } = overlayPrefs;
	const [effectDraft, setEffectDraft] = useState<Effect | null>(null);
	useEffect(() => {
		if (!themeEditorOpen) setEffectDraft(null);
	}, [themeEditorOpen]);
	const drawnEffect = effectDraft ?? effect;
	const desktop = useDesktopPicture(showBackground && (!!drawnEffect || themeEditorOpen));
	const picture = useMemo(
		() => pictureFor(bg, resolveWallpaper, desktop),
		[bg, resolveWallpaper, desktop]
	);
	const gpu = useMemo((): GpuView | null => {
		const limits = { fps: gpuFps, scale: gpuScale };
		// Like the background, an effect would cover the user's apps when the widgets are on top.
		if (drawnEffect)
			return showBackground ? { kind: 'custom', effect: drawnEffect, limits, picture } : null;
		return shader && shader !== 'custom' ? { kind: shader, limits } : null;
	}, [drawnEffect, gpuFps, gpuScale, picture, shader, showBackground]);
	const tryEffect = async (candidate: Effect) => {
		const { w, h } = monSize;
		const module = await import('./shader/tryEffect');
		return module.tryEffect(
			candidate,
			drawSize(w, h, window.devicePixelRatio, effectScale(gpuScale, candidate.still)),
			w,
			picture ?? null
		);
	};

	// --- selection-derived state ---
	const selectedNode = useMemo(
		() => (selectedId ? lookup(selectedId, monitor) : null),
		[selectedId, monitor]
	);
	const selectedContainer = selectedNode && isContainer(selectedNode) ? selectedNode : null;
	// The selected container's solved box (plain id — flow-tree containers aren't group-namespaced),
	// so the Inspector can cap pad/gap to it (guardrail against collapsing the content out of view).
	const selectedContainerBox = selectedContainer
		? (combinedSolved.get(selectedContainer.id) ?? null)
		: null;
	const isGridCell = !!(
		selectedContainer && findParent(monitor.root, selectedContainer.id)?.kind === 'grid'
	);
	const selectedWidget =
		selectedNode && isLeaf(selectedNode) && !isGroup(selectedNode.unit)
			? (selectedNode.unit as WidgetInstance)
			: null;
	// The selected leaf's main-axis basis (fr = stretch, else fixed) — the leaf wrapper holds it,
	// not the unit, so the Inspector receives it separately to drive the widget's grow toggle.
	const selectedLeafBasis = selectedNode && isLeaf(selectedNode) ? selectedNode.basis : undefined;
	// The selected leaf's placement within its box (halign/valign), surfaced like basis so the
	// Inspector can offer per-widget left/center/right + top/middle/bottom alignment.
	const selectedLeafHalign = selectedNode && isLeaf(selectedNode) ? selectedNode.halign : undefined;
	const selectedLeafValign = selectedNode && isLeaf(selectedNode) ? selectedNode.valign : undefined;
	const selectedGroup =
		selectedNode && isLeaf(selectedNode) && isGroup(selectedNode.unit)
			? (selectedNode.unit as Group)
			: null;
	const selectedDef = useMemo((): WidgetDef | null => {
		const dId = selectedGroup?.def;
		if (!dId || !library) return null;
		return library.defs.find((d) => d.id === dId) ?? null;
	}, [selectedGroup, library]);

	// Manual-save baseline diff (item 2): the selected node as it was at the last save.
	const baseNode = useMemo(
		() =>
			studio && savedBaseline && selectedId ? lookup(selectedId, savedBaseline.monitor) : null,
		[studio, savedBaseline, selectedId]
	);
	const baseWidget =
		baseNode && isLeaf(baseNode) && !isGroup(baseNode.unit)
			? (baseNode.unit as WidgetInstance)
			: null;
	const baseContainer = baseNode && isContainer(baseNode) ? baseNode : null;
	const baseGroup =
		baseNode && isLeaf(baseNode) && isGroup(baseNode.unit) ? (baseNode.unit as Group) : null;
	const nodeIsNew = !!(studio && savedBaseline && selectedId && selectedNode && !baseNode);

	const editingDefName = previewDef
		? previewDef.name
		: editingDefId && library
			? (library.defs.find((d) => d.id === editingDefId)?.name ?? editingDefId)
			: '';
	const usage = useDefinitionUsage(
		studio ? (sharedEditRequest ?? editingDefId ?? selectedDef?.id ?? null) : null,
		myMonitor,
		desktopMonitor(state),
		editedLibrary(state),
		state.pendingExtras
	);

	const placement = useMemo<'flow' | 'floating' | null>(() => {
		if (selectedId === null) return null;
		if (monitor.floating.some((l) => l.id === selectedId)) return 'floating';
		if (findNode(monitor.root, selectedId)) return 'flow';
		return null;
	}, [selectedId, monitor]);

	// Source catalog entries (with friendly label/unit) for the selected widget's sensor dropdown.
	const sensorEntries = useMemo(
		() => (selectedWidget ? sourceCatalogEntries() : []),
		[selectedWidget]
	);
	const sensors = useMemo(
		() =>
			sensorCatalog(selectedWidget ? [...hub.sensorIds(), ...sensorEntries.map((e) => e.id)] : []),
		[selectedWidget, hub, sensorEntries]
	);
	// id → display metadata, so the Inspector's sensor typeahead shows "Kitchen Light" not ha.light.kitchen.
	const sensorMeta = useMemo(() => {
		const m: Record<string, { label?: string; unit?: string }> = {};
		for (const e of sensorEntries)
			if (e.label || e.unit) m[e.id] = { label: e.label, unit: e.unit };
		return m;
	}, [sensorEntries]);
	const configFields = useMemo(
		() => (selectedWidget ? (getMeta(selectedWidget.type)?.configFields ?? []) : []),
		[selectedWidget]
	);
	// Audio output devices for the spectrum widget's device picker (studio only — the inspector lives
	// there). Fetched once; an empty list just falls back to the "system default" option.
	const [audioOutputs, setAudioOutputs] = useState<{ id: string; name: string }[]>([]);
	useEffect(() => {
		if (!studio) return;
		invoke<{ id: string; name: string }[]>(COMMANDS.listAudioOutputs)
			.then(setAudioOutputs)
			.catch(() => undefined);
	}, [studio]);

	// Microphones for the transcribe widget's input picker (studio only). Labels need a prior mic
	// permission; until then they fall back to a short id (still selectable by deviceId).
	const [microphones, setMicrophones] = useState<{ id: string; name: string }[]>([]);
	useEffect(() => {
		if (!studio) return;
		listMicrophones()
			.then(setMicrophones)
			.catch(() => undefined);
	}, [studio]);

	// Monitors for the monitor-switch widget's monitor picker (studio only). Friendly EDID names where
	// known, falling back to the GDI device tag. The picked VALUE is the monitor's stable identity key
	// (falling back to the GDI name only when none is known): Windows re-numbers \\.\DISPLAYn across
	// re-enumerations, and the backend accepts either form. Empty list leaves the "Primary" option.
	const [displayNames, setDisplayNames] = useState<{ id: string; name: string }[]>([]);
	useEffect(() => {
		if (!studio) return;
		invoke<{ gdi: string; friendly: string; stable?: string }[]>(COMMANDS.listDisplayNames)
			.then((list) =>
				setDisplayNames(list.map((d) => ({ id: d.stable || d.gdi, name: d.friendly || d.gdi })))
			)
			.catch(() => undefined);
	}, [studio]);

	// Dev / extra-instance flag — drives the "dev" badge in the studio title bar (main.rs); lets you
	// tell a --multi / debug instance apart from the installed release at a glance.
	const [devInstance, setDevInstance] = useState(false);
	useEffect(() => {
		if (!studio) return;
		invoke<boolean>(COMMANDS.isDevInstance)
			.then((v) => setDevInstance(Boolean(v)))
			.catch(() => undefined);
	}, [studio]);

	const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

	// --- multi-selection (2+ widgets) → the common-properties details pane ---
	const multiSelected = selectedIds.length > 1;
	const multiNodes = useMemo(
		() =>
			multiSelected
				? selectedIds
						.map((id) => lookup(id, monitor))
						.filter((n): n is NonNullable<typeof n> => n != null)
				: [],
		[multiSelected, selectedIds, monitor]
	);
	const multiItems = useMemo(
		() =>
			disambiguate(
				multiNodes.map((n) => ({
					id: n.id,
					label: isContainer(n)
						? `${n.kind}`
						: isGroup(n.unit)
							? `group ${n.unit.name ?? ''}`.trim()
							: (n.unit as WidgetInstance).type
				})),
				showIds
			),
		[multiNodes, showIds]
	);
	const multiWidgets = useMemo(
		() =>
			multiNodes
				.filter((n) => isLeaf(n) && !isGroup(n.unit))
				.map((n) => (n as Leaf).unit as WidgetInstance),
		[multiNodes]
	);
	const multiFields = useMemo(() => commonConfigFields(multiWidgets), [multiWidgets]);
	// Shared sizing only when EVERY selected node is a flow leaf (floating leaves ignore basis).
	const multiBasis = useMemo(() => {
		if (!multiSelected || multiNodes.length === 0) return null;
		const flowLeaves = multiNodes.filter((n) => isLeaf(n) && findNode(monitor.root, n.id));
		if (flowLeaves.length !== multiNodes.length) return null;
		return commonBasisMode(flowLeaves.map((n) => (n as Leaf).basis));
	}, [multiSelected, multiNodes, monitor]);

	const canUndo = undoStack.length > 0;
	const canRedo = redoStack.length > 0;

	// --- interactive rects (passive click-through) ---
	// Click-through catches a click only over a widget's ACTUAL interactive controls (buttons, the
	// seek bar, …), derived by measuring those sub-elements in the rendered DOM — not the widget's
	// whole box. So a now-playing widget whose transport controls are hidden, or the empty letterbox
	// around contain-fit art, passes clicks through to the desktop. A widget that declares NO discrete
	// controls but is marked interactive still catches over its whole box (whole-widget interactivity).
	const interactiveItems = useCallback((): { rect: Rect; interactive?: boolean }[] => {
		const world = worldRef.current;
		const w0 = world?.getBoundingClientRect();
		const z = studio ? zoom : 1;
		const out: { rect: Rect; interactive?: boolean }[] = [];
		for (const r of renderables) {
			if (!(r.instance.interactive || getMeta(r.instance.type)?.interactive)) continue;
			const el = world?.querySelector<HTMLElement>(`[data-w="${r.id}"]`);
			if (!el || !w0) {
				// Pre-measure / not in the DOM → fall back to the widget box.
				out.push({ rect: measuredRef.current?.get(r.id) ?? r.rect, interactive: true });
				continue;
			}
			// A widget inside an unmet conditional container keeps its layout box but is invisible.
			if (el.closest('[data-hidden]')) continue;
			const targets = el.querySelectorAll<HTMLElement>(INTERACTIVE_SELECTOR);
			// A dormant status widget explicitly opts out of the whole-box fallback.
			if (el.querySelector('[data-widget-interactive="none"]')) continue;
			if (targets.length === 0) {
				out.push({
					rect: screenRectToLayout(el.getBoundingClientRect(), w0, z),
					interactive: true
				});
				continue;
			}
			targets.forEach((t) => {
				const b = t.getBoundingClientRect();
				if (b.width >= 1 && b.height >= 1) {
					out.push({ rect: screenRectToLayout(b, w0, z), interactive: true });
				}
			});
		}
		return out;
	}, [renderables, studio, zoom, measuredRef]);
	// Latest values for callbacks that run outside the render (listeners / async).
	const interactiveItemsRef = useRef(interactiveItems);
	const editModeRef = useRef(editMode);
	// Sync effect S1: keep the refs the passive-overlay syncRects path reads current. Declared ABOVE
	// the effects that call syncRects (measured-rects + presentation) so those see the latest values
	// on every commit — these are the only refs read synchronously inside an effect body.
	useEffect(() => {
		overlayPrefsRef.current = overlayPrefs;
		interactiveItemsRef.current = interactiveItems;
		editModeRef.current = editMode;
	});

	const syncRects = useCallback(() => {
		const p = overlayPrefsRef.current;
		// Send the per-widget interactive rects only when the window is a passive overlay (the primary
		// `main` one included); when the WHOLE window is interactive (edit mode or windowed-debug) clear
		// them. The studio is always whole-window interactive too.
		const whole =
			studio ||
			isWholeWindowInteractive({
				windowed: p.debugWindowed,
				layer: p.overlayLayer,
				editMode: editModeRef.current
			});
		syncInteractiveRects(interactiveItemsRef.current(), whole).catch((err) =>
			console.warn('set_interactive_rects failed', err)
		);
	}, [studio]);

	// Overlay (CSS layout): the interactive rects come from the measured DOM, so re-sync whenever the
	// measured map changes (not just on save). Gated on a non-empty map so the first paint doesn't
	// blank the rects before measurement lands.
	useEffect(() => {
		if (!studio && measuredDom.size > 0) syncRects();
	}, [studio, measuredDom, syncRects]);
	// The rects also go stale WITHOUT any slot moving: a theme can reveal/hide a widget's controls
	// (display:none → the seek bar / transport buttons appear), and a now-playing session becoming
	// seekable flips data-seekable inside the widget — neither changes the measured slot map above.
	// Re-sync (debounced) when the applied theme CSS changes, and from a light MutationObserver on
	// the widgets' subtrees (childList + the class / data-seekable / hidden attributes that gate the
	// INTERACTIVE_SELECTOR matches). Passive overlays only — the studio never sends rects.
	const rectSyncTimer = useRef<number | null>(null);
	const scheduleSyncRects = useCallback(() => {
		if (rectSyncTimer.current) clearTimeout(rectSyncTimer.current);
		rectSyncTimer.current = window.setTimeout(() => {
			rectSyncTimer.current = null;
			syncRects();
		}, 120);
	}, [syncRects]);
	useEffect(() => {
		if (studio) return;
		scheduleSyncRects(); // the theme (or the initial CSS) changed, or a condition hid/showed a container
	}, [studio, themeCss, hiddenIds, scheduleSyncRects]);
	useEffect(() => {
		if (studio) return;
		const world = worldRef.current;
		if (!world) return;
		const mo = new MutationObserver((records) => {
			for (const r of records) {
				const t = r.target;
				const el = t instanceof Element ? t : t.parentElement;
				if (el?.closest('[data-w]')) {
					scheduleSyncRects();
					return;
				}
			}
		});
		mo.observe(world, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ['class', 'data-seekable', 'hidden']
		});
		return () => {
			mo.disconnect();
			if (rectSyncTimer.current) clearTimeout(rectSyncTimer.current);
		};
	}, [studio, scheduleSyncRects]);

	// --- third-party plugin packages ---
	// Discover + apply the enabled ones once per window (both roles — an overlay needs an enabled
	// package's theme CSS for its instantiated widgets too), and re-scan when the Plugins section
	// opens so a freshly dropped folder shows up without a restart.
	useEffect(() => {
		void initPackages(hub);
	}, [hub]);
	useEffect(() => {
		if (studio && navSection === 'plugins') void refreshPackages();
	}, [studio, navSection]);

	// --- syncPrimaryOverlays (primary main window only) ---
	// monitorRef is mirrored in the commit effect S3; reloadLayout also writes it imperatively during
	// init so the first syncPrimaryOverlays sees the freshly-loaded monitor.

	// Hand every plugin's `studio` capability the editor surface (StudioApi) so a plugin (e.g. the
	// AI Provider's layout assistant) can read the live monitor and apply model-proposed ops as one
	// undo step (mirrors setSolvedForFloat). Studio role only. Registered ONCE: the api reads the
	// live monitor through monitorRef (mirrored every commit), so the hooks no longer tear down and
	// re-register on every monitor change (each one is a plugin-side subscription). The result is
	// computed PURELY from the current monitor before committing, so it never depends on the reducer
	// running synchronously; a throwing hook is logged and skipped, never fatal.
	useEffect(() => {
		if (!studio) return;
		const api: StudioApi = {
			monitor: () => monitorRef.current,
			apply: (ops) => {
				// Mirrors applyAgentStudio: a template preview is read-only, and the ref is advanced
				// eagerly so a second apply before React commits builds on this result, not a stale tree.
				if (previewingRef.current)
					return {
						applied: 0,
						addedIds: [],
						errors: ['The studio is previewing a template; exit the preview before editing.']
					};
				const r = applyAssistantOps(
					monitorRef.current,
					ops,
					(type) => `${type}-${editHelpers.rand()}`
				);
				if (r.applied) {
					monitorRef.current = r.monitor;
					commitOp((s) => ({
						monitor: r.monitor,
						selectedId: r.addedIds.length ? r.addedIds[r.addedIds.length - 1] : s.selectedId
					}));
				}
				return { applied: r.applied, addedIds: r.addedIds, errors: r.errors };
			}
		};
		const cleanups: (() => void)[] = [];
		for (const p of pluginList) {
			if (!p.studio) continue;
			try {
				const cleanup = p.studio(api);
				if (cleanup) cleanups.push(cleanup);
			} catch (err) {
				console.warn(`plugin "${p.id}" studio hook failed`, err);
			}
		}
		return () => cleanups.forEach((c) => c());
	}, [studio, commitOp, pluginList, monitorRef]);
	const syncPrimaryOverlays = useCallback(async () => {
		await reconcileOverlays();
		await setMainWindowVisible(monitorHasWidgets(monitorRef.current));
	}, [monitorRef]);
	const measureAgentStudio = useCallback(
		(current: StudioSnapshot): StudioVerification => {
			const world = worldRef.current;
			const measurements: Record<string, StudioMeasurement> = {};
			if (world && document.visibilityState !== 'hidden') {
				const origin = world.getBoundingClientRect();
				world.querySelectorAll<HTMLElement>('[data-id], [data-w]').forEach((element) => {
					const id = (element.dataset.id ?? element.dataset.w)!;
					const style = getComputedStyle(element);
					const error = element.querySelector<HTMLElement>('.widget-error');
					measurements[id] = {
						rect: screenRectToLayout(element.getBoundingClientRect(), origin, zoom),
						hidden: style.display === 'none' || style.visibility === 'hidden',
						overflow: contentOverflows(element),
						...(error ? { error: error.title || 'Widget failed to render' } : {})
					};
				});
			}
			return verifyStudioLayout(
				current.monitor,
				library,
				document.visibilityState === 'hidden' ? { ...workArea, w: 0 } : workArea,
				measurements,
				widgetTypes.map((item) => item.type)
			);
		},
		[library, workArea, widgetTypes, zoom]
	);
	const measureRef = useRef(measureAgentStudio);
	useEffect(() => {
		measureRef.current = measureAgentStudio;
	});
	// What MCP can do here. Filled in below, once every action it uses exists.
	const agentStudio = useRef<StudioActions | null>(null);
	useEffect(() => {
		if (!studio) return;
		let disposed = false;
		let unlisten: (() => void) | undefined;
		// Every call goes through the ref, so a request that outlives a render sees the current editor.
		const live = new Proxy({} as StudioActions, {
			get: (_, key: keyof StudioActions) => agentStudio.current![key]
		});
		const controller = createMcpStudioController(mcpStudioPorts, createStudioTools(live));
		void listenMcpStudio((request) => {
			void controller.handle(request).catch((error) => console.warn('MCP reply failed', error));
		})
			.then((cleanup) => {
				if (disposed) cleanup();
				else unlisten = cleanup;
			})
			.catch((error) => console.warn('MCP listener failed', error));
		return () => {
			disposed = true;
			controller.dispose();
			unlisten?.();
		};
	}, [studio]);

	// Warm studio panels opportunistically. Each pane also owns its loading boundary: a cold or slow
	// chunk must never hide the title bar, navigation, or sibling panes.
	// The passive overlay stays lean and loads editor panels only when edit mode is entered.
	useEffect(() => {
		if (!studio) return;
		void Promise.all([
			import('./Inspector'),
			import('./Outline'),
			import('./WidgetCatalog'),
			import('../studio/pages/ThemesPage'),
			import('../studio/pages/SensorsPage'),
			import('../studio/pages/SavedSharedPage'),
			import('./StudioSettingsPanel'),
			import('./BackgroundPanel'),
			import('./PluginsPanel'),
			import('./DesignerListPanel'),
			import('./MultiInspector')
		]).catch(() => undefined);
	}, [studio]);

	// --- init (mount effect, non-idempotent) ---
	// The current presentation input (mirrored by the presentation effect below) so the refit driver
	// (useStudioInit) can re-apply the CURRENT presentation after a geometry-only fit.
	const presentationRef = useRef<PresentationInput | null>(null);
	const reapplyPresentation = useCallback(async () => {
		const input = presentationRef.current;
		if (!input) return; // studio, or not mounted yet
		await applyOverlayPresentation(overlayPresentation(input), input.layer);
	}, []);

	useStudioInit({
		studio,
		windowLabel: currentWindowLabel(),
		hub,
		updateWorkArea,
		reloadLayout,
		retryLayout,
		reloadControls,
		editMode: () => editModeRef.current,
		syncRects,
		syncPrimaryOverlays,
		applyTheme,
		setThemeList,
		setEdit: (v) => setEdit(v),
		setEditModeImmediate: () => {
			// studio: editMode=true with no click-through round-trip. Set the ref too so the
			// layout_changed guard (always-edit studio skips auto-reload) sees it without a render lag.
			editModeRef.current = true;
			setEditMode(true);
		},
		setMonitorOptions,
		flushPreviewWrite: () => flushPreviewWrite(),
		onForeignLayoutChange: () => onForeignLayoutChangeRef.current(),
		reapplyPresentation
	});

	// resize → updateWorkArea (svelte:window on:resize).
	useEffect(() => {
		const onResize = () => updateWorkArea();
		window.addEventListener('resize', onResize);
		return () => window.removeEventListener('resize', onResize);
	}, [updateWorkArea]);

	// --- setEdit ---
	const setEdit = useCallback(
		(value: boolean) => {
			const rebaseline = rebaselineOnEditToggle({
				studio,
				wasEditing: editModeRef.current,
				editing: value
			});
			setEditMode(value);
			editModeRef.current = value;
			// An overlay ENTERING edit mode anchors its baseline + undo history here, so "Revert" restores
			// the layout as of this entry — not app start, which would discard an earlier session's
			// auto-saved edits (see overlayEditBaseline.ts).
			if (rebaseline) {
				dispatch({ type: 'resetHistory' });
				dispatch({ type: 'setBaseline' });
			}
			// Whole-window click-through + decorations follow `editMode` via the presentation effect below;
			// refresh the per-widget interactive rects now using the new mode.
			syncRects();
		},
		[studio, dispatch, syncRects]
	);

	// Overlay presentation: decorations / taskbar / z-order / whole-window click-through, derived in ONE
	// place (overlayPresentation) from the chosen layer, the windowed-debug pref, and the edit state, and
	// re-applied whenever any of them change (incl. on mount, which establishes passive vs. interactive —
	// so every overlay, `main` included, starts click-through). The studio never
	// participates. This supersedes the old per-window setClickThrough(true) at init.
	useEffect(() => {
		if (studio) return;
		const input: PresentationInput = {
			windowed: overlayPrefs.debugWindowed,
			layer: overlayPrefs.overlayLayer,
			editMode
		};
		presentationRef.current = input;
		void applyOverlayPresentation(overlayPresentation(input), overlayPrefs.overlayLayer);
		syncRects();
	}, [studio, editMode, overlayPrefs.debugWindowed, overlayPrefs.overlayLayer, syncRects]);
	// Overlay activation (WS_EX_NOACTIVATE): clicking a widget never steals focus from the foreground
	// app, except a pressed text entry / edit mode / windowed-debug (useOverlayFocus).
	useOverlayFocus({
		enabled: !studio,
		editMode,
		windowed: overlayPrefs.debugWindowed,
		apply: setOverlayFocusable
	});

	// --- selection helpers ---
	const setSelection = useCallback(
		(ids: string[], primary: string | null) => dispatch({ type: 'setSelectedIds', ids, primary }),
		[dispatch]
	);
	const clearSelection = useCallback(
		() => dispatch({ type: 'setSelectedIds', ids: [], primary: null }),
		[dispatch]
	);

	// translateSelectedFloating: mutate (no save). Returns whether anything changed.
	const translateSelectedFloating = useCallback(
		(dx: number, dy: number): boolean => {
			let changed = false;
			mutateNoSave((s) => {
				const ids = new Set(
					s.selectedIds.length ? s.selectedIds : s.selectedId ? [s.selectedId] : []
				);
				if (!ids.size || (dx === 0 && dy === 0)) return {};
				const floating = s.monitor.floating.map((l) => {
					if (!ids.has(l.id)) return l;
					changed = true;
					if (isGroup(l.unit)) {
						const g = l.unit;
						const gx = typeof g.config?.x === 'number' ? g.config.x : 0;
						const gy = typeof g.config?.y === 'number' ? g.config.y : 0;
						return leaf({ ...g, config: { ...g.config, x: gx + dx, y: gy + dy } });
					}
					const u = l.unit as WidgetInstance;
					return leaf({ ...u, rect: { ...u.rect, x: u.rect.x + dx, y: u.rect.y + dy } });
				});
				if (!changed) return {};
				return { monitor: { ...s.monitor, floating } };
			});
			return changed;
		},
		[mutateNoSave]
	);

	const deleteSelected = useCallback(() => {
		commitOp((s) => {
			const ids = s.selectedIds.length ? s.selectedIds : s.selectedId ? [s.selectedId] : [];
			if (!ids.length) return {};
			let mon = s.monitor;
			for (const id of ids) {
				mon = mon.floating.some((l) => l.id === id)
					? { ...mon, floating: mon.floating.filter((l) => l.id !== id) }
					: { ...mon, root: removeNode(mon.root, id) };
			}
			return { monitor: mon, selectedId: null, selectedIds: [] };
		});
	}, [commitOp]);

	// --- multi-select bulk edits (one commit → one undo step each) ---
	const focusOne = useCallback((id: string) => dispatch({ type: 'select', id }), [dispatch]);
	const patchSelectedConfig = useCallback(
		(key: string, value: unknown) =>
			commitOp((s) => bulkPatchConfig(s, key, value, undefined, readSensor)),
		[commitOp, readSensor]
	);
	const setSelectedBasisAll = useCallback(
		(mode: 'fixed' | 'content' | 'grow') =>
			commitOp((s) =>
				bulkSetBasis(s, mode === 'grow' ? { fr: 1 } : mode === 'content' ? 'content' : undefined)
			),
		[commitOp]
	);

	// --- undo/redo/save (used by keyboard + studio bar) ---
	const undo = useCallback(() => dispatch({ type: 'undo' }), [dispatch]);
	const redo = useCallback(() => dispatch({ type: 'redo' }), [dispatch]);

	// --- sacks (item 10): export the studio's shareable state, import + merge one back ---
	const {
		sackInfos,
		exportName,
		setExportName,
		exportNameError,
		exportSack,
		importSack,
		notice: sackNotice,
		revealSacksDir
	} = useSacks({
		studio,
		navSection,
		editingDefId,
		monitorKey: myMonitor,
		selectedTheme,
		library,
		tokenOverrides,
		commitOp,
		themes: { themeLabel, setThemeList, adoptTheme }
	});

	// --- saved layouts: name the current monitor's arrangement, load it back, delete (named slots) ---
	const {
		layoutNames,
		status: presetStatus,
		saveCurrentLayout,
		loadSavedLayout,
		deleteSavedLayout
	} = useSavedLayouts({
		studio,
		navSection,
		editingDefId,
		monitorRef,
		commitOp
	});

	// Remember the workspace and placement before scoping the canvas to a reusable widget.
	const definitionOrigin = useRef<{ section: SectionId; selectedId: string | null }>({
		section: 'layouts',
		selectedId: null
	});
	useEffect(() => {
		if (!designing) definitionOrigin.current = { section: navSection, selectedId };
	}, [designing, navSection, selectedId]);

	// Settings: remove all widgets on this monitor (undoable; Save to apply).
	const clearMonitor = useCallback(() => {
		if (
			!window.confirm(
				'Remove all widgets on this monitor?\n\nThe desktop overlay changes immediately. Press Ctrl+Z to undo before you open the widget editor or reload the layout.'
			)
		)
			return;
		commitOp(() => ({
			monitor: { root: emptyRoot(), floating: [] },
			selectedId: null,
			selectedIds: []
		}));
	}, [commitOp]);

	// Context-menu state (5d). Declared here — ahead of switchMonitor and the widget/outline/canvas
	// handlers that call setMenu — so setMenu is never referenced before its declaration. `cellIndex`
	// is set only when opened from an empty grid cell → "Add inside" targets that cell. `wx/wy` capture
	// the opening click in WORLD coords (computed in the opening handlers, where DOM reads are legal)
	// so menuStack can hit-test during render without touching a ref/the DOM.
	const [menu, setMenu] = useState<{
		x: number;
		y: number;
		id: string;
		cellIndex?: number;
		wx?: number;
		wy?: number;
	} | null>(null);

	// A sticky choice can point at a monitor that's since been disconnected. Once the live options
	// load, fall back to the primary ('default', always present) so the studio never edits an
	// off-screen monitor or shows a blank picker. Runs once, after the first options arrive.
	const monitorValidated = useRef(false);
	useEffect(() => {
		if (!studio || monitorOptions.length === 0 || monitorValidated.current) return;
		monitorValidated.current = true;
		if (!monitorOptions.some((o) => o.key === myMonitorRef.current)) {
			void switchMonitor(DEFAULT_MONITOR);
		}
	}, [studio, monitorOptions, switchMonitor, myMonitorRef]);

	// --- def editor entry points (studio bar) ---
	// The wrappers (fold-open-def + new/open/clone/preview/rename/delete) live in canvas/useDefEditor;
	// previewing stays mirrored here too for the canvas-level handlers (context menu / drag / keys).
	const previewingRef = useRef(previewing); // mirrored in the commit effect S3
	// The live-state mirror (read by moveNodeToMonitor + the def editor's in-use check, both at event
	// time). Mirrored in the commit effect S3.
	const stateRef = useRef(state);
	const {
		foldOpenDef,
		startNewWidget,
		newFromWidget,
		openExistingDef,
		cloneDefToEdit,
		newFromTemplate,
		previewTemplate,
		clonePreview,
		closePreview,
		renameWidget,
		deleteWidget
	} = useDefEditor({ editingDefId, previewing, stateRef, dispatch, handleOp, myMonitor });
	useEffect(() => {
		if (!studio) return;
		const read = (): StudioSnapshot => ({
			target: previewing
				? `preview:${previewDef?.name}`
				: designing
					? `widget:${library?.defs.find((d) => d.id === editingDefId)?.name}`
					: `monitor:${myMonitorRef.current}`,
			editing: designing && !previewing ? (editingDefId ?? undefined) : undefined,
			editable: !previewing,
			unsaved: dirty,
			area: workArea,
			monitors: monitorOptions.map((o) => ({
				key: o.key,
				label: o.label,
				current: o.key === myMonitorRef.current
			})),
			monitor: monitorRef.current,
			library
		});
		agentStudio.current = {
			read,
			commit(next, expected) {
				const now = read();
				if (
					expected.target !== now.target ||
					expected.monitor !== now.monitor ||
					expected.library !== now.library
				)
					return false;
				monitorRef.current = next.monitor;
				commitOp((s) => ({
					monitor: next.monitor,
					selectedId: next.addedIds[0] ?? s.selectedId
				}));
				return true;
			},
			verify: (expected, signal) =>
				verifyStudioSnapshot(
					expected,
					{
						ready: waitForStudioRender,
						read: () => agentStudio.current!.read(),
						measure: (current) => measureRef.current(current)
					},
					signal
				),
			ready: waitForStudioRender,
			catalog: () => ({
				types: widgetTypes.map((item) => item.type),
				library,
				sensorIds: [...new Set([...hub.sensorIds(), ...sourceCatalogIds()])].sort(),
				readSensor,
				userThemes: themeList,
				docs: async (topic) =>
					topic === 'effects'
						? (await import('../core/effectDocs')).effectGuideMarkdown()
						: topic === 'theming'
							? (await import('../core/themingDocs')).themingReferenceMarkdown()
							: (await import('../core/templatingDocs')).templatingReferenceMarkdown(listMetas())
			}),
			theme: () => ({
				theme: selectedTheme,
				css: themeCss,
				overrides: tokenOverrides,
				userThemes: themeList
			}),
			setTheme,
			setTokens: (tokens) => handleOp({ op: 'setTokens', tokens }),
			saveTheme,
			readTheme: (name) => loadThemeCss(name, true),
			tryEffect,
			effectProblem,
			effectHiddenByLayer: () => onTop,
			openMonitor: switchMonitor,
			openWidget: openExistingDef,
			async newWidget(name, size) {
				if (stateRef.current.library?.defs.some((d) => d.name === name))
					throw new Error(`My widgets already has "${name}". Open it, or choose another name.`);
				startNewWidget();
				await waitForStudioRender();
				const defId =
					stateRef.current.mode.kind === 'definition' ? stateRef.current.mode.defId : null;
				if (!defId) throw new Error('Studio could not start a new widget.');
				handleOp({ op: 'renameDef', defId, name });
				if (size) handleOp({ op: 'setDefSize', defId, ...size });
			},
			closeWidget: foldOpenDef,
			undo() {
				if (canUndo) undo();
				return canUndo;
			},
			redo() {
				if (canRedo) redo();
				return canRedo;
			},
			save: commitSave,
			region(id) {
				holdStills(); // Rust asks where to look right before it takes the picture
				const element = id
					? document.querySelector(
							`.world :is([data-id="${CSS.escape(id)}"], [data-w="${CSS.escape(id)}"])`
						)
					: worldRef.current;
				const box = element?.getBoundingClientRect();
				return box?.width && box.height
					? { x: box.x, y: box.y, w: box.width, h: box.height }
					: null;
			},
			makeId: (type) => `${type}-${editHelpers.rand()}`
		};
	});
	// Leaving edit mode on the desktop must bring the desktop back, not leave one widget's parts on it.
	useEffect(() => {
		if (!studio && !editMode && editingDefId) foldOpenDef();
	}, [studio, editMode, editingDefId, foldOpenDef]);
	const finishWidgetEditing = useCallback(
		(backToLayout = false) => {
			const origin = definitionOrigin.current;
			foldOpenDef();
			setNavSection(backToLayout ? 'layouts' : origin.section);
			if (origin.selectedId) dispatch({ type: 'select', id: origin.selectedId });
		},
		[foldOpenDef, dispatch]
	);

	// Pick a studio section from the nav rail. While a widget def is open the rail used to be a dead
	// modal (clicks no-opped, which reads as broken); instead a click now leaves the designer. An
	// edited def asks first (Done saves it); a read-only/unedited def leaves silently. foldOpenDef does
	// the actual Done (endDefEdit) / discard-preview (endPreview).
	const navToSection = useCallback(
		(id: SectionId) => {
			if (designing) {
				const action = decideDesignerLeave(
					{ previewing, dirty: defDirty, name: editingDefName },
					(m) => window.confirm(m)
				);
				if (action === 'stay') return;
				foldOpenDef();
			}
			setAdding(false);
			setNavSection(id);
		},
		[designing, previewing, defDirty, editingDefName, foldOpenDef]
	);
	// =========================================================================================
	// Drag / drop (WidgetHost callbacks). These are transient — onChange mutates without saving;
	// onCommit/onDrop commit (saveLayout). The drop-indicator / hint / guides are local UI state.
	// =========================================================================================
	// canvas / world coordinate transforms (port LITERALLY).
	const toCanvas = useCallback(
		(x: number, y: number): { x: number; y: number } => {
			const el = canvasRef.current;
			if (!el) return { x, y };
			const r = el.getBoundingClientRect();
			return { x: x - r.left, y: y - r.top };
		},
		[canvasRef]
	);
	const panRef = useRef({ panX, panY, zoom }); // mirrored in the commit effect S3
	const toWorld = useCallback(
		(x: number, y: number): { x: number; y: number } => {
			const el = canvasRef.current;
			if (!el) return { x, y };
			const r = el.getBoundingClientRect();
			const p = panRef.current;
			return { x: (x - r.left - p.panX) / p.zoom, y: (y - r.top - p.panY) / p.zoom };
		},
		[canvasRef]
	);

	// Latest live values for the drag math (read synchronously — no stale closure).
	// The combined (measured-flow + solver-floating) map drives drag/drop/hit-test, so targeting
	// aligns with what the browser actually laid out.
	// All mirrored in the commit effect S3 (read only from drag/keyboard/menu event handlers).
	const solvedRef = useRef(combinedSolved);
	const renderablesRef = useRef(renderables);
	const monitorForDragRef = useRef(monitor);
	const selectedIdsRef = useRef(selectedIds);

	const {
		guideXs,
		guideYs,
		line: dropLine,
		area: dropArea,
		hint: dragHint,
		onChange,
		onCommit,
		onCancel,
		onDragOver,
		onDrop,
		onNewOver,
		newAt,
		clearDrag
	} = useCanvasDrag({
		solvedRef,
		monitorForDragRef,
		selectedIdsRef,
		stage: stageSize,
		worldRef,
		zoom: studio ? zoom : 1,
		toWorld,
		toCanvas,
		floatingGroupBox,
		translateSelectedFloating,
		commitOp,
		mutateNoSave
	});

	const onSelect = useCallback(
		(e: { id: string; additive?: boolean }) => {
			if (studio) {
				showProperties();
			}
			dispatch({ type: 'selectClick', ...e });
		},
		[dispatch, studio, showProperties]
	);

	// A widget asked to actuate (HA light toggle, now-playing transport, or a button's macro).
	// Side-effecting Tauri calls live here, not in the prop-only meters (AGENTS.md §6). Each control
	// is one action (HA / media); a `macro` event carries an `actions` list run in sequence.
	const onWidgetControl = useCallback(
		async (e: {
			id: string;
			sensor?: string;
			domain: string;
			service: string;
			data?: Record<string, unknown>;
		}) => {
			const { sensor, domain, service, data } = e;
			// A macro: run its actions in order (an ordered action list). Continue-on-error so one
			// offline call doesn't abort the rest; log any failed steps for debugging.
			if (domain === 'macro') {
				const actions = normalizeMacro((data as { actions?: unknown } | undefined)?.actions);
				const results = await runMacro(actions, (a) => dispatchControl(sensor, a));
				const failed = results.filter((r) => !r.ok);
				if (failed.length)
					console.warn(`macro: ${failed.length}/${results.length} action(s) failed`);
				return;
			}
			try {
				await dispatchControl(sensor, { domain, service, data });
			} catch (err) {
				// Non-fatal: the next state_changed / media telemetry tick reconciles the widget anyway.
				console.warn('control failed', err);
			}
		},
		[]
	);

	// =========================================================================================
	// Context menu (5d). (The `menu` state itself is declared earlier, before switchMonitor.)
	// =========================================================================================
	// Context-menu HOVER PREVIEW: the structural op (split / add inside / add beside) under the pointer
	// or keyboard focus in the menu. A read-only ghost — never mutates the model, undo, or disk (the
	// preview rects are derived analytically from the measured boxes). Cleared when the menu closes.
	const [previewOp, setPreviewOp] = useState<LayoutOp | null>(null);
	// Ghost rects for the hovered/focused menu item, derived analytically from the measured boxes
	// (gridPlaceholders supply the empty-cell targets). Purely additive — no model/undo/disk effect.
	const previewShapes = useMemo(
		() =>
			previewOp
				? buildMenuPreview(previewOp, monitor, combinedSolved, gridPlaceholders, workArea)
				: [],
		[previewOp, monitor, combinedSolved, gridPlaceholders, workArea]
	);
	// The menu opens at the cursor but is clamped inside the window so it isn't clipped at the
	// right/bottom edges. We render at the cursor first, then measure the box and shift it back in a
	// layout effect (runs before paint → no visible jump).
	const ctxRef = useRef<HTMLDivElement | null>(null);
	// Track the mounted menu as state too: it can appear after `menu` was set. Measuring only on a
	// `[menu]` change can miss that commit and leave bottom-of-screen actions below the viewport.
	const [ctxEl, setCtxEl] = useState<HTMLDivElement | null>(null);
	const ctxRefCb = useCallback((el: HTMLDivElement | null) => {
		ctxRef.current = el;
		setCtxEl(el);
	}, []);
	const [menuPos, setMenuPos] = useState<{ left: number; top: number } | null>(null);
	// When the menu CLOSES, revert the hover preview and clear the clamped position. Done during render
	// (store-previous pattern) — these were two menu-keyed effects whose synchronous setState on close
	// is exactly what set-state-in-effect flags. Opening/repointing is handled by the layout effect
	// below (a DOM measurement, which the rule allows).
	const [prevMenu, setPrevMenu] = useState(menu);
	if (menu !== prevMenu) {
		setPrevMenu(menu);
		if (!menu) {
			setPreviewOp(null);
			setMenuPos(null);
		}
	}
	useLayoutEffect(() => {
		if (!menu) return; // closing is handled during render (above)
		const el = ctxEl;
		if (!el) return;
		const clamp = () => {
			const r = el.getBoundingClientRect();
			setMenuPos(
				clampMenuToViewport(
					menu.x,
					menu.y,
					r.width,
					r.height,
					window.innerWidth,
					window.innerHeight
				)
			);
		};
		clamp();
		// The menu can grow after the first paint (lazy panel chunks / fonts settling / the hover preview
		// re-rendering its items): re-clamp on any size change so the bottom items never end up below
		// the viewport edge.
		const ro = new ResizeObserver(clamp);
		ro.observe(el);
		return () => ro.disconnect();
	}, [menu, ctxEl]);

	// a11y (ARIA menu): tag the rendered items as menuitems, move focus to the first on open, restore
	// focus to wherever it was when the menu closes, and rove Arrow/Home/End + Esc/Tab-to-close —
	// canvas/useMenuFocus, shared with the header ≡ menu below. A stack re-point keeps focus inside.
	const closeMenu = useCallback(() => setMenu(null), []);
	const { onKeyDown: onMenuKeyDown } = useMenuFocus(ctxRef, menu !== null, closeMenu);
	const headerMenuRef = useRef<HTMLDivElement | null>(null);
	const closeHeaderMenu = useCallback(() => setHeaderMenuOpen(false), []);
	const { onKeyDown: onHeaderMenuKeyDown } = useMenuFocus(
		headerMenuRef,
		headerMenuOpen,
		closeHeaderMenu
	);

	const containerAt = useCallback(
		(world: { x: number; y: number }): string =>
			innermostContainerAt(containerRectsRef.current, world, monitorForDragRef.current.root.id),
		[]
	);
	const containerRectsRef = useRef(containerRects); // mirrored in the commit effect S3

	// menu-derived state.
	const menuNode = menu
		? menu.id === '__canvas__'
			? monitor.root
			: lookup(menu.id, monitor)
		: null;
	const menuLeaf = menuNode && isLeaf(menuNode) ? menuNode : null;
	const menuGroup = menuLeaf && isGroup(menuLeaf.unit) ? (menuLeaf.unit as Group) : null;
	const menuId = menu?.id ?? null;
	const menuFloating = menuId !== null && monitor.floating.some((l) => l.id === menuId);
	const menuCanCollapse =
		menuNode !== null && isContainer(menuNode) && menuNode.children.some(isContainer);
	// A row/col/grid with ≥2 children can be reset to an even proportional split (undo a custom drag).
	const menuCanDistribute =
		menuNode !== null && isContainer(menuNode) && menuNode.children.length >= 2;
	const menuParentId =
		menuId && menuId !== '__canvas__' ? (findParent(monitor.root, menuId)?.id ?? null) : null;
	// A row/col container can be FLIPPED to the other orientation (context-menu "Convert to …").
	const menuConvertKind: Container['kind'] | null =
		menuNode && isContainer(menuNode) && (menuNode.kind === 'row' || menuNode.kind === 'col')
			? menuNode.kind === 'row'
				? 'col'
				: 'row'
			: null;
	// The right-click stack (5d, item 8): every selectable thing under the cursor — overlapping
	// widgets first (front-to-back), then the containers/grid cells nesting them (smallest first).
	// Picking an entry re-points the menu at it, so you can act on a widget OR any container around it.
	const menuStack = useMemo<{ id: string; label: string }[]>(() => {
		if (!menu || !studio || menu.wx == null || menu.wy == null) return [];
		const wx = menu.wx;
		const wy = menu.wy;
		// Overlapping widgets first (front-to-back, deduped by selectId), then the containers/grid cells
		// nesting them (smallest first). Reads the live renderables/containerRects directly (no refs);
		// the opening click's WORLD coords were captured in the handler, so no DOM read is needed here.
		const seen = new Set<string>();
		const widgets: { id: string; label: string }[] = [];
		for (let i = renderables.length - 1; i >= 0; i--) {
			const r = renderables[i];
			const b = r.rect;
			if (wx < b.x || wx >= b.x + b.w || wy < b.y || wy >= b.y + b.h) continue;
			if (seen.has(r.selectId)) continue;
			seen.add(r.selectId);
			const node = lookup(r.selectId, monitor);
			widgets.push({ id: r.selectId, label: node ? nodeName(node) : r.instance.type });
		}
		const rootId = monitor.root.id;
		const containers = containerRects
			.filter(
				(c) =>
					c.id !== rootId &&
					wx >= c.rect.x &&
					wx < c.rect.x + c.rect.w &&
					wy >= c.rect.y &&
					wy < c.rect.y + c.rect.h
			)
			.sort((a, b) => a.rect.w * a.rect.h - b.rect.w * b.rect.h)
			.map((c) => ({ id: c.id, label: c.name }));
		return disambiguate([...widgets, ...containers], showIds);
	}, [menu, studio, renderables, containerRects, monitor, showIds]);

	// A right-button free-move (WidgetHost) arms this so the contextmenu that trails the drag is
	// swallowed exactly once — by whichever entry point it lands on (the widget's handleContextMenu
	// via the suppressContextMenu prop, or onCanvasContextMenu if grid-snap drift lands it on bare
	// canvas). The setTimeout safety-clears it if no contextmenu follows on this platform.
	const suppressNextCtxRef = useRef(false);
	const armSuppressCtx = useCallback(() => {
		suppressNextCtxRef.current = true;
		setTimeout(() => {
			suppressNextCtxRef.current = false;
		}, 0);
	}, []);
	const consumeSuppressCtx = useCallback(() => {
		if (suppressNextCtxRef.current) {
			suppressNextCtxRef.current = false;
			return true;
		}
		return false;
	}, []);

	const onWidgetContextMenu = useCallback(
		(e: { id: string; x: number; y: number }) => {
			const w = toWorld(e.x, e.y);
			setMenu({ x: e.x, y: e.y, id: e.id, wx: w.x, wy: w.y });
		},
		[toWorld]
	);
	// Outline rows open the same node menu (the rows name nodes, so no hit-testing needed). The
	// root row maps to the stage's '__canvas__' sentinel like a bare-canvas right-click would.
	const onOutlineContextMenu = useCallback(
		(e: { id: string; x: number; y: number }) => {
			const rootId = monitorForDragRef.current.root.id;
			const w = toWorld(e.x, e.y);
			setMenu({ x: e.x, y: e.y, id: e.id === rootId ? '__canvas__' : e.id, wx: w.x, wy: w.y });
		},
		[toWorld]
	);
	const onCanvasContextMenu = useCallback(
		(event: React.MouseEvent) => {
			if (!editModeRef.current || previewingRef.current) return; // read-only while previewing
			// The stage context menu (split / add inside / add beside / paste / …) only makes sense on a
			// STAGE — the Layouts section or the widget designer. In an off-stage section (Settings,
			// Sensors, Themes, Plugins, …), or on a docked rail/panel (Inspector, Outline, …), there's
			// nothing for those items to act on, so bail BEFORE preventDefault — leaving the right-click
			// to its native behaviour (e.g. a text field keeps its copy/paste menu) instead of popping an
			// irrelevant stage menu. (Overlays have no sections; their whole surface is the stage.)
			if (studio && !(navSection === 'layouts' || designing)) return;
			if ((event.target as HTMLElement | null)?.closest(PANEL_SEL)) return;
			event.preventDefault();
			if (consumeSuppressCtx()) return; // swallow the contextmenu trailing a right-drag free-move
			const mon = monitorForDragRef.current;
			// A keyboard-initiated contextmenu (Menu key / Shift+F10) carries no pointer position:
			// anchor it at the focused target's box instead of the window corner.
			const at = contextMenuAnchor(event, (event.target as HTMLElement).getBoundingClientRect());
			const world = toWorld(at.x, at.y);
			const id = studio ? containerAt(world) : mon.root.id;
			setMenu({
				x: at.x,
				y: at.y,
				id: id === mon.root.id ? '__canvas__' : id,
				wx: world.x,
				wy: world.y
			});
		},
		[studio, navSection, designing, containerAt, toWorld, consumeSuppressCtx]
	);
	// Drag something out of the catalog onto the stage. Drops over a docked rail belong to that panel (the
	// Outline handles its own), so bail when the target is inside one.
	const catalogOver = useCallback(
		(event: React.DragEvent) => {
			if (!studio || !editModeRef.current || previewingRef.current) return null;
			if ((event.target as HTMLElement | null)?.closest(PANEL_SEL)) return null;
			return catalogDrag(event);
		},
		[studio]
	);
	const onCanvasDragOver = useCallback(
		(event: React.DragEvent) => {
			const dragged = catalogOver(event);
			if (!dragged) return;
			event.preventDefault();
			event.dataTransfer.dropEffect = 'copy';
			const keys = { free: event.altKey, share: event.shiftKey };
			onNewOver(dragged.size, event.clientX, event.clientY, keys);
		},
		[catalogOver, onNewOver]
	);
	const onCanvasDragLeave = useCallback(
		(event: React.DragEvent) => {
			const to = event.relatedTarget as Element | null;
			if (!to || !event.currentTarget.contains(to) || to.closest(PANEL_SEL)) clearDrag();
		},
		[clearDrag]
	);
	const onCanvasDrop = useCallback(
		(event: React.DragEvent) => {
			const dragged = catalogOver(event);
			if (!dragged) return;
			event.preventDefault();
			const keys = { free: event.altKey, share: event.shiftKey };
			const to = newAt(dragged.size, event.clientX, event.clientY, keys);
			handleOp({ op: 'placeNew', item: dragged.item, to });
		},
		[catalogOver, newAt, handleOp]
	);

	const menuAct = useCallback(
		(op: LayoutOp) => {
			handleOp(op);
			setMenu(null);
		},
		[handleOp]
	);
	// Props for a previewable menu item: apply on click, and PREVIEW on hover/keyboard-focus (the same
	// `op` drives both, so the ghost can't drift from what clicking does). onMouseLeave/onBlur revert;
	// closing the menu reverts too (the effect on `menu`).
	const previewItemProps = useCallback(
		(op: LayoutOp) => ({
			onClick: () => menuAct(op),
			onMouseEnter: () => setPreviewOp(op),
			onMouseLeave: () => setPreviewOp(null),
			onFocus: () => setPreviewOp(op),
			onBlur: () => setPreviewOp(null)
		}),
		[menuAct]
	);
	const mPick = useCallback(
		(sel: string) => {
			dispatch({ type: 'selectClick', id: sel });
			setMenu((m) => (m ? { ...m, id: sel, cellIndex: undefined } : m));
		},
		[dispatch]
	);
	const mSelectNode = useCallback(
		(id: string | null) => {
			if (!id) return;
			dispatch({ type: 'select', id });
			setMenu(null);
		},
		[dispatch]
	);
	const mEditDef = useCallback(() => {
		const d = menuGroup?.def;
		if (d) menuAct({ op: 'editDef', defId: d });
	}, [menuGroup, menuAct]);
	// Copy the right-clicked node's JSON to the clipboard (debug). For a widget leaf this is the full
	// `{ id, unit, basis }` — its type/sensor/config/css/formulas — so it can be pasted into a bug
	// report or an agent's chat. Falls back to a console log if the clipboard is unavailable.
	const mCopyDebug = useCallback(async () => {
		if (!menuNode) return;
		const json = JSON.stringify(menuNode, null, 2);
		setMenu(null);
		const ok = await copyToClipboard(json);
		if (!ok) console.log('[canvas] copy debug (clipboard unavailable):\n' + json);
	}, [menuNode]);

	// Move a widget/group to ANOTHER monitor's layout (studio).
	const moveNodeToMonitor = useCallback(
		async (id: string, targetKey: string) => {
			if (targetKey === myMonitorRef.current) return;
			const s = stateRef.current;
			const node = lookup(id, s.monitor);
			if (!node || !isLeaf(node)) return;
			const r = solvedRef.current.get(id);
			const moved = editHelpers.floatingLeafFrom(node, r?.x ?? 24, r?.y ?? 24, r);
			// removeById(id) + selectedId=null, then saveLayout({key,leaf}) → queue extra + commit.
			const extra: Extra = { key: targetKey, leaf: moved };
			commitOp((cur) => {
				const next = editHelpers.removeById(cur, id);
				return { ...next, selectedId: null, pendingExtras: [...cur.pendingExtras, extra] };
			});
		},
		[commitOp, myMonitorRef]
	);

	const mMoveToMonitor = useCallback(
		(key: string) => {
			if (menu) moveNodeToMonitor(menu.id, key);
			setMenu(null);
		},
		[menu, moveNodeToMonitor]
	);

	// Keyboard section switching (Ctrl+1..8 jump, Ctrl+Tab / Ctrl+Shift+Tab cycle). While designing a
	// widget def these stay inert — a nav-rail CLICK instead prompts to finish + leave (navToSection),
	// but a blocking confirm fired from a keystroke would be jarring. Defined before useKeyboard so its
	// handler map can reference them.
	// Both mirrored in the commit effect S3 (read only from gotoSection/cycleSection at event time).
	const navSectionRef = useRef(navSection);
	const designingRef = useRef(designing);
	const gotoSection = useCallback((index: number) => {
		if (designingRef.current) return;
		// Index the SAME grouped sequence the NavRail renders (main group, then foot), so Ctrl+1..8
		// lands on the i-th visible rail button even if the section groups are reordered independently.
		const s = SECTIONS[index];
		if (!s) return;
		setAdding(false);
		setNavSection(s.id);
	}, []);
	const cycleSection = useCallback((delta: number) => {
		if (designingRef.current) return;
		const ids = SECTIONS.map((s) => s.id);
		const i = ids.indexOf(navSectionRef.current);
		const next = ids[(i + delta + ids.length) % ids.length];
		setAdding(false);
		setNavSection(next);
	}, []);

	// Select every widget on the monitor (Ctrl+A) — the distinct selectIds across all renderables, i.e.
	// the same set a full-canvas marquee would catch. Reads from the ref so the handler stays stable.
	const selectAll = useCallback(() => {
		const ids = Array.from(new Set(renderablesRef.current.map((r) => r.selectId)));
		if (ids.length) setSelection(ids, ids[ids.length - 1]);
	}, [setSelection]);

	// --- keyboard ---
	const dirtyKbRef = useRef(dirty); // mirrored in the commit effect S3
	const { spaceDownRef, spaceDown } = useKeyboard({
		studio,
		// The plain ControlContext slice; `previewing` folds into the controls' canEdit gate (so
		// delete/nudge/save are suppressed in a read-only overlay preview — the studio short-circuits,
		// matching the prior behavior). spaceDown/panning are filled by the hook/registry.
		ctx: () => ({
			studio,
			editMode: editModeRef.current,
			menuOpen: menuRef.current !== null,
			dirty: dirtyKbRef.current,
			hasSelection: selectedIdsRef.current.length > 0 || selectedIdRef.current !== null,
			previewing: previewingRef.current,
			offStage:
				// An agent can open a widget from any page, and that shows the stage.
				(stateRef.current.mode.kind === 'layout' &&
					!['layouts', 'widget-designer'].includes(navSectionRef.current)) ||
				!!document.querySelector('[aria-modal="true"]')
		}),
		overrides: () => overridesRef.current,
		handlers: {
			// Escape: close an open menu first; otherwise clear the selection (the control's `when`
			// already gates this to "a menu is open OR something is selected"). Not while typing in a
			// field: deselecting would unmount the Inspector field mid-edit (and CodeMirror uses
			// Escape itself, e.g. to dismiss autocomplete).
			'studio.closeMenu': () => {
				const popover = document.querySelector<HTMLElement>(':popover-open');
				if (popover) popover.hidePopover();
				else if (menuRef.current !== null) closeMenu();
				else if (!focusInTextField()) clearSelection();
			},
			// The backend flips the shared overlay edit state and broadcasts it to every monitor's overlay.
			'global.toggleEdit': () => {
				toggleOverlayEdit().catch((err) => console.warn('toggle_overlay_edit failed', err));
			},
			'studio.save': commitSave,
			'studio.undo': undo,
			'studio.redo': redo,
			'studio.duplicate': () =>
				handleOp({
					op: 'duplicate',
					ids: selectedIds.length ? selectedIds : selectedId ? [selectedId] : []
				}),
			'studio.delete': deleteSelected,
			'studio.selectAll': selectAll,
			'studio.sectionNext': () => cycleSection(1),
			'studio.sectionPrev': () => cycleSection(-1)
		},
		gotoSection,
		nudge: (dx, dy) => {
			// Compute the translate SYNCHRONOUSLY from current refs and commit only when something
			// moved (Svelte: `if (translateSelectedFloating(...)) saveLayout()`). The reducer-deferred
			// `changed` flag of translateSelectedFloating reads stale here, so nudges would never
			// persist/undo — this records exactly one undo step + triggers the save when changed.
			const ids = selectedIdsRef.current.length
				? selectedIdsRef.current
				: selectedIdRef.current
					? [selectedIdRef.current]
					: [];
			const idSet = new Set(ids);
			if (!idSet.size || (dx === 0 && dy === 0)) return;
			let changed = false;
			const floating = monitorRef.current.floating.map((l) => {
				if (!idSet.has(l.id)) return l;
				changed = true;
				if (isGroup(l.unit)) {
					const g = l.unit;
					const gx = typeof g.config?.x === 'number' ? g.config.x : 0;
					const gy = typeof g.config?.y === 'number' ? g.config.y : 0;
					return leaf({ ...g, config: { ...g.config, x: gx + dx, y: gy + dy } });
				}
				const u = l.unit as WidgetInstance;
				return leaf({ ...u, rect: { ...u.rect, x: u.rect.x + dx, y: u.rect.y + dy } });
			});
			if (!changed) return;
			const next = { ...monitorRef.current, floating };
			// Key-repeat (a held arrow) folds into ONE undo step per selection (recordHistory coalescing).
			commitOp(() => ({ monitor: next }), `nudge:${ids.join(',')}`);
		}
	});
	const menuRef = useRef(menu);
	const selectedIdRef = useRef(selectedId);

	// Sync effect S3: mirror the latest render values into the refs that async / event-time consumers
	// read (Tauri listeners, the studio-close guard, drag / keyboard / context-menu handlers, persist).
	// Runs on every commit — after render, before any of those consumers can fire — so they always see
	// current values. The syncRects trio (the only refs read synchronously inside an effect body) is
	// handled by the earlier effect S1; none of the refs below are read during render.
	// (Some refs below are also read by hooks declared above, so react-hooks/immutability wants the
	// write "before the hook" — but a render-time ref write trips react-hooks/refs instead. A latest-ref
	// mirror can't satisfy both rules at once, and this project doesn't run the React Compiler; these are
	// refs, mutable by design, read only after commit.)
	useEffect(() => {
		// (react-hooks/immutability flagged these ref writes under eslint-plugin-react-hooks v7; oxlint's
		// react plugin has no equivalent rule, so no directive is needed here anymore — see the comment
		// above this effect for why these are refs, mutable by design.)
		dirtyKbRef.current = dirty;
		previewingRef.current = previewing;
		stateRef.current = state;
		panRef.current = { panX, panY, zoom };
		solvedRef.current = combinedSolved;
		renderablesRef.current = renderables;
		monitorForDragRef.current = monitor;
		selectedIdsRef.current = selectedIds;
		selectedIdRef.current = selectedId;
		containerRectsRef.current = containerRects;
		navSectionRef.current = navSection;
		designingRef.current = designing;
		menuRef.current = menu;
	});

	// --- just-added: bring the new node into view + flash it ---
	// An add that lands off the visible stage (zoomed in / panned away) or under another widget
	// otherwise reads as a no-op. Pan the stage so the node is visible (studio, and only when the op
	// asked for it — a pointer-placed drop is already where the user put it) and flash it for 1s via
	// a `data-just-added` attribute on its host (styled in Canvas.css). The flow tree measures a frame
	// after the commit, so the rect lookup retries over a few frames before giving up. Declared AFTER
	// the S3 mirror so solvedRef/panRef are fresh on the first attempt.
	const flashTimer = useRef<number | null>(null);
	const flashedEl = useRef<HTMLElement | null>(null);
	useEffect(() => {
		if (!justAdded) return;
		const { id, pan } = justAdded;
		let tries = 0;
		let raf = 0;
		const attempt = () => {
			const el = worldRef.current?.querySelector<HTMLElement>(
				`[data-w="${id}"], [data-id="${id}"]`
			);
			const r = solvedRef.current.get(id);
			if ((!el || !r) && tries++ < 12) {
				raf = requestAnimationFrame(attempt);
				return;
			}
			if (el) {
				// A second add within the flash ends the previous widget's flash rather than stranding it.
				if (flashTimer.current) clearTimeout(flashTimer.current);
				flashedEl.current?.removeAttribute('data-just-added');
				el.setAttribute('data-just-added', '');
				flashedEl.current = el;
				flashTimer.current = window.setTimeout(() => {
					el.removeAttribute('data-just-added');
					flashedEl.current = null;
				}, 1000);
			}
			if (r && studio && pan) {
				const p = panRef.current;
				const { stageW: sw, stageH: sh } = stageSizeRef.current;
				const visible =
					r.x * p.zoom + p.panX >= 0 &&
					r.y * p.zoom + p.panY >= 0 &&
					(r.x + r.w) * p.zoom + p.panX <= sw &&
					(r.y + r.h) * p.zoom + p.panY <= sh;
				if (!visible && sw > 0 && sh > 0) {
					setPan((cur) => ({
						...cur,
						panX: sw / 2 - (r.x + r.w / 2) * cur.zoom,
						panY: sh / 2 - (r.y + r.h / 2) * cur.zoom
					}));
				}
			}
		};
		attempt();
		return () => cancelAnimationFrame(raf);
	}, [justAdded, studio, setPan]);
	const stageSizeRef = useRef({ stageW, stageH }); // mirrored below (read only in the effect above)
	useEffect(() => {
		stageSizeRef.current = { stageW, stageH };
	});
	useEffect(
		() => () => {
			if (flashTimer.current) clearTimeout(flashTimer.current);
		},
		[]
	);

	// --- zoom to content / selection: fit the bounding box of the selected nodes (or, with nothing
	// selected, of everything on the monitor) into the stage. ---
	const zoomToContent = useCallback(() => {
		const sol = solvedRef.current;
		const selIds = selectedIdsRef.current.length
			? selectedIdsRef.current
			: selectedIdRef.current
				? [selectedIdRef.current]
				: [];
		const fromSel = selIds.map((id) => sol.get(id)).filter((r): r is Rect => !!r);
		const rects = fromSel.length ? fromSel : renderablesRef.current.map((r) => r.rect);
		const box = boundingBox(rects);
		if (box) fitRect(box);
		else fit();
	}, [fitRect, fit]);

	// --- canvas pointer (marquee + pan) ---
	const { marquee, panning, onCanvasMouseDown } = useCanvasPointer({
		editMode,
		studio,
		overrides: () => overridesRef.current,
		spaceDown: () => spaceDownRef.current,
		pan: () => panRef.current,
		setPan,
		canvasRef,
		renderables: () => renderablesRef.current,
		selectedIds: () => selectedIdsRef.current,
		setSelection: (ids, primary) => setSelection(ids, primary),
		clearSelection
	});

	// Resizable studio panes: column widths as CSS vars on the canvas root, persisted to localStorage.
	const { vars: paneVars, startResize } = usePaneSizes(studio);

	// Copy a debug snapshot (tree + solved boxes + workArea/zoom, with collapsed/out-of-bounds panes
	// auto-flagged) to the clipboard, for pasting into a bug report. Also logged to the console.
	const copyDebug = useCallback(async () => {
		const text = buildDebugInfo({
			designing,
			editingDef: editingDef
				? { id: editingDef.id, name: editingDef.name, size: editingDef.size }
				: null,
			monitorKey: myMonitor,
			workArea,
			stageSize,
			zoom,
			panX,
			panY,
			monitor,
			solved: combinedSolved,
			selectedId,
			defs: (library?.defs ?? []).map((d) => ({ id: d.id, name: d.name, size: d.size }))
		});
		console.log(text);
		const ok = await copyToClipboard(text);
		window.alert(
			ok
				? 'Debug info copied — paste it to the assistant.'
				: 'Copy failed; the debug info was logged to the devtools console (Inspect).'
		);
	}, [
		designing,
		editingDef,
		myMonitor,
		workArea,
		stageSize,
		zoom,
		panX,
		panY,
		monitor,
		combinedSolved,
		selectedId,
		library
	]);

	// Developer items (instance ids in labels, "Copy debug JSON", "Inspect (devtools)") show only
	// with the Settings → Developer mode pref on; everyone else gets the plain vocabulary.
	const developerMode = overlayPrefs.developerMode ?? false;
	// First-boot monitor hint (dismissible once, persisted) — studio only.
	const [firstRun, setFirstRun] = useState(() => studio && isFirstRun());
	const dismissMonitorHint = useCallback(() => {
		dismissFirstRun();
		setFirstRun(false);
	}, []);
	// The Layouts stage with nothing on this monitor: a centred "what now" card instead of a blank.
	const stageEmpty =
		studio && navSection === 'layouts' && !designing && !monitorHasWidgets(monitor);
	// Open the widget catalog and put focus on its search field: the left column in the studio, the
	// floating panel on an overlay (where several selected widgets would otherwise fill it).
	const [addRequest, setAddRequest] = useState(0);
	const focusAddPalette = useCallback(() => {
		if (studio) {
			setAdding(true);
			if (!designing) setNavSection('layouts');
		} else {
			if (selectedIdsRef.current.length > 1) clearSelection();
			setAddRequest((n) => n + 1);
		}
		// The catalog is lazy-loaded: a click before it arrives waits for the search field (3 s max).
		let frames = 0;
		const open = (): void => {
			const search = document.querySelector<HTMLInputElement>('[data-catalog-search]');
			if (search) search.focus();
			else if (frames++ < 180) requestAnimationFrame(open);
		};
		open();
	}, [studio, designing, clearSelection]);

	// =========================================================================================
	// Render.
	// =========================================================================================
	// The canvas shows in Layout and My widgets; every other section is a full page.
	const onStage = navSection === 'layouts' || navSection === 'widget-designer' || designing;
	const showProps = onStage && !previewing && (navSection === 'layouts' || designing);
	const rightOpen = showProps;

	// Where a widget from the catalog lands: the selected container, the pinned target, or free.
	const addTargetName = addTargetContainer ? (addTargetLabel ?? addTargetContainer.id) : null;
	const addInto = selectedContainer
		? `this ${{ row: 'row', col: 'column', grid: 'grid' }[selectedContainer.kind]}`
		: addTargetName;
	const paletteSetup = studio
		? Object.fromEntries(
				pluginList
					.filter((plugin) => ['home-assistant', 'ai-provider'].includes(plugin.id))
					.map((plugin) => [
						plugin.name,
						<PalettePluginSetup
							key={plugin.id}
							hub={hub}
							id={plugin.id}
							name={plugin.name}
							sensor={plugin.statusSensor ?? ''}
							onConfigure={(id) => {
								setSelectedPluginId(id);
								navToSection('plugins');
							}}
						/>
					])
			)
		: undefined;

	const canvasCls = ['canvas'];
	if (editMode) canvasCls.push('edit');
	if (studio) canvasCls.push('studio');
	if (panning) canvasCls.push('panning');
	if (spaceDown) canvasCls.push('panmode');
	if (designing) canvasCls.push('designing');
	if (studio && !rightOpen) canvasCls.push('no-right');

	// One WidgetHost per renderable — shared by the studio (absolute, solver-positioned) and the
	// overlay's floating layer. `flow` slot-mode hosts come from renderFlowLeaf via FlowNode instead.
	// In the STUDIO each host is wrapped in a <Profiler> feeding the Diagnostics "widget render cost"
	// panel (renders/sec + ms per widget — surfaces a churning meter); the overlay skips it (no panel).
	const renderHost = (r: (typeof renderables)[number], flow: boolean) => {
		const host = (
			<WidgetHost
				key={r.id}
				flow={flow}
				hub={hub}
				instance={r.instance}
				rect={r.rect}
				movable={r.movable}
				selectId={r.selectId}
				domId={r.id}
				defId={r.defId}
				groupId={r.groupId}
				editMode={editMode && !previewing}
				previewMode={previewing}
				selected={r.selectId === selectedId || selectedSet.has(r.selectId)}
				multi={multiSelected && (r.selectId === selectedId || selectedSet.has(r.selectId))}
				highlighted={hoverId !== null && r.selectId === hoverId}
				grid={GRID}
				scale={studio ? zoom : 1}
				onChange={onChange}
				onCommit={onCommit}
				onCancel={onCancel}
				onSelect={onSelect}
				onDragOver={onDragOver}
				onDrop={onDrop}
				onContextMenu={onWidgetContextMenu}
				onControl={onWidgetControl}
				onHover={editMode ? setHoverId : undefined}
				onSuppressContextMenu={armSuppressCtx}
				suppressContextMenu={consumeSuppressCtx}
			/>
		);
		return studio ? (
			<Profiler key={r.id} id={r.id} onRender={recordWidgetRender}>
				{host}
			</Profiler>
		) : (
			host
		);
	};

	// Render a FlowNode primitive leaf as a slot-filling WidgetHost, FULLY wired (incl. edit-mode
	// drag) via the shared renderHost — flow-drag/drop + selection now target the MEASURED rects, so
	// they align with the CSS render. A bare passive host is the fallback before the renderable
	// (which needs a measured/solved rect) exists.
	const renderFlowLeaf: RenderLeaf = (lf, id) => {
		const r = renderablesById.get(id);
		return r ? (
			renderHost(r, true)
		) : (
			<WidgetHost
				flow
				hub={hub}
				instance={lf.unit as WidgetInstance}
				domId={id}
				selectId={id}
				previewMode={previewing}
			/>
		);
	};

	// A floating GROUP's descendant: laid out in CSS (FlowNode inside the group's box) and DISPLAY-ONLY
	// in the editor — the enclosing GroupFrame owns selection / move / resize for the whole group, so a
	// descendant isn't individually selectable (Ungroup to edit one). `onControl` is still wired so an
	// interactive descendant (e.g. an HA light) actuates on the passive overlay, where the frame has no
	// edit overlay covering it.
	const renderFloatingLeaf: RenderLeaf = (lf, id) => {
		const r = renderablesById.get(id);
		return (
			<WidgetHost
				flow
				hub={hub}
				instance={lf.unit as WidgetInstance}
				domId={id}
				selectId={r?.selectId ?? id}
				defId={r?.defId}
				groupId={r?.groupId}
				previewMode={previewing || editMode}
				onControl={onWidgetControl}
			/>
		);
	};

	return (
		<TelemetryHubContext.Provider value={hub}>
			<div
				className={canvasCls.join(' ')}
				ref={canvasRef}
				style={paneVars}
				onContextMenu={onCanvasContextMenu}
				onMouseDown={onCanvasMouseDown}
				onDragOver={onCanvasDragOver}
				onDragLeave={onCanvasDragLeave}
				onDrop={onCanvasDrop}
			>
				<StyleLayer css={styleCss} />
				{layoutReadFailed && (studio || editMode) && (
					<div className="layout-read-status" role="alert">
						<span>
							{savedBaseline
								? 'Saved layout temporarily unavailable. Your current layout and edits are preserved.'
								: 'Waiting for widgets.json. Saving is paused until the layout loads.'}
						</span>
						<button
							type="button"
							onClick={() => {
								void retryLayout();
							}}
						>
							Retry
						</button>
					</div>
				)}
				{/* The stage: one boundary around the whole world so a render fault in the layout tree
				    degrades to a fallback (with Reload / Copy error) instead of a blank window; per-widget
				    faults are caught closer, by WidgetHost's own boundary. */}
				<ErrorBoundary label="Stage" resetKey={myMonitor} onCopy={copyToClipboard}>
					<div ref={worldRef} className={studio ? 'world scaled' : 'world'} style={worldStyle}>
						{/* The full-monitor wallpaper layer, behind every widget. Inside .world so it scales/pans
					    with the monitor view in the studio and fills the screen 1:1 on an overlay. */}
						<BackgroundLayer spec={showBackground ? bg : undefined} resolveSrc={resolveWallpaper} />
						{gpu && <GpuLayer {...gpu} solid={studio && !!picture} />}
						{studio && (
							<>
								<StageGrid />
								<div
									className="monitor-frame"
									style={{
										left: workArea.x,
										top: workArea.y,
										width: workArea.w,
										height: workArea.h
									}}
								/>
								{containerRects.map((c) =>
									c.id !== monitor.root.id ? (
										<div
											key={c.id}
											className={[
												'cbound',
												c.id === selectedId && 'csel',
												c.id === hoverId && 'chl',
												c.empty && 'cempty'
											]
												.filter(Boolean)
												.join(' ')}
											style={{ left: c.rect.x, top: c.rect.y, width: c.rect.w, height: c.rect.h }}
										>
											<button
												type="button"
												className="ctag"
												title={`Select ${c.name}`}
												onClick={() => dispatch({ type: 'select', id: c.id })}
												onMouseEnter={() => setHoverId(c.id)}
												onMouseLeave={() => setHoverId(null)}
											>
												{c.name}
											</button>
										</div>
									) : null
								)}
								{gridPlaceholders.map((cell) => (
									<button
										type="button"
										key={`${cell.gridId}:${cell.index}`}
										className="grid-cell"
										style={{
											left: cell.rect.x,
											top: cell.rect.y,
											width: cell.rect.w,
											height: cell.rect.h
										}}
										title="Empty grid cell — click to select the grid; right-click to add a row / column / grid inside"
										onClick={() => dispatch({ type: 'select', id: cell.gridId })}
										onContextMenu={(e) => {
											e.preventDefault();
											e.stopPropagation();
											const w = toWorld(e.clientX, e.clientY);
											setMenu({
												x: e.clientX,
												y: e.clientY,
												id: cell.gridId === monitor.root.id ? '__canvas__' : cell.gridId,
												cellIndex: cell.index,
												wx: w.x,
												wy: w.y
											});
										}}
									/>
								))}
								{splitters.map((sp) => {
									// Keep the grab area a constant ~8px ON SCREEN regardless of zoom: expand the
									// cross-axis thickness in world coords by 1/zoom around the boundary midpoint, so
									// zooming out to see the whole monitor doesn't shrink the splitter below the
									// reliable-pointing floor. The visual line stays thin via the ::after tick.
									const z = (studio ? zoom : 1) || 1;
									const vertical = sp.axis === 'row';
									const pad = (vertical ? sp.rect.w : sp.rect.h) / z;
									const cx = sp.rect.x + sp.rect.w / 2;
									const cy = sp.rect.y + sp.rect.h / 2;
									const style = vertical
										? { left: cx - pad / 2, top: sp.rect.y, width: pad, height: sp.rect.h }
										: { left: sp.rect.x, top: cy - pad / 2, width: sp.rect.w, height: pad };
									return (
										<div
											key={`${sp.aId}|${sp.bId}`}
											className={`splitter ${vertical ? 'v' : 'h'}`}
											role="separator"
											aria-orientation={vertical ? 'vertical' : 'horizontal'}
											aria-label="Resize panes (arrow keys; Shift for a larger step)"
											tabIndex={0}
											style={style}
											title="Drag to resize (snaps to ¼ ⅓ ½ ⅔ ¾) · double-click to even · arrow keys to nudge"
											onPointerDown={(e) => onSplitDown(e, sp)}
											onPointerMove={onSplitMove}
											onPointerUp={onSplitUp}
											onDoubleClick={() => onSplitReset(sp)}
											onKeyDown={(e) => onSplitKey(e, sp)}
										/>
									);
								})}
								{/* Context-menu hover preview: ghost rects for the item under the pointer/focus,
							    drawn on top of the existing overlays. pointer-events:none (CSS) so they never
							    steal the menu hover or stage clicks; in .world so they inherit pan/zoom. */}
								{previewShapes.map((s, i) =>
									s.kind === 'bar' ? (
										<div
											key={`pv${i}`}
											className="ctx-preview-bar"
											style={{ left: s.rect.x, top: s.rect.y, width: s.rect.w, height: s.rect.h }}
										/>
									) : (
										<div
											key={`pv${i}`}
											className={s.kind === 'zone' ? 'ctx-preview-zone' : 'ctx-preview-cell'}
											style={{ left: s.rect.x, top: s.rect.y, width: s.rect.w, height: s.rect.h }}
										/>
									)
								)}
							</>
						)}
						{/* The flow tree, laid out natively by the browser (FlowNode). The frame insets it to
					    the WORK AREA — the full stage in the studio, taskbar-excluded on the overlay
					    (unless the "respect taskbar" pref is off). .world stays window/stage-filling so
					    measured rects rebase to a stable origin (monitor-local for click-through). */}
						<div
							className="flow-frame"
							style={
								studio || overlayPrefs.respectWorkArea
									? {
											position: 'absolute',
											left: `${workArea.x}px`,
											top: `${workArea.y}px`,
											width: `${workArea.w}px`,
											height: `${workArea.h}px`
										}
									: { position: 'absolute', inset: 0 }
							}
						>
							<FlowNode
								node={monitor.root}
								parentKind="col"
								renderLeaf={renderFlowLeaf}
								library={library}
								fill
								hiddenIds={hiddenIds}
							/>
						</div>
						{/* Floating layer: GROUPS lay out in CSS (FlowNode inside an absolute box at their
					    anchor + size); PRIMITIVES sit absolutely at their own stored rect. */}
						{monitor.floating.map((lf) => {
							if (isGroup(lf.unit)) {
								// One interactive frame for the whole group: select / free-move / resize as a
								// single unit (the descendants render display-only inside it). The frame's id is
								// the group leaf id, so selection + multi-drag treat it as one widget.
								const box = floatingGroupBox(lf);
								const child = resolveGroup(lf.unit, library).child;
								return (
									<GroupFrame
										key={lf.id}
										id={lf.id}
										rect={box}
										name={(lf.unit as Group).name}
										defId={lf.unit.def}
										editMode={editMode && !previewing}
										selected={lf.id === selectedId || selectedSet.has(lf.id)}
										multi={multiSelected && (lf.id === selectedId || selectedSet.has(lf.id))}
										highlighted={hoverId !== null && lf.id === hoverId}
										grid={GRID}
										scale={studio ? zoom : 1}
										onChange={onChange}
										onCommit={onCommit}
										onCancel={onCancel}
										onSelect={onSelect}
										onContextMenu={onWidgetContextMenu}
										onHover={editMode ? setHoverId : undefined}
										onSuppressContextMenu={armSuppressCtx}
										suppressContextMenu={consumeSuppressCtx}
									>
										{child && (
											<FlowNode
												node={child}
												parentKind="col"
												prefix={`${lf.id}/`}
												renderLeaf={renderFloatingLeaf}
												library={library}
												fill
												hiddenIds={hiddenIds}
											/>
										)}
									</GroupFrame>
								);
							}
							const r = renderablesById.get(lf.id);
							return r ? renderHost(r, false) : null;
						})}
						{editMode && (
							<>
								{guideXs.map((gx) => (
									<div key={`v${gx}`} className="guide v" style={{ left: gx }} />
								))}
								{guideYs.map((gy) => (
									<div key={`h${gy}`} className="guide h" style={{ top: gy }} />
								))}
								{dropLine && <div className="dropbar" style={place(dropLine)} />}
								{dropArea && <div className="dropzone" style={place(dropArea)} />}
							</>
						)}
					</div>
				</ErrorBoundary>
				{/* Empty stage (Layouts, nothing on this monitor): a centred "what now" card. Outside the
				    scaled world so it stays readable at any zoom; pointer-events only on its button. */}
				{stageEmpty && (
					<div className="st stage-empty" role="note">
						<h2 className="st-title">Nothing here yet</h2>
						<p className="st-mute">Add a widget, drag it into place, then save.</p>
						<Action tone="primary" onClick={focusAddPalette}>
							Add a widget
						</Action>
					</div>
				)}

				{marquee && (
					<div
						className="marquee"
						style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }}
					/>
				)}

				{editMode && (
					<>
						{studio && (
							<>
								<div className="st">
									<TopBar
										menu={{
											open: headerMenuOpen,
											onOpenChange: setHeaderMenuOpen,
											ref: headerMenuRef,
											onKeyDown: onHeaderMenuKeyDown,
											items: [
												{ label: 'Export or import a sack', onSelect: () => navToSection('sacks') },
												{
													label: 'Keyboard shortcuts',
													onSelect: () => {
														setSettingsTab('controls');
														navToSection('settings');
													}
												},
												...(developerMode
													? [{ label: 'Open DevTools', onSelect: () => openDevtools() }]
													: [])
											]
										}}
										onMcp={() => {
											setSettingsTab('mcp');
											navToSection('settings');
										}}
										monitor={
											<div className="st-monitor">
												<Select
													menuMinWidth={320}
													wrapOptions
													value={myMonitor}
													placeholder="Current monitor"
													options={monitorOptions.map((o) => ({ value: o.key, label: o.label }))}
													disabled={designing}
													title={
														designing
															? 'Finish the widget to switch monitor'
															: monSel?.label || 'Choose which monitor you are editing'
													}
													onChange={switchMonitor}
													aria-label="Monitor"
												/>
												{firstRun &&
													monitorOptions.length > 1 &&
													!headerMenuOpen &&
													!designing &&
													navSection === 'layouts' && (
														<div className="st-tip" role="note" aria-label="Monitor tip">
															<p>Choose which screen’s widgets you’re editing.</p>
															<Action
																tone="quiet"
																aria-label="Dismiss monitor tip"
																onClick={dismissMonitorHint}
															>
																Got it
															</Action>
														</div>
													)}
											</div>
										}
										dev={devInstance}
										window={{
											minimize: minimizeWindow,
											toggleMaximize: toggleMaximizeWindow,
											close: closeWindow
										}}
									/>
									<BottomBar
										stage={
											onStage && !previewing
												? {
														canUndo,
														canRedo,
														undo,
														redo,
														zoom,
														fit,
														zoomToContent,
														copyDebug: developerMode ? () => void copyDebug() : undefined
													}
												: undefined
										}
										dirty={dirty}
										justSaved={savedFlash}
										onSave={commitSave}
										onRevert={cancelEdits}
									/>
									{/* widgets.json changed elsewhere while this editor holds unsaved work: let the
									    person choose instead of silently overwriting either side. */}
									{externalChange && (
										<Banner
											className="layout-banner"
											actions={
												<>
													<Action
														title="Drop the changes made here and load the layout from disk"
														onClick={reloadExternal}
													>
														Reload
													</Action>
													<Action
														tone="quiet"
														title="Keep editing; the next change here replaces the one on disk"
														onClick={keepMine}
													>
														Keep mine
													</Action>
												</>
											}
										>
											Layout changed on disk
										</Banner>
									)}
									{/* widgets.json could not be read, so an empty layout loaded in its place. Say so,
									    or the blank canvas looks like lost work. */}
									{layoutBackup && (
										<Banner
											urgent
											className="layout-banner"
											actions={
												<Action tone="quiet" onClick={dismissLayoutBackup}>
													Dismiss
												</Action>
											}
										>
											Couldn’t read widgets.json —{' '}
											{layoutBackup.failed
												? 'the backup failed (see the log); loaded an empty layout. Edits will not save until widgets.json is fixed or removed'
												: `${layoutBackup.path ? `backed up to ${layoutBackup.path}` : 'nothing to back up'}; loaded an empty layout. Rebuild here — saving writes a fresh file`}
										</Banner>
									)}
									<div
										className="pane-resize left"
										title="Drag to resize"
										onPointerDown={(e) => startResize('left', e)}
									/>
									{rightOpen && (
										<div
											className="pane-resize right"
											title="Drag to resize"
											onPointerDown={(e) => startResize('right', e)}
										/>
									)}
								</div>
							</>
						)}
						{themeEditorOpen && (
							<Suspense fallback={null}>
								<ThemeEditorDialog
									name={themeDraftName}
									css={themeDraft}
									onName={setThemeDraftName}
									onCss={setThemeDraft}
									onSave={saveThemeEditor}
									onClose={closeThemeEditor}
									tryEffect={tryEffect}
									onPreview={setEffectDraft}
								/>
							</Suspense>
						)}
						{dragHint && <DragHint {...dragHint} />}
						{editingDefId && (
							<div className="st def-banner" data-preview={previewing || undefined}>
								<span>
									{previewing ? 'Previewing' : 'Editing'} {editingDefName}
									<span className="st-mute">
										{' '}
										· {stageSize.w}×{stageSize.h}
										{!previewing && ` · ${usage.label}`}
									</span>
								</span>
								{previewing ? (
									<>
										<Action onClick={clonePreview}>Clone to edit</Action>
										<Action tone="quiet" onClick={closePreview}>
											Close
										</Action>
									</>
								) : (
									<>
										<Action tone="quiet" onClick={() => finishWidgetEditing(true)}>
											Back to layout
										</Action>
										<Action onClick={() => finishWidgetEditing()}>Done</Action>
									</>
								)}
							</div>
						)}
						{!studio && (
							<>
								{/* Overlay edit mode parity with the studio: which monitor this is, the three keys
								    that matter, and a way back to the last saved layout. */}
								<div className="st overlay-powerbar" aria-label="Edit mode shortcuts">
									<span>Editing {monName || myMonitor}</span>
									<span className="st-mute">Ctrl+Z undo</span>
									<span className="st-mute">Del remove</span>
									<span className="st-mute">{editExitKeys} exit</span>
									{overlayDirty && (
										<Action
											title="Go back to how this looked when you started editing"
											onClick={revertOverlayEdits}
										>
											Revert
										</Action>
									)}
								</div>
							</>
						)}
						{studio ? (
							<>
								<Suspense fallback={null}>
									{sharedEditRequest &&
										library?.defs.find((def) => def.id === sharedEditRequest) && (
											<SharedWidgetEditDialog
												name={library.defs.find((def) => def.id === sharedEditRequest)!.name}
												usage={usage.label}
												locations={usage.locations.map((location) => ({
													...location,
													key:
														monitorOptions.find((option) => option.key === location.key)?.label ??
														location.key
												}))}
												loading={usage.loading}
												placement={selectedGroup?.def === sharedEditRequest}
												onClose={() => setSharedEditRequest(null)}
												onEdit={() => {
													openExistingDef(sharedEditRequest);
													setSharedEditRequest(null);
												}}
												onCopy={() => {
													if (selectedGroup?.def === sharedEditRequest) {
														const newId = `def-${crypto.randomUUID()}`;
														commitOp((current) =>
															makeIndependentCopy(current, selectedGroup.id, newId)
														);
														foldOpenDef();
														dispatch({ type: 'enterDefEdit', defId: newId });
													} else cloneDefToEdit(sharedEditRequest);
													setSharedEditRequest(null);
												}}
											/>
										)}
									{arrangementOpen && (
										<ArrangeSelectionDialog
											monitor={monitor}
											library={library}
											ids={selectedIds.length ? selectedIds : selectedId ? [selectedId] : []}
											measured={combinedSolved}
											natural={arrangementNatural}
											onClose={() => setArrangementOpen(false)}
											onApply={(source, next) => {
												if (stateRef.current.monitor !== source) return false;
												commitOp(() => ({ monitor: next }));
												return true;
											}}
										/>
									)}
								</Suspense>
								<div className="st">
									<aside className="st-left" aria-label="Widgets">
										<StudioNav active={navSection} onSelect={navToSection} />
										{/* A full page has the column to itself: the widget list belongs to the canvas. */}
										{onStage && (
											<ErrorBoundary
												label="Left column"
												resetKey={navSection}
												onCopy={copyToClipboard}
											>
												<Suspense
													fallback={
														<p className="st-mute" role="status">
															Loading…
														</p>
													}
												>
													{navSection === 'widget-designer' && !(designing && !previewing) ? (
														<DesignerListPanel
															onNewFromWidget={newFromWidget}
															library={library}
															editingDefId={editingDefId}
															previewName={previewDef?.name ?? null}
															actions={{
																startNewWidget,
																openExistingDef: setSharedEditRequest,
																renameWidget,
																cloneDefToEdit,
																deleteWidget,
																previewTemplate,
																newFromTemplate
															}}
														/>
													) : previewing ? (
														<>
															<Head title="Preview" />
															<Note>Read-only. Clone it to make changes.</Note>
														</>
													) : adding ? (
														<>
															<Head title="Add">
																<Action tone="quiet" onClick={() => setAdding(false)}>
																	Done
																</Action>
															</Head>
															<WidgetCatalog
																widgetTypes={widgetTypes}
																defs={library?.defs ?? []}
																editingDefId={editingDefId}
																paletteSetup={paletteSetup}
																addInto={addInto}
																addTargetName={addTargetName}
																addDest={addInto ? `into ${addInto}` : 'floating'}
																onClearAddTarget={clearAddTarget}
																onOp={handleOp}
																onDeleteDef={deleteWidget}
																onPreviewTemplate={previewTemplate}
															/>
														</>
													) : (
														<Outline
															showIds={showIds}
															header={
																<>
																	<Head
																		title={
																			editingDefId
																				? 'Edit widget'
																				: designing
																					? editingDefName
																					: 'Widgets'
																		}
																	>
																		<Action aria-label="Add widget" onClick={focusAddPalette}>
																			Add
																		</Action>
																	</Head>
																	{editingDefId && (
																		<div className="st-search">
																			<InlineName
																				key={`${editingDefId}:${editingDefName}`}
																				name={editingDefName}
																				ariaLabel="Custom widget name"
																				onCommit={(name) => renameWidget(editingDefId, name)}
																			/>
																		</div>
																	)}
																</>
															}
															root={monitor.root}
															floating={monitor.floating}
															selectedId={selectedId}
															selected={selectedSet}
															hoverId={hoverId}
															onHover={setHoverId}
															scopeLabel={designing ? editingDefName : undefined}
															onOp={handleOp}
															onNodeContextMenu={onOutlineContextMenu}
														/>
													)}
												</Suspense>
											</ErrorBoundary>
										)}
									</aside>
									{!onStage && (
										<main className="st-page" data-page={navSection}>
											<ErrorBoundary label="Page" resetKey={navSection} onCopy={copyToClipboard}>
												<Suspense fallback={<p className="st-mute">Loading…</p>}>
													{navSection === 'plugins' && (
														<PluginsPanel
															hub={hub}
															plugins={pluginList}
															selectedId={selectedPluginId}
															onSelect={setSelectedPluginId}
														/>
													)}
													{navSection === 'background' && (
														<BackgroundPanel
															bg={bg}
															wallpaperFiles={wallpaperFiles}
															refreshWallpapers={refreshWallpapers}
															patchBg={patchBg}
															setBgKind={setBgKind}
															clearBg={clearBg}
															autoTheme={autoTheme}
															onClearTokens={() => handleOp({ op: 'clearTokens' })}
														/>
													)}
													{navSection === 'settings' && (
														<StudioSettingsPanel
															tab={settingsTab}
															onTab={setSettingsTab}
															display={{
																monName,
																monSize,
																workArea,
																multiMonitor: monitorOptions.length > 1,
																zoom,
																fit
															}}
															theme={{
																options: themeOptions,
																selected: selectedTheme,
																setTheme,
																lock: themeLock,
																setLock: setThemeLock
															}}
															overlay={{
																prefs: overlayPrefs,
																setPrefs: setOverlayPrefs,
																layerStatus
															}}
															controls={{
																overrides,
																onRebind: (id, trigger) =>
																	controls.setOverride(id, { triggers: [trigger] }),
																onReset: controls.resetOverride,
																onResetAll: controls.resetAll
															}}
															appVersion={appVersion}
															clearMonitor={clearMonitor}
														/>
													)}
													{navSection === 'themes' && (
														<ThemesPage
															themes={{
																groups: builtinGroups().map((g) => ({
																	key: g.group,
																	label: builtinGroupLabel(g.group),
																	items: g.themes.map((t) => ({
																		value: builtinName(t.id),
																		label: t.name,
																		swatch: t.swatch,
																		note: t.moves ? 'Always moving' : undefined
																	}))
																})),
																userThemes: themeList.map((n) => ({
																	value: n,
																	label: n,
																	swatch: userThemeSwatches[n],
																	note: userThemeSwatches[n]?.moves ? 'Always moving' : undefined
																})),
																active: selectedTheme,
																onPick: setTheme,
																onEdit: openThemeEditor,
																onDuplicate: duplicateTheme,
																onDelete: deleteTheme
															}}
															gpu={gpu}
															hiddenByLayer={onTop && gpu?.kind === 'custom'}
															onWidgetLayer={() => {
																setSettingsTab('overlay');
																navToSection('settings');
															}}
															onGpuLimits={() => {
																setSettingsTab('gpu');
																navToSection('settings');
															}}
															options={{
																overrides: tokenOverrides,
																settings: themeSettings(composedTheme),
																onOption: (option, value) =>
																	handleOp({
																		op: 'setTokens',
																		tokens: themeOptionEdit(tokenOverrides, option, value)
																	}),
																onSetting: (key, value) => handleOp({ op: 'setToken', key, value })
															}}
															onEditCss={() => openThemeEditor()}
															autoTheme={autoTheme}
															tokens={{
																onApplyPresentation: (presentation, tokens) =>
																	handleOp({
																		op: 'applyWidgetDesign',
																		ids: null,
																		presentation,
																		tokens
																	}),
																values: tokenOverrides,
																onApply: (tokens) => handleOp({ op: 'setTokens', tokens }),
																onSet: (key, value) => handleOp({ op: 'setToken', key, value }),
																onClear: () => handleOp({ op: 'clearTokens' }),
																clearTitle:
																	'Remove every token override and fall back to the selected theme'
															}}
														/>
													)}
													{navSection === 'sensors' && (
														<SensorsPage
															hub={hub}
															ids={sensorCatalog([...hub.sensorIds(), ...sourceCatalogIds()])}
															groupFor={(id) => pluginSensorNameMap.get(id) ?? SYSTEM_GROUP}
															activityFor={sensorActivityFor}
														/>
													)}
													{navSection === 'sacks' && (
														<SavedSharedPage
															layouts={{
																layoutNames: layoutNames ?? [],
																status: presetStatus,
																onSave: (n) => void saveCurrentLayout(n),
																onLoad: (n) => void loadSavedLayout(n),
																onDelete: (n) => void deleteSavedLayout(n)
															}}
															sacks={{
																infos: sackInfos,
																exportName,
																onExportName: setExportName,
																exportNameError,
																notice: sackNotice,
																onExport: () => void exportSack(),
																onImport: (name) => void importSack(name),
																onOpenFolder: () => void revealSacksDir()
															}}
														/>
													)}
												</Suspense>
											</ErrorBoundary>
										</main>
									)}
								</div>
							</>
						) : (
							<Suspense fallback={null}>
								<div className="st st-float st-float-left">
									<Outline
										showIds={showIds}
										root={monitor.root}
										floating={monitor.floating}
										selectedId={selectedId}
										selected={selectedSet}
										hoverId={hoverId}
										onHover={setHoverId}
										onOp={handleOp}
										onNodeContextMenu={previewing ? undefined : onOutlineContextMenu}
									/>
								</div>
							</Suspense>
						)}
						{(!studio || showProps) && (
							<aside
								className={studio ? 'st st-right' : 'st st-float st-float-right'}
								aria-label="Properties"
							>
								<ErrorBoundary label="Properties" resetKey={selectedId} onCopy={copyToClipboard}>
									<Suspense fallback={<p role="status">Loading…</p>}>
										{multiSelected ? (
											<MultiInspector
												canSaveSelection={canSaveSelectionWidget(monitor, selectedIds)}
												onArrange={openArrangement}
												items={multiItems}
												fields={multiFields}
												basis={multiBasis}
												onFocus={focusOne}
												onPatchConfig={patchSelectedConfig}
												onSetBasis={setSelectedBasisAll}
												onDelete={deleteSelected}
												docked={studio}
												floatingIds={floatingSelectedIds}
												onOp={handleOp}
											/>
										) : (
											<Inspector
												onEditDefinition={setSharedEditRequest}
												onArrange={openArrangement}
												pane={studio ? 'configure' : undefined}
												workspace={studio}
												definitionUsageLabel={usage.label}
												definitionLocations={usage.locations}
												onRefreshUsage={usage.refresh}
												contextLabels={[
													{ id: '', label: monName || myMonitor },
													...(designing ? [{ id: '', label: editingDefName }] : []),
													...selectionBreadcrumb(monitor, selectedId)
												]}
												widget={selectedWidget}
												container={selectedContainer}
												groupUnit={selectedGroup}
												def={selectedDef}
												defs={library?.defs ?? []}
												editingDefId={editingDefId}
												baseWidget={baseWidget}
												baseContainer={baseContainer}
												baseGroup={baseGroup}
												nodeIsNew={nodeIsNew}
												isGridCell={isGridCell}
												containerBox={selectedContainerBox}
												placement={placement}
												widgetBasis={selectedLeafBasis}
												widgetHalign={selectedLeafHalign}
												widgetValign={selectedLeafValign}
												widgetTypes={widgetTypes}
												configFields={configFields}
												sensors={sensors}
												sensorMeta={sensorMeta}
												audioOutputs={audioOutputs}
												microphones={microphones}
												displayNames={displayNames}
												docked={studio}
												onOp={handleOp}
												onDeleteDef={studio ? deleteWidget : undefined}
												onPreviewTemplate={studio ? previewTemplate : undefined}
												node={selectedNode}
												onCopy={(t) => copyToClipboard(t)}
												addTarget={addTargetContainer?.id ?? null}
												addTargetLabel={addTargetLabel}
												onSetAddTarget={(id) => {
													setAddTarget(id);
													focusAddPalette();
												}}
												addRequest={addRequest}
												onClearAddTarget={clearAddTarget}
											/>
										)}
									</Suspense>
								</ErrorBoundary>
							</aside>
						)}
						{menu && menuNode && (
							<>
								<button
									type="button"
									className="ctx-backdrop"
									aria-label="Close menu"
									onClick={closeMenu}
								/>
								<div
									ref={ctxRefCb}
									className="ctx st-menu"
									role="menu"
									aria-label="Widget actions"
									tabIndex={-1}
									onKeyDown={onMenuKeyDown}
									style={{ left: menuPos?.left ?? menu.x, top: menuPos?.top ?? menu.y }}
								>
									{menuStack.length > 1 && (
										<>
											<span className="ctx-hd">Select ({menuStack.length})</span>
											{menuStack.map((s) => (
												<button
													key={s.id}
													type="button"
													className={s.id === menu.id ? 'cur' : undefined}
													onClick={() => mPick(s.id)}
												>
													{s.label}
												</button>
											))}
											<div className="ctx-sep" />
										</>
									)}
									{menuId === '__canvas__' && (
										<>
											<button
												type="button"
												onClick={() => {
													setMenu(null);
													focusAddPalette();
												}}
											>
												Add widget…
											</button>
											<div className="ctx-sep" />
										</>
									)}
									{menuGroup ? (
										<>
											{menuGroup.def && (
												<button type="button" onClick={mEditDef}>
													Edit custom widget…
												</button>
											)}
											{menuGroup.def ? (
												<button
													type="button"
													title="Keep this copy as it is, apart from the shared widget"
													onClick={() => menu && menuAct({ op: 'unlink', id: menu.id })}
												>
													Unlink
												</button>
											) : (
												<button
													type="button"
													title="Keep this group as a reusable custom widget in My widgets"
													onClick={() => menu && menuAct({ op: 'makeWidget', id: menu.id })}
												>
													Save to My widgets
												</button>
											)}
											<button
												type="button"
												title="Split into separate widgets"
												onClick={() => menu && menuAct({ op: 'ungroup', id: menu.id })}
											>
												Ungroup
											</button>
											<button
												type="button"
												className="rm"
												onClick={() => menu && menuAct({ op: 'remove', id: menu.id })}
											>
												Remove
											</button>
										</>
									) : menuLeaf ? (
										<>
											<button
												type="button"
												title="Keep this widget as a reusable custom widget in My widgets"
												onClick={() => menu && menuAct({ op: 'makeWidget', id: menu.id })}
											>
												Save to My widgets
											</button>
											{menuFloating ? (
												<button
													type="button"
													title="Move this floating widget into the layout (rows / columns)"
													onClick={() => menu && menuAct({ op: 'dock', id: menu.id })}
												>
													Snap into layout
												</button>
											) : (
												<button
													type="button"
													onClick={() => menu && menuAct({ op: 'float', id: menu.id })}
												>
													Float
												</button>
											)}
											<button
												type="button"
												className="rm"
												onClick={() => menu && menuAct({ op: 'remove', id: menu.id })}
											>
												Remove
											</button>
										</>
									) : (
										<>
											<button
												type="button"
												onClick={() =>
													mSelectNode(menuId === '__canvas__' ? monitor.root.id : menuId)
												}
											>
												Select
											</button>
											{menuParentId && (
												<button type="button" onClick={() => mSelectNode(menuParentId)}>
													Select parent
												</button>
											)}
											<div className="ctx-sep" />
											<span className="ctx-hd">Split</span>
											<button
												type="button"
												{...previewItemProps({
													op: 'split',
													id: menu.id === '__canvas__' ? monitor.root.id : menu.id,
													dir: 'rows',
													cellIndex: menu.cellIndex
												})}
											>
												Into rows
											</button>
											<button
												type="button"
												{...previewItemProps({
													op: 'split',
													id: menu.id === '__canvas__' ? monitor.root.id : menu.id,
													dir: 'cols',
													cellIndex: menu.cellIndex
												})}
											>
												Into columns
											</button>
											<button
												type="button"
												{...previewItemProps({
													op: 'split',
													id: menu.id === '__canvas__' ? monitor.root.id : menu.id,
													dir: 'grid',
													cellIndex: menu.cellIndex
												})}
											>
												Into 2×2 grid
											</button>
											{menuConvertKind && (
												<button
													type="button"
													onClick={() =>
														menu &&
														menuAct({
															op: 'patchContainer',
															id: menu.id === '__canvas__' ? monitor.root.id : menu.id,
															patch: { kind: menuConvertKind }
														})
													}
												>
													{menuConvertKind === 'col' ? 'Convert to column' : 'Convert to row'}
												</button>
											)}
											<div className="ctx-sep" />
											<span className="ctx-hd">Add inside</span>
											{(['row', 'col', 'grid'] as const).map((kind) => (
												<button
													key={kind}
													type="button"
													{...previewItemProps({
														op: 'addContainer',
														kind,
														containerId: menu.id === '__canvas__' ? monitor.root.id : menu.id,
														index: menu.cellIndex
													})}
												>
													{kind === 'row'
														? 'Row inside'
														: kind === 'col'
															? 'Column inside'
															: 'Grid inside'}
												</button>
											))}
											{menuCanCollapse && (
												<button
													type="button"
													onClick={() =>
														menu &&
														menuAct({
															op: 'collapse',
															id: menu.id === '__canvas__' ? monitor.root.id : menu.id
														})
													}
												>
													Collapse cells
												</button>
											)}
											{menuCanDistribute && (
												<button
													type="button"
													onClick={() =>
														menu &&
														menuAct({
															op: 'distributeEvenly',
															containerId: menu.id === '__canvas__' ? monitor.root.id : menu.id
														})
													}
												>
													Distribute evenly
												</button>
											)}
											{menuParentId && (
												<>
													<div className="ctx-sep" />
													<span className="ctx-hd">Add beside</span>
													{(['row', 'col', 'grid'] as const).map((kind) => (
														<button
															key={kind}
															type="button"
															{...previewItemProps({ op: 'addBeside', kind, id: menu.id })}
														>
															{kind === 'row'
																? 'Row beside'
																: kind === 'col'
																	? 'Column beside'
																	: 'Grid beside'}
														</button>
													))}
												</>
											)}
										</>
									)}
									{/* Multi-select (the right-clicked node is one of 2+ selected floating widgets):
									    align / distribute the whole selection from here as well as the Inspector. */}
									{menuId !== null &&
										floatingSelectedIds.length >= 2 &&
										floatingSelectedIds.includes(menuId) && (
											<>
												<div className="ctx-sep" />
												<span className="ctx-hd">Align ({floatingSelectedIds.length})</span>
												{(
													[
														['left', 'Align left'],
														['centre', 'Align centres'],
														['right', 'Align right'],
														['top', 'Align top'],
														['middle', 'Align middles'],
														['bottom', 'Align bottom']
													] as const
												).map(([edge, label]) => (
													<button
														key={edge}
														type="button"
														onClick={() =>
															menuAct({ op: 'alignSelected', ids: floatingSelectedIds, edge })
														}
													>
														{label}
													</button>
												))}
												{floatingSelectedIds.length >= 3 && (
													<>
														<span className="ctx-hd">Distribute</span>
														<button
															type="button"
															onClick={() =>
																menuAct({
																	op: 'distributeSelected',
																	ids: floatingSelectedIds,
																	axis: 'horizontal'
																})
															}
														>
															Distribute horizontally
														</button>
														<button
															type="button"
															onClick={() =>
																menuAct({
																	op: 'distributeSelected',
																	ids: floatingSelectedIds,
																	axis: 'vertical'
																})
															}
														>
															Distribute vertically
														</button>
													</>
												)}
											</>
										)}
									{studio && menuLeaf && !designing && monitorOptions.length > 1 && (
										<>
											<div className="ctx-sep" />
											<span className="ctx-hd">Move to</span>
											{monitorOptions
												.filter((o) => o.key !== myMonitor)
												.map((o) => (
													<button key={o.key} type="button" onClick={() => mMoveToMonitor(o.key)}>
														→ {o.name}
													</button>
												))}
										</>
									)}
									{developerMode && (
										<>
											<div className="ctx-sep" />
											<button type="button" onClick={mCopyDebug}>
												Copy debug JSON
											</button>
											<button
												type="button"
												title="Open the webview inspector for CSS development"
												onClick={() => {
													openDevtools();
													setMenu(null);
												}}
											>
												Inspect (devtools)
											</button>
										</>
									)}
								</div>
							</>
						)}
					</>
				)}
			</div>
		</TelemetryHubContext.Provider>
	);
}

// --- small helpers used by the Canvas closures (kept local; not part of the editor model) ---

// Label a list of nodes for a picker: with developer mode on, append the instance id; otherwise keep
// the plain type/kind and number repeats ("gauge", "gauge (2)") so two look-alikes stay tellable.
const NON_TEXT_INPUTS = new Set([
	'button',
	'checkbox',
	'color',
	'file',
	'radio',
	'range',
	'submit'
]);
/** Whether keyboard focus is in a text field (a draft may be in progress): a textarea, a text-like
 * input, or a contenteditable editor such as CodeMirror. */
function focusInTextField(): boolean {
	const el = document.activeElement;
	if (el instanceof HTMLTextAreaElement) return true;
	if (el instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(el.type);
	return (
		el instanceof Element &&
		el.closest('[contenteditable=""], [contenteditable="true"], .cm-editor') !== null
	);
}

function disambiguate(
	items: { id: string; label: string }[],
	withIds: boolean
): { id: string; label: string }[] {
	if (withIds) return items.map((i) => ({ id: i.id, label: `${i.label} · ${i.id}` }));
	const seen = new Map<string, number>();
	return items.map((i) => {
		const n = (seen.get(i.label) ?? 0) + 1;
		seen.set(i.label, n);
		return n > 1 ? { id: i.id, label: `${i.label} (${n})` } : i;
	});
}
