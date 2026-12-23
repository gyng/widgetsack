// The Settings page (extracted from Canvas): the everyday settings, then the rest in sections that open
// in place. The prefs/handlers it surfaces stay owned by Canvas and arrive as grouped props; the only
// module calls it makes itself are the stateless overlay helpers (devtools / rescue / clipboard /
// launch at login). Lazy-loaded like the other studio panels (Canvas's lazy() block), so the overlay
// never fetches it.
import { GPU_FPS, GPU_SCALES } from '../core/gpuLimits';
import { useEffect, useState, type ReactNode } from 'react';
import type { Rect } from '../core/layout';
import type { ControlOverrides, Trigger } from '../core/controls';
import type { OverlayLayer, OverlayPrefs } from './canvas/overlayPrefs';
import {
	checkAppUpdate,
	copyToClipboard,
	isAutostartEnabled,
	openDevtools,
	rescueWindows,
	setAutostart
} from '../overlay';
import {
	appUpdateStore,
	getAppPrefs,
	getEditHotkey,
	openReleasePage,
	setEditHotkey,
	setUpdateCheck,
	useAppUpdate
} from '../appUpdate';
import { updateStatusLine } from '../core/updateNotice';
import { DEFAULT_EDIT_HOTKEY, editHotkeyOptions, type EditHotkeyStatus } from '../core/editHotkey';
import ControlsPanel from './ControlsPanel';
import DiagnosticsPanel from './DiagnosticsPanel';
import Select from './Select';
import McpSettingsPanel from './McpSettingsPanel';
import mascotUrl from '../../assets/mascot.png';
import { Action, Actions, Field, Head, Note, Switch } from '../studio/kit';
import { Fact, PageSection, useOpenSection } from './settingsRows';

// The overlay's window layer, in the shared vocabulary (never "WorkerW" on screen).
const OVERLAY_LAYER_LABEL: Record<OverlayLayer, string> = {
	bottom: 'Below windows',
	desktop: 'On desktop',
	top: 'Always on top',
	wallpaper: 'Behind desktop icons (experimental)'
};

export const OVERLAY_LAYER_OPTIONS: { value: OverlayLayer; label: string; hint?: string }[] = [
	{ value: 'bottom', label: OVERLAY_LAYER_LABEL.bottom, hint: 'default' },
	{ value: 'desktop', label: OVERLAY_LAYER_LABEL.desktop },
	{ value: 'top', label: OVERLAY_LAYER_LABEL.top },
	{ value: 'wallpaper', label: OVERLAY_LAYER_LABEL.wallpaper }
];

// What the chosen layer means, shown under the picker.
const OVERLAY_LAYER_HELP: Record<OverlayLayer, string> = {
	bottom: 'Behind apps, above desktop icons. Show Desktop hides the widgets.',
	desktop: 'Behind apps. Show Desktop keeps the widgets visible and clickable.',
	top: 'Above every other window.',
	wallpaper: 'Under the desktop icons. This Windows feature is experimental.'
};

// About → Updates: the backend's background checker (update.rs) keeps the last result and pushes
// new ones; `useAppUpdate` mirrors that here so the tab shows "vX available — Open release page"
// without a click. "Check for updates" still runs an on-demand check (its result is pushed into the
// same store so the badge / tray agree). There is no auto-installer — opening the release page in
// the browser is the whole affordance. Local state is only the in-flight / error status.
type AppUpdateState = { kind: 'idle' } | { kind: 'busy' } | { kind: 'error'; message: string };

