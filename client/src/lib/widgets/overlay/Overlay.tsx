// A desktop overlay: one monitor's widgets, on a transparent window that lets clicks through. This is all
// that a passive overlay loads and runs. The editor for its on-desktop edit mode is a chunk of its own,
// loaded the first time that is switched on. It then works on the state and the stage held here, so no
// widget remounts when editing starts or stops.
import { openPanel, styledMonitor } from '../../core/editorMode';
import {
	lazy,
	Suspense,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	type HTMLAttributes
} from 'react';
import '../windowSetup';
import { toggleOverlayEdit } from '../../bridge/editMode';
import { shownLayout } from '../../bridge/layoutSwitch';
import { openSetup } from '../../bridge/setup';
import { followCovered, restingStore } from '../../bridge/resting';
import { connectTrayItems } from '../../bridge/trayItems';
import { currentWindowLabel } from '../../bridge/studioWindow';
import { disposalScope } from '../../core/disposalScope';
import { DEFAULT_MONITOR, type Rect } from '../../core/layout';
import { monitorHasWidgets, type Leaf } from '../../core/layoutTree';
import { isMacWebview } from '../../core/platform';
import { firstWidgets } from '../canvas/install';
import { createTelemetryHub } from '../../core/telemetry';
import {
	copyToClipboard,
	monitorParam,
	monitorWorkArea,
	reconcileOverlays,
	setMainWindowVisible
} from '../../overlay';
import { trayRegistry } from '../../tray/useTrayItem';
import DragSnapLayer from '../DragSnapLayer';
import ErrorBoundary from '../ErrorBoundary';
import StyleLayer from '../StyleLayer';
import { hidesInFullscreen, useOverlayPrefs } from '../canvas/overlayPrefs';
import { useControls } from '../canvas/useControls';
import { useEditorState } from '../canvas/useEditorState';
import { useKeyboard } from '../canvas/useKeyboard';
import { useLayoutDocument } from '../canvas/useLayoutDocument';
import { useThemeCss } from '../canvas/useThemeCss';
import { initPackages } from '../plugins/packages';
import Stage, { type StageEditing } from '../stage/Stage';
import { useStageLayout } from '../stage/useStageLayout';
import { useStageLook } from '../stage/useStageLook';
import { SetupContext, type OpenSetup } from '../setupContext';
import { TelemetryHubContext } from '../telemetryContext';
import { useWindowDiagnostics } from '../useWindowDiagnostics';
import { startMenuBarReadings } from './menuBarReadings';
import TrayWidgets from './TrayWidgets';
import { onMac } from '../../keyNames';
import { useOverlayInit } from './useOverlayInit';
import { insetVars } from './overlayPresentation';
import { useNativeGlass } from './useNativeGlass';
import { useOverlayWindow } from './useOverlayWindow';

const OverlayEditor = lazy(() => import('./OverlayEditor'));

/** What the editor puts on the stage, and the gestures it takes from around the widgets. */
export type EditingSurface = {
	editing: StageEditing;
	surface: Pick<HTMLAttributes<HTMLDivElement>, 'onMouseDown' | 'onContextMenu'>;
};

const PASSIVE = {
	studio: false,
	editMode: false,
	menuOpen: false,
	dirty: false,
	hasSelection: false,
	previewing: false
};
const nothingPending = async (): Promise<boolean> => true;

