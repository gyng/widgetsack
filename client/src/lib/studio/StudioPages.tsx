// Studio's full pages: everything that isn't about the canvas. Stays mounted while the canvas shows,
// because a page keeps what was typed or reported on it while the user looks elsewhere.
import { listen } from '@tauri-apps/api/event';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type RefObject } from 'react';
import { EVENTS } from '../bridge/contract';
import { builtinGroupLabel, builtinGroups, builtinName } from '../core/builtinThemes';
import type { InboxItem } from '../core/inbox';
import type { MonitorLayout } from '../core/layoutTree';
import { sourceCatalogIds } from '../core/plugin';
import { collectSensorRefs, sensorActivity } from '../core/sensorActivity';
import { SYSTEM_GROUP } from '../core/sensorList';
import type { Solved } from '../core/solve';
import { sensorCatalog } from '../core/sensors';
import type { TelemetryHub } from '../core/telemetry';
import { themeOptionEdit, themeSettings } from '../core/themeOptions';
import { copyToClipboard } from '../overlay';
import ErrorBoundary from '../widgets/ErrorBoundary';
import type { SettingsTab } from '../widgets/canvas/settingsPages';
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
import { SECTIONS } from '../widgets/canvas/studioSections';
import { Head, Loading } from './kit';
import MonitorPicker from './MonitorPicker';
import { useAppVersion } from './useAppVersion';
import type { SwitchLanguage } from './useLanguageSwitch';
import type { StudioNav } from './useStudioNav';

const ThemesPage = lazy(() => import('./pages/ThemesPage'));
const SensorsPage = lazy(() => import('./pages/SensorsPage'));
const SavedSharedPage = lazy(() => import('./pages/SavedSharedPage'));
const StudioSettingsPanel = lazy(() => import('../widgets/StudioSettingsPanel'));
const InboxPage = lazy(() => import('./pages/InboxPage'));
const McpSettingsPanel = lazy(() => import('../widgets/McpSettingsPanel'));
const BackgroundPanel = lazy(() => import('../widgets/BackgroundPanel'));
const PluginsPanel = lazy(() => import('../widgets/PluginsPanel'));

type Props = {
	/** A page shows, rather than the canvas. */
	open: boolean;
	nav: StudioNav;
	inbox: InboxItem[];
	openSettings: (tab: SettingsTab) => void;
	hub: TelemetryHub;
	plugins: Plugin[];
	state: EditorState;
	solved: Solved;
	editingDefId: string | null;
	monitorRef: RefObject<MonitorLayout>;
	monitor: { key: string; name: string; size: { w: number; h: number } };
	monitors: MonitorOption[];
	onMonitor: (key: string) => void;
	look: StageLook;
	themes: Themes;
	prefs: OverlayPrefs;
	setPrefs: (patch: Partial<OverlayPrefs>) => void;
	controls: Controls;
	onLanguage: SwitchLanguage;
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
	const { themeList, setTheme, userThemeSwatches } = themes;

	const appVersion = useAppVersion();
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
	const saved = useSavedLayouts({
		navSection: section,
		editingDefId,
		monitorRef,
		library,
		openLayout
	});

	// Which plugin each sensor comes from, and which widgets keep it running with Studio closed. Worked out
	// while the page is open, so a plugin connected since launch is named too.
	const onSensors = section === 'sensors';
	const plugged = useMemo(() => (onSensors ? pluginSensorNames() : null), [onSensors]);
	const sensorRefs = useMemo(
		() =>
			collectSensorRefs(
				onSensors ? [{ key: props.monitor.key, layout: monitor, solved: props.solved }] : [],
				library
			),
		[onSensors, props.monitor.key, monitor, library, props.solved]
	);
	const activityFor = useCallback(
		(id: string) => sensorActivity(id, sensorRefs.get(id)),
		[sensorRefs]
	);

	const setThemeLock = (themeLock: boolean) => {
		// What every monitor showed so far is what the others go on showing.
		const patch = themeLock ? { themeLock } : { themeLock, globalTheme: state.selectedTheme };
		dispatch({ type: 'patch', patch });
		commitOp(() => ({})); // the theme isn't part of the layout: this only writes it
	};
	if (!open) return null;
	const picker = (
		<MonitorPicker value={props.monitor.key} monitors={props.monitors} onChange={props.onMonitor} />
	);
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
				lock={
					props.monitors.length > 1 || !state.themeLock
						? { on: state.themeLock, onChange: setThemeLock, monitor: props.monitor.name }
						: null
				}
				picker={state.themeLock ? null : picker}
				gpu={look.gpu}
				hiddenByLayer={props.prefs.overlayLayer === 'top' && look.gpu?.kind === 'custom'}
				onWidgetLayer={() => props.openSettings('general')}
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
			<BackgroundPanel
				{...background}
				picker={picker}
				autoTheme={autoTheme}
				onClearTokens={clearTokens}
			/>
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
				monitors={props.monitors}
				layouts={{
					layoutNames: saved.layoutNames,
					pictures: saved.pictures,
					status: saved.status,
					onSave: (name) => void saved.saveCurrentLayout(name),
					onExport: (name) => void saved.exportCurrentLayout(name),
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
		inbox: () => (
			<InboxPage
				items={props.inbox}
				onOpen={(place) => {
					if (place === 'general') return props.openSettings('general');
					nav.setPluginId(place === 'plugins' ? null : place.plugin);
					nav.setSection('plugins');
				}}
			/>
		),
		mcp: () => (
			<div data-panel="mcp">
				<Head title="MCP" />
				<McpSettingsPanel />
			</div>
		),
		settings: () => (
			<StudioSettingsPanel
				tab={nav.settingsTab}
				overlay={{ prefs: props.prefs, setPrefs: props.setPrefs, layerStatus }}
				controls={{
					overrides: props.controls.overrides,
					onRebind: (id, trigger) => props.controls.setOverride(id, { triggers: [trigger] }),
					onReset: props.controls.resetOverride,
					onResetAll: props.controls.resetAll
				}}
				appVersion={appVersion}
				onLanguage={props.onLanguage}
				onOpen={(place) => {
					if (place === 'layer') return props.openSettings('general');
					if (place === 'plugins') nav.setPluginId(null);
					nav.setSection(place);
				}}
			/>
		)
	};
	// A Settings page has a title of its own.
	const name = section === 'settings' ? null : SECTIONS.find((s) => s.id === section)?.label;
	return (
		<main
			className="st-page"
			data-page={section}
			key={section === 'settings' ? nav.settingsTab : section} // starts at the top
		>
			<ErrorBoundary label="Page" resetKey={section} onCopy={copyToClipboard}>
				<Suspense
					fallback={
						<>
							{/* The title is where it will be, so that nothing moves. */}
							{name && <Head title={name} />}
							<Loading>{name ?? 'the settings'}</Loading>
						</>
					}
				>
					{pages[section]?.()}
				</Suspense>
			</ErrorBoundary>
		</main>
	);
}