function AppUpdateCheck() {
	const known = useAppUpdate();
	const [state, setState] = useState<AppUpdateState>({ kind: 'idle' });
	// The background check is opt-in (off by default): a periodic call to GitHub the user never
	// asked for. Read the persisted pref on mount; the toggle writes through and, when enabling,
	// the backend runs a check immediately.
	const [autoCheck, setAutoCheck] = useState<boolean | null>(null);
	useEffect(() => {
		let alive = true;
		getAppPrefs().then((p) => {
			if (alive) setAutoCheck(p.update_check);
		});
		return () => {
			alive = false;
		};
	}, []);
	const onToggleAuto = async (enabled: boolean) => {
		setAutoCheck(enabled); // optimistic
		try {
			setAutoCheck((await setUpdateCheck(enabled)).update_check);
		} catch (err) {
			setAutoCheck(!enabled);
			setState({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
		}
	};
	const onCheck = async () => {
		setState({ kind: 'busy' });
		try {
			appUpdateStore.set(await checkAppUpdate());
			setState({ kind: 'idle' });
		} catch (err) {
			setState({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
		}
	};
	return (
		<>
			<Field label="Check for updates automatically" help="Asks GitHub every 6 hours.">
				<Switch
					checked={autoCheck ?? false}
					disabled={autoCheck === null}
					onChange={(e) => void onToggleAuto(e.currentTarget.checked)}
				/>
			</Field>
			<div role="status">
				<Note>{updateStatusLine(known)}</Note>
			</div>
			{state.kind === 'error' && <Note tone="error">Update check failed: {state.message}</Note>}
			<Actions>
				{known?.updateAvailable && (
					<>
						<Action
							onClick={() => void openReleasePage(known.url)}
							title="Opens in your browser. Updates are not installed for you."
						>
							Open release page
						</Action>
						<Action tone="quiet" onClick={() => void copyToClipboard(known.url)}>
							Copy link
						</Action>
					</>
				)}
				<Action tone="quiet" disabled={state.kind === 'busy'} onClick={() => void onCheck()}>
					{state.kind === 'busy' ? 'Checking…' : 'Check for updates'}
				</Action>
			</Actions>
		</>
	);
}

// Startup → "launch at login". Self-contained (like AppUpdateCheck): reads the OS state on mount,
// toggles optimistically, then reconciles with the RE-READ state the helper returns — and when the
// write failed (a denied registry write, no plugin off-Windows, …) shows the reason under the box
// instead of silently reverting the tick.
function LaunchAtLogin() {
	const [enabled, setEnabled] = useState<boolean | null>(null);
	const [error, setError] = useState<string | null>(null);
	useEffect(() => {
		let alive = true;
		isAutostartEnabled().then((r) => {
			if (!alive) return;
			setEnabled(r.enabled);
			setError(r.error);
		});
		return () => {
			alive = false;
		};
	}, []);
	const onToggle = async (next: boolean) => {
		setEnabled(next); // optimistic
		setError(null);
		const r = await setAutostart(next);
		setEnabled(r.enabled); // the re-read state: a denied write reverts the tick
		setError(r.error);
	};
	return (
		<>
			<Field label="Open at login" help="Starts with widgets only. Open Studio from the tray.">
				<Switch
					checked={enabled ?? false}
					disabled={enabled === null}
					onChange={(e) => void onToggle(e.currentTarget.checked)}
				/>
			</Field>
			{error && <Note tone="error">Couldn’t change Open at login: {error}</Note>}
		</>
	);
}

// Startup → the global edit-mode shortcut. A preset picker (no free-text capture): the backend
// (hotkey.rs) validates, persists and re-registers it at once. The picker shows the backend's status
// on mount; a chord another app already owns comes back as a registration error (and no edit
// shortcut is active), and an invalid value is rejected without changing anything.
function EditHotkeySetting() {
	const [status, setStatus] = useState<EditHotkeyStatus | null>(null);
	const [error, setError] = useState<string | null>(null);
	useEffect(() => {
		let alive = true;
		void getEditHotkey().then((s) => {
			if (alive) setStatus(s);
		});
		return () => {
			alive = false;
		};
	}, []);
	// One change at a time: a second pick before the first lands could finish out of order.
	const [busy, setBusy] = useState(false);
	const onPick = async (hotkey: string) => {
		setError(null);
		setBusy(true);
		try {
			setStatus(await setEditHotkey(hotkey));
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err));
		} finally {
			setBusy(false);
		}
	};
	return (
		<>
			<Field
				label="Edit shortcut"
				help={
					status?.hotkey === DEFAULT_EDIT_HOTKEY
						? 'Edits widgets on the desktop, from any app. If AltGr no longer types ę or €, pick another.'
						: 'Edits widgets on the desktop, from any app.'
				}
			>
				{status ? (
					<Select
						value={status.hotkey}
						options={editHotkeyOptions(status.hotkey)}
						onChange={(v) => void onPick(v)}
						disabled={busy}
						searchable={false}
						aria-label="Edit mode shortcut"
					/>
				) : (
					<span>Unavailable</span>
				)}
			</Field>
			{error ? (
				<Note tone="error">Couldn’t change the edit shortcut: {error}</Note>
			) : (
				status?.error && (
					<Note tone="error">
						Couldn’t register {status.hotkey}: {status.error}. No edit shortcut is active.
					</Note>
				)
			)}
		</>
	);
}

// Where the page can be opened. 'display', 'overlay' and 'startup' are the everyday settings at the
// top; every other id is a section that opens. Ids are stable (Canvas state + e2e).
export const SETTINGS_TABS = [
	{ id: 'display', label: 'Monitor' },
	{ id: 'overlay', label: 'Overlay' },
	{ id: 'startup', label: 'Startup' },
	{ id: 'gpu', label: 'GPU effects' },
	{ id: 'controls', label: 'Shortcuts' },
	{ id: 'mcp', label: 'Agent connection (MCP)' },
	{ id: 'diagnostics', label: 'Diagnostics' },
	{ id: 'about', label: 'About' },
	{ id: 'danger', label: 'Danger zone' }
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number]['id'];
const REPO = 'github.com/gyng/widgetsack';

type Props = {
	tab: SettingsTab;
	onTab: (tab: SettingsTab) => void;
	// The monitor this layout drives + the stage view.
	display: {
		monName: string;
		monSize: { w: number; h: number };
		workArea: Rect;
		multiMonitor: boolean;
		zoom: number;
		fit: () => void;
	};
	// Theme: the all-monitors lock + the picker for the locked GLOBAL theme (or, when unlocked, this
	// monitor's own theme). `options` are pre-built {value,label} entries (default + built-ins + user).
	theme: {
		options: { value: string; label: string }[];
		selected: string;
		setTheme: (name: string) => void;
		lock: boolean;
		setLock: (lock: boolean) => void;
	};
	// Overlay: z-order/taskbar/developer prefs + the overlays' last layer-apply status line.
	overlay: {
		prefs: OverlayPrefs;
		setPrefs: (patch: Partial<OverlayPrefs>) => void;
		layerStatus: string;
	};
	// Shortcuts: pass-through props for ControlsPanel (the remap state lives in useControls).
	controls: {
		overrides: ControlOverrides;
		onRebind: (id: string, trigger: Trigger) => void;
		onReset: (id: string) => void;
		onResetAll: () => void;
	};
	appVersion: string | null;
	clearMonitor: () => void;
};

export default function StudioSettingsPanel({
	tab,
	onTab,
	display,
	theme,
	overlay,
	controls,
	appVersion,
	clearMonitor
}: Props) {
	const { monName, monSize, workArea, multiMonitor, zoom, fit } = display;
	const { prefs: overlayPrefs, setPrefs: setOverlayPrefs, layerStatus } = overlay;
	const { root, markClicked } = useOpenSection(tab);
	const layerFailed = /FAILED/.test(layerStatus);
	const section = (id: SettingsTab, children: ReactNode) => (
		<PageSection
			id={id}
			title={SETTINGS_TABS.find((t) => t.id === id)!.label}
			open={tab === id}
			onToggle={(open) => {
				markClicked(open ? id : 'display');
				onTab(open ? id : 'display');
			}}
		>
			{children}
		</PageSection>
	);
	return (
		<div ref={root} data-panel="settings">
			<div data-section="display">
				<Head title="Settings" />
				<Field label={theme.lock ? 'Theme' : `Theme for ${monName || 'this monitor'}`}>
					<Select
						value={theme.selected}
						options={theme.options}
						onChange={theme.setTheme}
						searchable={false}
						aria-label={theme.lock ? 'Theme for all monitors' : 'Theme for this monitor'}
					/>
				</Field>
				<Field label="One theme for all monitors">
					<Switch checked={theme.lock} onChange={(e) => theme.setLock(e.currentTarget.checked)} />
				</Field>
			</div>
			<div data-section="overlay">
				<Field label="Widget layer" help={OVERLAY_LAYER_HELP[overlayPrefs.overlayLayer]}>
					<Select
						value={overlayPrefs.overlayLayer}
						options={OVERLAY_LAYER_OPTIONS}
						onChange={(v) => setOverlayPrefs({ overlayLayer: v as OverlayLayer })}
						aria-label="Widget layer"
					/>
				</Field>
				{layerFailed && <Note tone="error">Couldn’t change the layer: {layerStatus}</Note>}
				<Field label="Keep clear of the taskbar">
					<Switch
						checked={overlayPrefs.respectWorkArea}
						onChange={(e) => setOverlayPrefs({ respectWorkArea: e.currentTarget.checked })}
					/>
				</Field>
			</div>
			<div data-section="startup">
				<LaunchAtLogin />
				<EditHotkeySetting />
			</div>
			<div data-section="gpu">
				<Field
					label="GPU effects frame rate"
					help="The most any GPU theme draws. Lower uses less power."
				>
					<Select
						value={String(overlayPrefs.gpuFps)}
						options={GPU_FPS.map((fps) => ({ value: String(fps), label: `${fps} fps` }))}
						onChange={(v) => setOverlayPrefs({ gpuFps: Number(v) })}
						aria-label="GPU effects frame rate"
					/>
				</Field>
				<Field
					label="GPU effects resolution"
					help="A share of the screen’s own. Lower is softer and uses less power. Text stays sharp, and at 75% so do still effects."
				>
					<Select
						value={String(overlayPrefs.gpuScale)}
						options={GPU_SCALES.map((k) => ({ value: String(k), label: `${k * 100}%` }))}
						onChange={(v) => setOverlayPrefs({ gpuScale: Number(v) })}
						aria-label="GPU effects resolution"
					/>
				</Field>
			</div>
			<Fact
				label="Monitor"
				help={multiMonitor && 'To move a widget to another monitor, right-click it.'}
			>
				<span
					className="st-mute"
					title={`Work area ${Math.round(workArea.w)}×${Math.round(workArea.h)}`}
				>
					{monName || 'Unnamed'}, {monSize.w}×{monSize.h}
				</span>
			</Fact>
			<Fact label="Layout view">
				<Action onClick={fit}>Fit to window ({Math.round(zoom * 100)}%)</Action>
			</Fact>

			<div className="st-sections">
				{section(
					'controls',
					<ControlsPanel
						overrides={controls.overrides}
						onRebind={controls.onRebind}
						onReset={controls.onReset}
						onResetAll={controls.onResetAll}
					/>
				)}
				{section('mcp', <McpSettingsPanel />)}
				{section(
					'diagnostics',
					<>
						<Field label="Developer mode" help="Shows ids and developer tools in menus.">
							<Switch
								checked={overlayPrefs.developerMode}
								onChange={(e) => setOverlayPrefs({ developerMode: e.currentTarget.checked })}
							/>
						</Field>
						<Field
							label="Windowed mode"
							help="Gives widget windows a title bar and a solid background, so you can inspect or reload them."
						>
							<Switch
								checked={overlayPrefs.debugWindowed}
								onChange={(e) => setOverlayPrefs({ debugWindowed: e.currentTarget.checked })}
							/>
						</Field>
						{layerStatus && !layerFailed && <Fact label="Widget layer">{layerStatus}</Fact>}
						<Fact
							label="Widgets don’t respond"
							help={
								<>
									Brings every widget window forward so you can click it.{' '}
									<code>Ctrl+Alt+Shift+E</code> does the same from any app.
								</>
							}
						>
							<Action onClick={() => void rescueWindows()}>Rescue all windows</Action>
						</Fact>
						{overlayPrefs.developerMode && (
							<Fact label="This window">
								<Action onClick={() => void openDevtools()}>Open developer tools</Action>
							</Fact>
						)}
						<DiagnosticsPanel appVersion={appVersion} />
					</>
				)}
				{section(
					'about',
					<>
						<img
							className="about-mascot"
							src={mascotUrl}
							alt="widgetsack mascot: a beckoning cat carrying a sack and a little CRT"
							width={88}
							height={88}
						/>
						<Fact label="Version">{appVersion ?? '…'}</Fact>
						<Fact label="License">MIT OR Apache-2.0</Fact>
						<Fact label={REPO}>
							<Action
								aria-label="Copy the source link"
								onClick={() => void copyToClipboard(`https://${REPO}`)}
							>
								Copy link
							</Action>
						</Fact>
						<AppUpdateCheck />
					</>
				)}
				{section(
					'danger',
					<>
						<Note>
							Removes every widget from this monitor. Ctrl+Z brings them back, until you open the
							widget builder or reload the layout.
						</Note>
						<Actions>
							<Action tone="danger" onClick={clearMonitor}>
								Clear this monitor
							</Action>
						</Actions>
					</>
				)}
			</div>
		</div>
	);
}