export default function Overlay() {
	const [hub] = useState(createTelemetryHub);
	const [monitorKey] = useState(() => monitorParam() ?? DEFAULT_MONITOR);
	const setUp = useCallback<OpenSetup>(
		(target) => openSetup('widget' in target ? { monitor: monitorKey, ...target } : target),
		[monitorKey]
	);
	// A new install shows its starter widgets on the primary monitor, until a layout loads.
	const seed = useMemo<Leaf[]>(() => (monitorParam() ? [] : firstWidgets()), []);
	const [state, dispatch] = useEditorState(false, seed);
	const { monitor, library, selectedTheme, tokenOverrides } = state;
	const { themeCss, themeRef, applyTheme, adoptTheme } = useThemeCss(selectedTheme);
	const editModeRef = useRef(false);
	// Editing is always of the monitor's own layout.
	const shownInstead = useCallback(async (key: string) => {
		const shown = editModeRef.current ? null : await shownLayout(key);
		return editModeRef.current ? null : shown;
	}, []);
	const layoutDocument = useLayoutDocument({
		state,
		myMonitor: monitorKey,
		dispatch,
		stateThemeRef: themeRef,
		adoptTheme,
		shownInstead
	});
	const { reloadLayout, retryLayout, monitorRef, insteadRef } = layoutDocument;
	const [prefs] = useOverlayPrefs();
	useWindowDiagnostics(hub, prefs.debugWindowed);
	// Enabled packages too: a widget here may use one's theme.
	useEffect(() => void initPackages(hub), [hub]);
	useEffect(() => {
		if (onMac && currentWindowLabel() === 'main') return startMenuBarReadings(hub);
	}, [hub]);

	// --- edit mode ---------------------------------------------------------------------------------
	const [editMode, setEditMode] = useState(false);
	// Loaded on first use and kept: it may still be writing the last edit when editing stops.
	const [editorLoaded, setEditorLoaded] = useState(false);
	const [editor, setEditor] = useState<EditingSurface | null>(null);
	const flushEditor = useRef<() => Promise<unknown>>(nothingPending);
	const flushPreviewWrite = useCallback(() => flushEditor.current(), []);
	const { overridesRef, reloadControls } = useControls();
	const overrides = useCallback(() => overridesRef.current, [overridesRef]);
	useKeyboard({
		studio: false,
		ctx: () => PASSIVE, // leaves only what works at any time; the editor has its own
		overrides,
		handlers: {
			'global.toggleEdit': () => {
				toggleOverlayEdit().catch((err) => console.warn('toggle_overlay_edit failed', err));
			}
		},
		nudge: () => undefined
	});

	// --- behind a full-screen app --------------------------------------------------------------------
	const [covered, setCovered] = useState(false);
	useEffect(() => {
		const scope = disposalScope((err) => console.warn('full-screen cleanup failed', err));
		followCovered(currentWindowLabel(), setCovered).then(scope.add, (err) =>
			console.warn('full-screen watch failed', err)
		);
		return () => scope.dispose();
	}, []);
	const resting = covered && hidesInFullscreen(prefs) && !editMode && !prefs.debugWindowed;
	useEffect(() => restingStore.set(resting), [resting]);

	// --- the stage ---------------------------------------------------------------------------------
	const surfaceRef = useRef<HTMLDivElement | null>(null);
	const worldRef = useRef<HTMLDivElement | null>(null);
	const [workArea, setWorkArea] = useState<Rect>({ x: 0, y: 0, w: 0, h: 0 });
	const updateWorkArea = useCallback(async () => {
		const area = await monitorWorkArea();
		setWorkArea(area ?? { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight });
	}, []);
	useEffect(() => {
		const onResize = () => void updateWorkArea();
		window.addEventListener('resize', onResize);
		return () => window.removeEventListener('resize', onResize);
	}, [updateWorkArea]);
	/** A group whose parts are being edited keeps its place on the desktop. */
	const panel = openPanel(state.mode);
	const layout = useStageLayout({
		hub,
		monitor,
		library,
		worldRef,
		workArea,
		conditionsActive: !editMode
	});
	const [nativeGlass, setNativeGlass] = useState(() => isMacWebview(navigator.userAgent));
	const styled = useMemo(() => styledMonitor(state.mode, monitor), [state.mode, monitor]);
	const fullLook = useStageLook({
		monitor: styled,
		library,
		selectedTheme,
		themeCss,
		tokenOverrides,
		prefs,
		showBackground: prefs.overlayLayer !== 'top',
		nativeGlass
	});
	const look = useMemo(
		() => (resting ? { ...fullLook, gpu: null, glass: [] } : fullLook),
		[fullLook, resting]
	);
	useEffect(() => {
		const scope = disposalScope((err) => console.warn('tray items cleanup failed', err));
		connectTrayItems(trayRegistry).then(scope.add, (err) => console.warn('tray items failed', err));
		return () => scope.dispose();
	}, []);
	useNativeGlass({
		on: look.nativeGlass,
		editMode,
		worldRef,
		onMissing: useCallback(() => setNativeGlass(false), [])
	});

	// --- the window --------------------------------------------------------------------------------
	const { syncRects, reapplyPresentation } = useOverlayWindow({
		editMode,
		editModeRef,
		prefs,
		layout,
		worldRef,
		resting,
		themeCss
	});
	const syncPrimaryOverlays = useCallback(async () => {
		await reconcileOverlays();
		await setMainWindowVisible(monitorHasWidgets(monitorRef.current));
	}, [monitorRef]);
	const setEdit = useCallback(
		async (on: boolean) => {
			const was = editModeRef.current;
			editModeRef.current = on;
			// A saved layout that shows in place of this monitor's own makes way for it first.
			if (on && insteadRef.current && !(await reloadLayout())) {
				console.warn('could not read the layout to edit');
				editModeRef.current = false;
				return;
			}
			// Switched off again in the meantime.
			if (on !== editModeRef.current) return;
			// Revert goes back to how it was when editing began. Edits save themselves, so without this it
			// would undo an earlier session's too.
			if (on && !was) {
				dispatch({ type: 'resetHistory' });
				dispatch({ type: 'setBaseline' });
			}
			setEditMode(on);
			if (on) setEditorLoaded(true);
			syncRects();
			// Back to the saved layout, once the last edit is in the file.
			if (!on && was && (await shownInstead(monitorKey)) && (await flushPreviewWrite()) !== false) {
				await reloadLayout();
				syncRects();
				if (!monitorParam()) await syncPrimaryOverlays();
			}
		},
		[
			dispatch,
			syncRects,
			insteadRef,
			reloadLayout,
			shownInstead,
			monitorKey,
			flushPreviewWrite,
			syncPrimaryOverlays
		]
	);
	useOverlayInit({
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
		setEdit,
		flushPreviewWrite,
		reapplyPresentation
	});

	return (
		<TelemetryHubContext.Provider value={hub}>
			<div
				className={editMode ? 'canvas edit' : resting ? 'canvas resting' : 'canvas'}
				ref={surfaceRef}
				style={
					editMode
						? insetVars(workArea, { w: window.innerWidth, h: window.innerHeight })
						: undefined
				}
				{...(editMode ? editor?.surface : undefined)}
			>
				<StyleLayer css={look.styleCss} />
				<SetupContext.Provider value={editMode ? null : setUp}>
					<Stage
						hub={hub}
						monitorKey={monitorKey}
						monitor={monitor}
						library={library}
						layout={layout}
						look={look}
						worldRef={worldRef}
						frameId={panel?.id}
						frame={panel?.rect ?? (prefs.respectWorkArea ? workArea : undefined)}
						editing={editMode ? (editor?.editing ?? null) : null}
					/>
				</SetupContext.Provider>
				{editorLoaded && (
					<ErrorBoundary label="Editor" resetKey={editMode} onCopy={copyToClipboard}>
						<Suspense fallback={null}>
							<OverlayEditor
								active={editMode}
								hub={hub}
								monitorKey={monitorKey}
								state={state}
								dispatch={dispatch}
								document={layoutDocument}
								layout={layout}
								workArea={workArea}
								surfaceRef={surfaceRef}
								worldRef={worldRef}
								overrides={overrides}
								developer={prefs.developerMode}
								flushRef={flushEditor}
								onSurface={setEditor}
							/>
						</Suspense>
					</ErrorBoundary>
				)}
			</div>
			{currentWindowLabel() === 'main' && <TrayWidgets />}
			{/* Landing zones for the windows of other apps. */}
			<DragSnapLayer />
		</TelemetryHubContext.Provider>
	);
}
