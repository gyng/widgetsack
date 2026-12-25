// Studio's full pages: everything that isn't about the canvas. Stays mounted while the canvas shows,
// because a page keeps what was typed or reported on it while the user looks elsewhere.
import { keys } from '../keyNames';
import { getVersion } from '@tauri-apps/api/app';
import { listen } from '@tauri-apps/api/event';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type RefObject } from 'react';
import { EVENTS } from '../bridge/contract';
import {
	BUILTIN_THEMES,
	builtinGroupLabel,
	builtinGroups,
	builtinName
} from '../core/builtinThemes';
import type { Rect } from '../core/layout';
import { emptyRoot, type MonitorLayout } from '../core/layoutTree';
import { sourceCatalogIds } from '../core/plugin';
import { collectSensorRefs, sensorActivity } from '../core/sensorActivity';
import { SYSTEM_GROUP } from '../core/sensorList';
import { sensorCatalog } from '../core/sensors';
import type { TelemetryHub } from '../core/telemetry';
import { themeOptionEdit, themeSettings } from '../core/themeOptions';
import { copyToClipboard } from '../overlay';
import ErrorBoundary from '../widgets/ErrorBoundary';
import type { SettingsTab } from '../widgets/StudioSettingsPanel';
import type { OverlayPrefs } from '../widgets/canvas/overlayPrefs';
import type { EditorState, MonitorOption } from '../widgets/canvas/types';
import { useAutoTheme } from '../widgets/canvas/useAutoTheme';
import { useBackground } from '../widgets/canvas/useBackground';
import type { Controls } from '../widgets/canvas/useControls';
import type { EditorOps } from '../widgets/canvas/useEditorModel';
import { useSacks } from '../widgets/canvas/useSacks';
import { useSavedLayouts } from '../widgets/canvas/useSavedLayouts';
import type { Themes } from '../widgets/canvas/useThemes';
import type { LayoutOp } from '../widgets/ops';
import { pluginSensorNames, type Plugin } from '../widgets/plugin';
import { refreshPackages } from '../widgets/plugins/packages';
import type { StageLook } from '../widgets/stage/useStageLook';
import type { StudioNav } from './useStudioNav';

const ThemesPage = lazy(() => import('./pages/ThemesPage'));
const SensorsPage = lazy(() => import('./pages/SensorsPage'));
const SavedSharedPage = lazy(() => import('./pages/SavedSharedPage'));
const StudioSettingsPanel = lazy(() => import('../widgets/StudioSettingsPanel'));
const BackgroundPanel = lazy(() => import('../widgets/BackgroundPanel'));
const PluginsPanel = lazy(() => import('../widgets/PluginsPanel'));

type Props = {
	/** A page shows, rather than the canvas. */
	open: boolean;
	nav: StudioNav;
	openSettings: (tab: SettingsTab) => void;
	hub: TelemetryHub;
	plugins: Plugin[];
	state: EditorState;
	editingDefId: string | null;
	monitorRef: RefObject<MonitorLayout>;
	monitor: { key: string; name: string; size: { w: number; h: number } };
	monitors: MonitorOption[];
	workArea: Rect;
	view: { zoom: number; fit: () => void };
	look: StageLook;
	themes: Themes;
	prefs: OverlayPrefs;
	setPrefs: (patch: Partial<OverlayPrefs>) => void;
	controls: Controls;
	ops: EditorOps;
	onOp: (op: LayoutOp) => void;
};

/** How the last overlay to change its window layer got on, for Settings. */
function useLayerStatus(): string {
	const [status, setStatus] = useState('');
	useEffect(() => {
		const listening = listen<{ layer: string; ok: boolean; detail: string; label: string }>(
			EVENTS.overlayLayerStatus,
			({ payload: { layer, ok, detail, label } }) =>
				setStatus(`${label}: ${layer} — ${ok ? 'ok' : 'FAILED'} (${detail})`)
		);
		return () => void listening.then((stop) => stop()).catch(() => undefined);
	}, []);
	return status;
}

