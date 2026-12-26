// Settings, one page at a time; the left column lists the pages (canvas/settingsPages.ts). The
// prefs/handlers it surfaces stay owned by Studio and arrive as grouped props; the only
// module calls it makes itself are the stateless overlay helpers (devtools / rescue / clipboard /
// launch at login). Lazy-loaded like the other studio panels (studio/StudioPages.tsx), so the overlay
// never fetches it.
import { t } from '../core/i18n';
import { GPU_FPS, GPU_SCALES } from '../core/gpuLimits';
import { desktopWords } from '../core/platform';
import { anyAppKeys, onMac } from '../keyNames';
import { useEffect, useState, type ReactNode } from 'react';
import type { ControlOverrides, Trigger } from '../core/controls';
import { hidesInFullscreen, type OverlayLayer, type OverlayPrefs } from './canvas/overlayPrefs';
import { settingsTitle, type SettingsTab } from './canvas/settingsPages';
import { checkAppUpdate, copyToClipboard, openDevtools, rescueWindows } from '../overlay';
import {
	appUpdateStore,
	putUpdateAside,
	getAppPrefs,
	getEditHotkey,
	openReleasePage,
	setEditHotkey,
	setUpdateCheck,
	useAppUpdate
} from '../appUpdate';
import { updateStatusLine } from '../core/updateNotice';
import { DEFAULT_EDIT_HOTKEY, editHotkeyOptions, type EditHotkeyStatus } from '../core/editHotkey';
import ActiveTrayItems from './ActiveTrayItems';
import ClaudeLogin from './ClaudeLogin';
import TrayAdder from './TrayAdder';
import ControlsPanel from './ControlsPanel';
import DiagnosticsPanel from './DiagnosticsPanel';
import LanguageSetting from './LanguageSetting';
import type { SwitchLanguage } from '../studio/useLanguageSwitch';
import LaunchAtLogin from './LaunchAtLogin';
import ReportProblem from './ReportProblem';
import Select from './Select';
import StreamDeckSettings from './StreamDeckSettings';
import MenuBarSettings from './MenuBarSettings';
import mascotUrl from '../../assets/mascot.png';
import {
	Action,
	Actions,
	Field,
	Head,
	Item,
	Label,
	Note,
	Radios,
	ScreenPicture,
	Section,
	Switch
} from '../studio/kit';
import { Fact } from './settingsRows';

// The overlay's window layer, in the shared vocabulary (never "WorkerW" on screen).
const OVERLAY_LAYER_LABEL: Record<OverlayLayer, string> = {
	bottom: 'Below windows',
	desktop: 'On desktop',
	top: 'Always on top',
	wallpaper: 'Behind desktop icons (experimental)'
};

const words = desktopWords(onMac);

const WIDGET = <rect x="8" y="10" width="26" height="16" rx="2" />;
/** An app window, hiding what is behind it. */
const APP = (
	<g stroke="currentColor">
		<rect x="22.5" y="15.5" width="34" height="19" rx="2" fill="var(--ui-bg)" />
		<path d="M22.5 20.5H56.5" />
	</g>
);
/** Desktop icons, with a gap around each. */
const ICONS = (
	<g stroke="var(--ui-bg)" strokeWidth="2">
		<rect x="13" y="6" width="9" height="9" rx="2" />
		<rect x="13" y="19" width="9" height="9" rx="2" />
	</g>
);
const LAYER_PICTURE: Record<OverlayLayer, ReactNode> = {
	bottom: (
		<>
			<g opacity="0.5">{WIDGET}</g>
			{APP}
		</>
	),
	// Show Desktop has put the window away.
	desktop: (
		<>
			<rect
				x="22.5"
				y="15.5"
				width="34"
				height="19"
				rx="2"
				fill="none"
				stroke="currentColor"
				strokeDasharray="2 3"
			/>
			<g opacity="0.5">{WIDGET}</g>
		</>
	),
	top: (
		<>
			{APP}
			<g color="var(--st-mute)">{WIDGET}</g>
		</>
	),
	wallpaper: (
		<>
			<g opacity="0.5">{WIDGET}</g>
			{ICONS}
		</>
	)
};
const LAYERS = (['desktop', 'bottom', 'top', 'wallpaper'] as const).map((value) => ({
	value,
	label: OVERLAY_LAYER_LABEL[value],
	help: words.layers[value],
	picture: <ScreenPicture>{LAYER_PICTURE[value]}</ScreenPicture>
}));

// General → Updates: the backend's background checker (update.rs) keeps the last result and pushes
// new ones; `useAppUpdate` mirrors that here so the page shows "vX available — Open release page"
// without a click. "Check for updates" still runs an on-demand check (its result is pushed into the
// same store so the badge / tray agree). There is no auto-installer — opening the release page in
// the browser is the whole affordance. Local state is only the in-flight / error status.
type AppUpdateState = { kind: 'idle' } | { kind: 'busy' } | { kind: 'error'; message: string };

function AppUpdateCheck() {
	const known = useAppUpdate();
	const [state, setState] = useState<AppUpdateState>({ kind: 'idle' });
	// Read the persisted pref on mount; the toggle writes through and, when enabling, the backend
	// runs a check immediately. Turning it off also closes the notice about a version already found.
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
		if (!enabled && known) putUpdateAside(known.latest);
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
			<Field
				label="Check for updates automatically"
				help="Asks GitHub every 6 hours, and tells you in Studio when there is a new version."
			>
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

// Startup → the global edit-mode shortcut. A preset picker (no free-text capture): the backend
// (hotkey.rs) validates, persists and re-registers it at once. The picker shows the backend's status
// on mount; a chord another app already owns comes back as a registration error (and no edit
// shortcut is active), and an invalid value is rejected without changing anything.
function EditHotkeySetting() {
	const [status, setStatus] = useState<EditHotkeyStatus | null>(null);
	const [unreadable, setUnreadable] = useState(false);
	const [error, setError] = useState<string | null>(null);
	useEffect(() => {
		let alive = true;
		void getEditHotkey().then((s) => {
			if (!alive) return;
			setStatus(s);
			setUnreadable(!s);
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
					!onMac && status?.hotkey === DEFAULT_EDIT_HOTKEY
						? 'Edits widgets on the desktop, from any app. If AltGr no longer types ę or €, pick another.'
						: 'Edits widgets on the desktop, from any app.'
				}
			>
				{status ? (
					<Select
						value={status.hotkey}
						options={editHotkeyOptions(status.hotkey, onMac).map((o) => ({
							...o,
							label: anyAppKeys(o.label)
						}))}
						onChange={(v) => void onPick(v)}
						disabled={busy}
						searchable={false}
						aria-label="Edit mode shortcut"
					/>
				) : (
					<span className="st-mute">{unreadable ? 'Couldn’t be read' : ''}</span>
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

const REPO = 'github.com/gyng/widgetsack';

type Props = {
	tab: SettingsTab;
	// z-order/taskbar/GPU/developer prefs + the overlays' last layer-apply status line.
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
	onLanguage: SwitchLanguage;
	/** Help: go to where something is put right. */
	onOpen: (place: HelpPlace) => void;
};

export default function StudioSettingsPanel(props: Props) {
	const { tab, overlay, controls, appVersion, onLanguage, onOpen } = props;
	const pages: Record<SettingsTab, () => ReactNode> = {
		general: () => (
			<>
				<LanguageSetting onChoose={onLanguage} />
				<General {...overlay} />
			</>
		),
		gpu: () => <GpuLimits {...overlay} />,
		menubar: () => (
			<>
				{onMac && <MenuBarSettings />}
				<TrayAdder />
				<ActiveTrayItems />
			</>
		),
		controls: () => <ControlsPanel {...controls} />,
		streamdeck: () => <StreamDeckSettings />,
		help: () => <Help {...overlay} appVersion={appVersion} onOpen={onOpen} />,
		about: () => <About appVersion={appVersion} />
	};
	return (
		<div data-panel="settings" data-tab={tab}>
			<Head title={settingsTitle(tab)} />
			{pages[tab]()}
		</div>
	);
}

const layerFailed = (status: string) => status.includes('FAILED');

function General({ prefs, setPrefs, layerStatus }: Props['overlay']) {
	return (
		<>
			<Label>Desktop</Label>
			<Radios
				label="Widget layer"
				value={prefs.overlayLayer}
				options={LAYERS}
				onChange={(overlayLayer) => setPrefs({ overlayLayer })}
			/>
			{layerFailed(layerStatus) && (
				<Note tone="error">Couldn’t change the layer: {layerStatus}</Note>
			)}
			<Field label={words.workArea}>
				<Switch
					checked={prefs.respectWorkArea}
					onChange={(e) => setPrefs({ respectWorkArea: e.currentTarget.checked })}
				/>
			</Field>
			{!onMac && (
				<Field
					label="Hide widgets behind full-screen apps"
					help="While a game or video fills a monitor, the widgets on it hide and stop using the computer."
				>
					<Switch
						checked={hidesInFullscreen(prefs)}
						onChange={(e) => setPrefs({ hideInFullscreen: e.currentTarget.checked })}
					/>
				</Field>
			)}
			<EditHotkeySetting />
			<Label>Startup</Label>
			<LaunchAtLogin />
			{onMac && <ClaudeLogin />}
			<Label>Updates</Label>
			<AppUpdateCheck />
		</>
	);
}

function GpuLimits({ prefs, setPrefs }: Props['overlay']) {
	return (
		<>
			<Note>Limits for themes that draw with the graphics card. Lower uses less power.</Note>
			<Field label="Frame rate" help="The most any theme draws.">
				<Select
					value={String(prefs.gpuFps)}
					options={GPU_FPS.map((fps) => ({ value: String(fps), label: `${fps} fps` }))}
					onChange={(v) => setPrefs({ gpuFps: Number(v) })}
					aria-label="GPU effects frame rate"
				/>
			</Field>
			<Field
				label="Resolution"
				help="A share of the screen’s own. Lower is softer. Text stays sharp, and at 75% so do still effects."
			>
				<Select
					value={String(prefs.gpuScale)}
					options={GPU_SCALES.map((k) => ({ value: String(k), label: `${k * 100}%` }))}
					onChange={(v) => setPrefs({ gpuScale: Number(v) })}
					aria-label="GPU effects resolution"
				/>
			</Field>
		</>
	);
}

/** A part of Studio that Help sends someone to. */
export type HelpPlace = 'layer' | 'sensors' | 'plugins' | 'inbox';

const DOCS = `https://${REPO}/blob/main/docs`;
const GUIDES = [
	['Getting started', 'getting-started.md'],
	['Layout and your own widgets', 'studio-workflows.md'],
	['Every widget and its settings', 'widgets.md'],
	[t('Themes'), 'theming.md'],
	['Build with an AI agent', 'mcp.md']
];

function Help({
	prefs,
	setPrefs,
	layerStatus,
	appVersion,
	onOpen
}: Props['overlay'] & Pick<Props, 'appVersion' | 'onOpen'>) {
	const to = (place: HelpPlace, label: string) => (
		<Action onClick={() => onOpen(place)}>{label}</Action>
	);
	return (
		<>
			<Label>Fix a problem</Label>
			<Fact
				label="Widgets are gone or don’t respond"
				help={
					<>
						Brings every widget window forward so you can click it.{' '}
						<code>{anyAppKeys('Ctrl+Alt+Shift+E')}</code> does the same from any app.
					</>
				}
			>
				<Action onClick={() => void rescueWindows()}>Rescue all windows</Action>
			</Fact>
			<Fact
				label="Windows hide the widgets"
				help={
					<>
						The widget layer decides what they are in front of. It is now{' '}
						{OVERLAY_LAYER_LABEL[prefs.overlayLayer]}.
						{prefs.overlayLayer !== 'desktop' &&
							' On desktop keeps them visible when you show the desktop.'}
					</>
				}
			>
				{to('layer', 'Change the widget layer')}
			</Fact>
			<Fact
				label="A widget shows no value"
				help="Sensors lists everything a widget can show, and why something has no value. Weather, calendars and other services are set up in Plugins."
			>
				<span className="st-spread">
					{to('sensors', 'Sensors')}
					{to('plugins', 'Plugins')}
				</span>
			</Fact>
			<Fact label="Something else" help="What waits for you, and the app’s log with its warnings.">
				{to('inbox', 'Inbox')}
			</Fact>
			<Label>Guides</Label>
			<Note>These open in your browser.</Note>
			{GUIDES.map(([name, file]) => (
				<Item key={file} name={name} onClick={() => void openReleasePage(`${DOCS}/${file}`)} />
			))}
			<Label>Report a problem</Label>
			<ReportProblem appVersion={appVersion} />
			<Section title="Performance">
				<DiagnosticsPanel />
			</Section>
			<Section title="For developers">
				<Field label="Developer mode" help="Shows ids and developer tools in menus.">
					<Switch
						checked={prefs.developerMode}
						onChange={(e) => setPrefs({ developerMode: e.currentTarget.checked })}
					/>
				</Field>
				<Field
					label="Windowed mode"
					help="Gives widget windows a title bar and a solid background, so you can inspect or reload them."
				>
					<Switch
						checked={prefs.debugWindowed}
						onChange={(e) => setPrefs({ debugWindowed: e.currentTarget.checked })}
					/>
				</Field>
				{layerStatus && <Fact label="Widget layer">{layerStatus}</Fact>}
				{prefs.developerMode && (
					<Fact label="This window">
						<Action onClick={() => void openDevtools()}>Open developer tools</Action>
					</Fact>
				)}
			</Section>
		</>
	);
}

function About({ appVersion }: { appVersion: string | null }) {
	return (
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
		</>
	);
}