export default function StudioPages(props: Props) {
	const { open, nav, hub, state, themes, look, ops, onOp, monitorRef, editingDefId } = props;
	const { section } = nav;
	const { monitor, library, selectedTheme, tokenOverrides } = state;
	const { dispatch, commitOp, openLayout } = ops;
	const { themeList, themeLabel, setTheme, userThemeSwatches } = themes;

	const [appVersion, setAppVersion] = useState<string | null>(null);
	useEffect(() => {
		getVersion()
			.then(setAppVersion)
			.catch(() => undefined);
	}, []);
	const layerStatus = useLayerStatus();
	// A package folder dropped in since launch shows up without a restart.
	useEffect(() => {
		if (section === 'plugins') void refreshPackages();
	}, [section]);

	const background = useBackground({ navSection: section, monitor, handleOp: onOp });
	const autoTheme = useAutoTheme({
		bg: background.bg,
		resolveWallpaper: look.resolveWallpaper,
		applyTokens: (tokens) => onOp({ op: 'setTokens', tokens })
	});
	const sacks = useSacks({
		navSection: section,
		editingDefId,
		monitorKey: props.monitor.key,
		selectedTheme,
		library,
		tokenOverrides,
		commitOp,
		themes
	});
	const saved = useSavedLayouts({ navSection: section, editingDefId, monitorRef, openLayout });

	// Which plugin each sensor comes from, and which widgets keep it running with Studio closed. Worked out
	// while the page is open, so a plugin connected since launch is named too.
	const onSensors = section === 'sensors';
	const plugged = useMemo(() => (onSensors ? pluginSensorNames() : null), [onSensors]);
	const sensorRefs = useMemo(
		() =>
			collectSensorRefs(onSensors ? [{ key: props.monitor.key, layout: monitor }] : [], library),
		[onSensors, props.monitor.key, monitor, library]
	);
	const activityFor = useCallback(
		(id: string) => sensorActivity(id, sensorRefs.get(id)),
		[sensorRefs]
	);

	const themeOptions = useMemo(() => {
		const options = [
			{ value: '', label: 'Default' },
			...BUILTIN_THEMES.map((t) => ({ value: builtinName(t.id), label: t.name })),
			...themeList.map((name) => ({ value: name, label: name }))
		];
		// Gone from the folder, but still the one selected.
		if (!options.some((o) => o.value === selectedTheme))
			options.push({ value: selectedTheme, label: themeLabel(selectedTheme) });
		return options;
	}, [themeList, selectedTheme, themeLabel]);
	const setThemeLock = (themeLock: boolean) => {
		dispatch({ type: 'patch', patch: { themeLock } });
		commitOp(() => ({})); // the theme isn't part of the layout: this only writes it
	};
	const clearMonitor = () => {
		if (
			window.confirm(
				`Remove all widgets on this monitor?\n\nThe desktop overlay changes immediately. Press ${keys('Ctrl+Z')} to undo before you open the widget editor or reload the layout.`
			)
		)
			commitOp(() => ({
				monitor: { root: emptyRoot(), floating: [] },
				selectedId: null,
				selectedIds: []
			}));
	};

	if (!open) return null;
	const clearTokens = () => onOp({ op: 'clearTokens' });
	const pages: Partial<Record<typeof section, () => React.ReactNode>> = {
		themes: () => (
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
					userThemes: themeList.map((name) => ({
						value: name,
						label: name,
						swatch: userThemeSwatches[name],
						note: userThemeSwatches[name]?.moves ? 'Always moving' : undefined
					})),
					active: selectedTheme,
					onPick: setTheme,
					onEdit: themes.openThemeEditor,
					onDuplicate: themes.duplicateTheme,
					onDelete: themes.deleteTheme
				}}
				gpu={look.gpu}
				hiddenByLayer={props.prefs.overlayLayer === 'top' && look.gpu?.kind === 'custom'}
				onWidgetLayer={() => props.openSettings('overlay')}
				onGpuLimits={() => props.openSettings('gpu')}
				options={{
					overrides: tokenOverrides,
					settings: themeSettings(look.composedTheme),
					onOption: (option, value) =>
						onOp({
							op: 'setTokens',
							tokens: themeOptionEdit(tokenOverrides, option, value),
							coalesce: `theme:${option}` // a slider sends every step
						}),
					onSetting: (key, value) => onOp({ op: 'setToken', key, value })
				}}
				onEditCss={() => void themes.openThemeEditor()}
				autoTheme={autoTheme}
				tokens={{
					values: tokenOverrides,
					onApplyPresentation: (presentation, tokens) =>
						onOp({ op: 'applyWidgetDesign', ids: null, presentation, tokens }),
					onApply: (tokens) => onOp({ op: 'setTokens', tokens }),
					onSet: (key, value) => onOp({ op: 'setToken', key, value }),
					onClear: clearTokens,
					clearTitle: 'Remove every token override and fall back to the selected theme'
				}}
			/>
		),
		background: () => (
			<BackgroundPanel {...background} autoTheme={autoTheme} onClearTokens={clearTokens} />
		),
		sensors: () => (
			<SensorsPage
				hub={hub}
				ids={sensorCatalog([...hub.sensorIds(), ...sourceCatalogIds()])}
				groupFor={(id) => plugged?.get(id) ?? SYSTEM_GROUP}
				activityFor={activityFor}
			/>
		),
		plugins: () => (
			<PluginsPanel
				hub={hub}
				plugins={props.plugins}
				selectedId={nav.pluginId}
				onSelect={nav.setPluginId}
			/>
		),
		sacks: () => (
			<SavedSharedPage
				layouts={{
					layoutNames: saved.layoutNames,
					status: saved.status,
					onSave: (name) => void saved.saveCurrentLayout(name),
					onLoad: (name) => void saved.loadSavedLayout(name),
					onDelete: (name) => void saved.deleteSavedLayout(name)
				}}
				sacks={{
					infos: sacks.sackInfos,
					exportName: sacks.exportName,
					onExportName: sacks.setExportName,
					exportNameError: sacks.exportNameError,
					notice: sacks.notice,
					onExport: () => void sacks.exportSack(),
					onImport: (name) => void sacks.importSack(name),
					onOpenFolder: () => void sacks.revealSacksDir()
				}}
			/>
		),
		settings: () => (
			<StudioSettingsPanel
				tab={nav.settingsTab}
				onTab={nav.setSettingsTab}
				display={{
					monName: props.monitor.name,
					monSize: props.monitor.size,
					workArea: props.workArea,
					multiMonitor: props.monitors.length > 1,
					...props.view
				}}
				theme={{
					options: themeOptions,
					selected: selectedTheme,
					setTheme,
					lock: state.themeLock,
					setLock: setThemeLock
				}}
				overlay={{ prefs: props.prefs, setPrefs: props.setPrefs, layerStatus }}
				controls={{
					overrides: props.controls.overrides,
					onRebind: (id, trigger) => props.controls.setOverride(id, { triggers: [trigger] }),
					onReset: props.controls.resetOverride,
					onResetAll: props.controls.resetAll
				}}
				appVersion={appVersion}
				clearMonitor={clearMonitor}
			/>
		)
	};
	return (
		<main className="st-page" data-page={section}>
			<ErrorBoundary label="Page" resetKey={section} onCopy={copyToClipboard}>
				<Suspense fallback={<p className="st-mute">Loading…</p>}>{pages[section]?.()}</Suspense>
			</ErrorBoundary>
		</main>
	);
}
