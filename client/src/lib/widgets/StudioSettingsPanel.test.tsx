import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { OverlayPrefs } from './canvas/overlayPrefs';

// Stub the stateless overlay helpers the panel calls directly (devtools / rescue / clipboard /
// update check / launch at login). They are the only module-level side effects in this panel —
// everything else is owned by Canvas and arrives as props.
const {
	checkAppUpdate,
	copyToClipboard,
	openDevtools,
	rescueWindows,
	getAppPrefs,
	setUpdateCheck,
	putUpdateAside,
	isAutostartEnabled,
	setAutostart
} = vi.hoisted(() => ({
	checkAppUpdate: vi.fn(),
	getAppPrefs: vi.fn(async () => ({ update_check: false })),
	setUpdateCheck: vi.fn(async (enabled: boolean) => ({ update_check: enabled })),
	putUpdateAside: vi.fn(),
	copyToClipboard: vi.fn(() => Promise.resolve(true)),
	openDevtools: vi.fn(() => Promise.resolve()),
	rescueWindows: vi.fn(() => Promise.resolve()),
	isAutostartEnabled: vi.fn(async () => ({ enabled: false, error: null as string | null })),
	setAutostart: vi.fn(async (enabled: boolean) => ({ enabled, error: null as string | null }))
}));
vi.mock('./TrayAdder', () => ({ default: () => null }));
vi.mock('../bridge/trayItems', () => ({
	listTrayItems: async () => [],
	onTrayChanged: async () => () => undefined
}));
vi.mock('../overlay', () => ({
	checkAppUpdate,
	copyToClipboard,
	openDevtools,
	rescueWindows,
	isAutostartEnabled,
	setAutostart
}));

// The background update-check mirror (lib/appUpdate.ts): a REAL external store (so the About tab
// re-renders when a result lands) with the Tauri watch + browser open stubbed out.
type HotkeyStatus = import('../core/editHotkey').EditHotkeyStatus;
const { openReleasePage, getEditHotkey, setEditHotkey } = vi.hoisted(() => ({
	openReleasePage: vi.fn(() => Promise.resolve(true)),
	getEditHotkey: vi.fn(async (): Promise<HotkeyStatus | null> => ({
		hotkey: 'Ctrl+Alt+E',
		active: true,
		error: null
	})),
	setEditHotkey: vi.fn(async (hotkey: string): Promise<HotkeyStatus> => ({
		hotkey,
		active: hotkey !== 'Off',
		error: null
	}))
}));
vi.mock('../appUpdate', async () => {
	const { createStore, useStore } = await import('../../stores/createStore');
	const appUpdateStore = createStore<import('../core/updateNotice').AppUpdate | null>(null);
	return {
		appUpdateStore,
		useAppUpdate: () => useStore(appUpdateStore),
		openReleasePage,
		getAppPrefs,
		setUpdateCheck,
		putUpdateAside,
		getEditHotkey,
		setEditHotkey
	};
});

// The two child panels are tested in isolation; stub them so this test exercises only the settings
// shell (tab switching + the sections it owns) and can assert they get the pass-through props.
vi.mock('./ControlsPanel', () => ({
	default: (p: Record<string, unknown>) => (
		<div data-testid="controls-panel" data-has-rebind={typeof p.onRebind === 'function'} />
	)
}));
vi.mock('./DiagnosticsPanel', () => ({
	default: () => <div data-testid="diagnostics-panel" />
}));
vi.mock('./ReportProblem', () => ({ default: () => <div data-testid="report" /> }));
vi.mock('../../assets/mascot.png', () => ({ default: 'mascot.png' }));

vi.mock('../bridge/mcp', () => ({
	mcpStatus: vi.fn().mockResolvedValue({
		enabled: false,
		browserAccess: false,
		running: false,
		endpoint: null,
		browserUrl: null,
		config: {}
	}),
	mcpSetPreferences: vi.fn()
}));

import StudioSettingsPanel from './StudioSettingsPanel';
import type { SettingsTab } from './canvas/settingsPages';
import { appUpdateStore } from '../appUpdate';

const baseProps = (over: Partial<Parameters<typeof StudioSettingsPanel>[0]> = {}) => {
	return {
		tab: 'general' as SettingsTab,
		overlay: {
			prefs: {
				respectWorkArea: true,
				overlayLayer: 'bottom',
				debugWindowed: false,
				developerMode: false,
				gpuFps: 30,
				gpuScale: 0.75
			} as OverlayPrefs,
			setPrefs: vi.fn(),
			layerStatus: 'main: bottom — ok (applied)'
		},
		controls: { overrides: {}, onRebind: vi.fn(), onReset: vi.fn(), onResetAll: vi.fn() },
		appVersion: '1.2.3',
		onLanguage: vi.fn(),
		onOpen: vi.fn(),
		...over
	};
};

const flush = () => act(async () => undefined);
type Props = ReturnType<typeof baseProps>;

/** The panel, once the login, shortcut and update reads that every mount starts have settled. */
async function openPanel(over: Partial<Props> = {}, edit: (props: Props) => void = () => {}) {
	const props = baseProps(over);
	edit(props);
	const view = render(<StudioSettingsPanel {...props} />);
	await flush();
	return { ...view, props, again: () => view.rerender(<StudioSettingsPanel {...props} />) };
}

const box = (label: string | RegExp) => screen.getByLabelText<HTMLInputElement>(label);
/** Tick or untick, and let the write settle. */
const toggle = (label: string | RegExp) => act(async () => void fireEvent.click(box(label)));
const press = (name: string | RegExp) =>
	act(async () => void fireEvent.click(screen.getByRole('button', { name })));
const pick = (label: string, option: string) => {
	fireEvent.click(screen.getByLabelText(label));
	return act(async () => void fireEvent.click(screen.getByRole('option', { name: option })));
};

beforeEach(() => {
	checkAppUpdate.mockReset();
	copyToClipboard.mockReset().mockResolvedValue(true);
	openDevtools.mockReset().mockResolvedValue(undefined);
	rescueWindows.mockReset().mockResolvedValue(undefined);
	openReleasePage.mockReset().mockResolvedValue(true);
	getEditHotkey.mockReset().mockResolvedValue({ hotkey: 'Ctrl+Alt+E', active: true, error: null });
	setEditHotkey.mockReset().mockImplementation(async (hotkey: string) => ({
		hotkey,
		active: hotkey !== 'Off',
		error: null
	}));
	isAutostartEnabled.mockReset().mockResolvedValue({ enabled: false, error: null });
	setAutostart.mockReset().mockImplementation(async (enabled: boolean) => ({
		enabled,
		error: null
	}));
	appUpdateStore.set(null);
});

afterEach(() => void vi.restoreAllMocks());

it('shows one page, under its own name', async () => {
	const { props, again } = await openPanel();
	expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('General');
	expect(screen.getByRole('group', { name: 'Widget layer' })).toBeVisible();
	for (const name of ['Keep clear of the taskbar', 'Edit mode shortcut'])
		expect(screen.getByLabelText(name)).toBeVisible();
	props.tab = 'menubar';
	again();
	await flush();
	expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Tray');
	expect(screen.getByRole('list', { name: 'Show in the tray' })).toHaveTextContent('main icon');
	expect(screen.queryByRole('group', { name: 'Widget layer' })).toBeNull();
	props.tab = 'streamdeck';
	again();
	await flush();
	expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Stream Deck');
});

describe('overlay', () => {
	it('writes the taskbar, layer and GPU settings', async () => {
		const { props, again } = await openPanel();
		const { setPrefs } = props.overlay;
		await toggle('Keep clear of the taskbar');
		expect(setPrefs).toHaveBeenLastCalledWith({ respectWorkArea: false });
		await toggle(/Hide widgets behind full-screen apps/);
		expect(setPrefs).toHaveBeenLastCalledWith({ hideInFullscreen: false });
		await toggle('Behind desktop icons (experimental)');
		expect(setPrefs).toHaveBeenLastCalledWith({ overlayLayer: 'wallpaper' });
		await toggle('On desktop');
		expect(setPrefs).toHaveBeenLastCalledWith({ overlayLayer: 'desktop' });
		props.tab = 'gpu';
		again();
		expect(screen.getByLabelText('GPU effects frame rate')).toHaveTextContent('30 fps');
		await pick('GPU effects frame rate', '10 fps');
		expect(setPrefs).toHaveBeenLastCalledWith({ gpuFps: 10 });
		await pick('GPU effects resolution', '50%');
		expect(setPrefs).toHaveBeenLastCalledWith({ gpuScale: 0.5 });
	});

	it('says what each layer means in plain words, and when one could not be applied', async () => {
		const { props, again } = await openPanel();
		for (const [layer, name, help] of [
			['bottom', 'Below windows', /Show Desktop hides the widgets/],
			['desktop', 'On desktop', /Show Desktop keeps the widgets visible/],
			['top', 'Always on top', /Above every other window/],
			['wallpaper', 'Behind desktop icons (experimental)', /This Windows feature is experimental/]
		] as const) {
			props.overlay.prefs = { ...props.overlay.prefs, overlayLayer: layer };
			again();
			expect(screen.getByRole('radio', { name })).toBeChecked();
			expect(screen.getByRole('radio', { name })).toHaveAccessibleDescription(help);
		}
		expect(screen.queryByRole('alert')).toBeNull();
		props.overlay.layerStatus = 'main: wallpaper — FAILED (no desktop host window)';
		again();
		expect(screen.getByRole('alert')).toHaveTextContent('FAILED (no desktop host window)');
		expect(document.body.textContent).not.toMatch(/WorkerW|Wallpaper layer/);
	});
});

describe('open at login', () => {
	it('shows and changes what the system says', async () => {
		isAutostartEnabled.mockResolvedValue({ enabled: true, error: null });
		await openPanel();
		expect(box(/Open at login/)).toBeChecked();
		await toggle(/Open at login/);
		expect(setAutostart).toHaveBeenCalledWith(false);
		expect(box(/Open at login/)).not.toBeChecked();
	});

	it('gives the reason when it cannot be changed or read', async () => {
		setAutostart.mockResolvedValue({ enabled: false, error: 'Access is denied (HKCU Run key)' });
		const { unmount } = await openPanel();
		await toggle(/Open at login/);
		expect(screen.getByRole('alert').textContent).toBe(
			'Couldn’t change Open at login: Access is denied (HKCU Run key)'
		);
		expect(box(/Open at login/)).not.toBeChecked(); // what the system still says
		unmount();
		isAutostartEnabled.mockResolvedValueOnce({ enabled: false, error: 'plugin unavailable' });
		await openPanel();
		expect(screen.getByRole('alert')).toHaveTextContent('plugin unavailable');
	});
});

describe('edit mode shortcut', () => {
	const LABEL = 'Edit mode shortcut';

	it('switches, one change at a time, and warns about AltGr only for the one that has it', async () => {
		await openPanel();
		expect(screen.getByLabelText(LABEL)).toHaveTextContent('Ctrl+Alt+E');
		expect(screen.getByText(/AltGr/)).toBeVisible();
		let resolve!: (s: HotkeyStatus) => void;
		setEditHotkey.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
		await pick(LABEL, 'Win+Alt+E');
		expect(setEditHotkey).toHaveBeenLastCalledWith('Win+Alt+E');
		expect(screen.getByLabelText(LABEL)).toBeDisabled();
		await act(async () => resolve({ hotkey: 'Win+Alt+E', active: true, error: null }));
		expect(screen.getByLabelText(LABEL)).toBeEnabled();
		expect(screen.getByLabelText(LABEL)).toHaveTextContent('Win+Alt+E');
		expect(screen.queryByText(/AltGr/)).toBeNull();
		expect(screen.queryByRole('alert')).toBeNull();
		await pick(LABEL, 'Off (no global shortcut)');
		expect(setEditHotkey).toHaveBeenLastCalledWith('Off');
	});

	it('gives the reason when the change fails, or another app has the keys', async () => {
		await openPanel();
		for (const reason of [new Error('disk full'), 'unrecognised shortcut']) {
			setEditHotkey.mockRejectedValueOnce(reason);
			await pick(LABEL, 'Ctrl+Shift+F9');
			expect(screen.getByRole('alert').textContent).toMatch(
				/^Couldn’t change the edit shortcut: (disk full|unrecognised shortcut)$/
			);
			expect(screen.getByLabelText(LABEL)).toHaveTextContent('Ctrl+Alt+E');
		}
		setEditHotkey.mockResolvedValueOnce({
			hotkey: 'Win+Alt+E',
			active: false,
			error: 'HotKey already registered'
		});
		await pick(LABEL, 'Win+Alt+E');
		expect(screen.getByRole('alert').textContent).toBe(
			'Couldn’t register Win+Alt+E: HotKey already registered. No edit shortcut is active.'
		);
	});

	it('says so when the shortcut cannot be read', async () => {
		getEditHotkey.mockResolvedValueOnce(null);
		await openPanel();
		expect(screen.getByText('Couldn’t be read')).toBeVisible();
		expect(screen.queryByLabelText(LABEL)).toBeNull();
	});
});

it('drops every read that arrives after the panel closed', async () => {
	const settle: (() => void)[] = [];
	const late = <T,>(value: T) => new Promise<T>((r) => settle.push(() => r(value)));
	isAutostartEnabled.mockReturnValueOnce(late({ enabled: true, error: null }));
	getEditHotkey.mockReturnValueOnce(late({ hotkey: 'Off', active: false, error: null }));
	getAppPrefs.mockReturnValueOnce(late({ update_check: true }));
	const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
	(await openPanel()).unmount();
	await act(async () => settle.forEach((done) => done()));
	expect(settle).toHaveLength(3);
	expect(errors).not.toHaveBeenCalled();
});

it('passes the shortcut handlers on to the Shortcuts page', async () => {
	await openPanel({ tab: 'controls' });
	expect(screen.getByTestId('controls-panel')).toHaveAttribute('data-has-rebind', 'true');
});

it('Help rescues windows, and has the developer tools only in developer mode', async () => {
	const { props, again } = await openPanel({ tab: 'help' });
	expect(screen.getByTestId('report')).toBeVisible();
	// Its measuring costs something, so it starts when asked for.
	expect(screen.queryByTestId('diagnostics-panel')).toBeNull();
	await press('Performance');
	expect(screen.getByTestId('diagnostics-panel')).toBeVisible();
	await press('For developers');
	await press(/Rescue all windows/);
	expect(rescueWindows).toHaveBeenCalledOnce();
	expect(screen.queryByText('Open developer tools')).toBeNull();
	await toggle(/Developer mode/);
	expect(props.overlay.setPrefs).toHaveBeenLastCalledWith({ developerMode: true });
	await toggle(/Windowed mode/);
	expect(props.overlay.setPrefs).toHaveBeenLastCalledWith({ debugWindowed: true });
	// The last layer result is here for a bug report; the page itself only shows a failure.
	expect(screen.getByText('main: bottom — ok (applied)')).toBeVisible();
	expect(screen.getByText('Ctrl+Alt+Shift+E')).toBeVisible();
	props.overlay.prefs = { ...props.overlay.prefs, developerMode: true };
	again();
	fireEvent.click(screen.getByText('Open developer tools'));
	expect(openDevtools).toHaveBeenCalledOnce();
});

it('Help goes to where a problem is put right, and opens the guides', async () => {
	const { props, again } = await openPanel({ tab: 'help' });
	for (const [name, place] of [
		['Change the widget layer', 'layer'],
		['Sensors', 'sensors'],
		['Plugins', 'plugins'],
		['Inbox', 'inbox']
	]) {
		await press(name);
		expect(props.onOpen).toHaveBeenLastCalledWith(place);
	}
	await press('Themes');
	expect(openReleasePage).toHaveBeenLastCalledWith(
		'https://github.com/gyng/widgetsack/blob/main/docs/theming.md'
	);
	expect(screen.getByText(/It is now Below windows\. On desktop keeps/)).toBeVisible();
	props.overlay.prefs = { ...props.overlay.prefs, overlayLayer: 'desktop' };
	again();
	expect(screen.getByText(/It is now On desktop\.$/)).toBeVisible();
});

it('About shows the version and licence, and copies the source link', async () => {
	const { props, again } = await openPanel({ tab: 'about' });
	expect(screen.getByText('1.2.3')).toBeVisible();
	expect(screen.getByText('MIT OR Apache-2.0')).toBeVisible();
	await press('Copy the source link');
	expect(copyToClipboard).toHaveBeenCalledWith('https://github.com/gyng/widgetsack');
	props.appVersion = null as never;
	again();
	expect(screen.getByText('Version').parentElement).toHaveTextContent('Version…');
});

describe('updates', () => {
	const URL = 'https://github.com/gyng/widgetsack/releases/tag/v1.3.0';
	const update = { updateAvailable: true, current: '1.2.3', latest: '1.3.0', url: URL };

	it('checks for updates by itself when that is on, and says when that cannot be saved', async () => {
		const LABEL = /Check for updates automatically/;
		await openPanel();
		expect(box(LABEL)).not.toBeChecked();
		for (const reason of [new Error('disk full'), 'nope']) {
			setUpdateCheck.mockRejectedValueOnce(reason);
			await toggle(LABEL);
			expect(screen.getByText(/Update check failed: (disk full|nope)$/)).toBeVisible();
			expect(box(LABEL)).not.toBeChecked();
		}
		await toggle(LABEL);
		expect(setUpdateCheck).toHaveBeenLastCalledWith(true);
		expect(box(LABEL)).toBeChecked();
	});

	it('closes the notice about a version already found when the check is turned off', async () => {
		getAppPrefs.mockResolvedValueOnce({ update_check: true });
		appUpdateStore.set(update);
		await openPanel();
		await toggle(/Check for updates automatically/);
		expect(setUpdateCheck).toHaveBeenLastCalledWith(false);
		expect(putUpdateAside).toHaveBeenCalledWith(update.latest);
	});

	it('checks on request: failed, up to date, then a newer version for the whole app', async () => {
		await openPanel();
		expect(screen.getByText('No update check has run yet.')).toBeVisible();
		for (const [reason, text] of [
			[new Error('offline'), /Update check failed: offline/],
			['nope', /Update check failed: nope/]
		] as const) {
			checkAppUpdate.mockRejectedValueOnce(reason);
			await press('Check for updates');
			expect(screen.getByText(text)).toBeVisible();
		}
		let resolve!: (result: typeof update) => void;
		checkAppUpdate.mockReturnValueOnce(new Promise((r) => (resolve = r)));
		await press('Check for updates');
		expect(screen.getByText('Checking…')).toBeVisible();
		await act(async () => resolve({ ...update, updateAvailable: false, latest: '1.2.3' }));
		expect(screen.getByText(/You’re up to date \(v1\.2\.3\)/)).toBeVisible();
		expect(screen.queryByText(/Open release page/)).toBeNull();
		checkAppUpdate.mockResolvedValueOnce(update);
		await press('Check for updates');
		expect(screen.getByText(/Open release page/)).toBeVisible();
		expect(appUpdateStore.getSnapshot()?.latest).toBe('1.3.0');
	});

	it('shows what the background check found, with its link', async () => {
		appUpdateStore.set(update);
		await openPanel();
		expect(checkAppUpdate).not.toHaveBeenCalled();
		expect(screen.getByText('v1.3.0 available (you have v1.2.3).')).toBeVisible();
		fireEvent.click(screen.getByText(/Open release page/));
		expect(openReleasePage).toHaveBeenCalledWith(URL);
		await act(
			async () =>
				void fireEvent.click(
					screen.getByText('Copy link', { selector: 'button:not([aria-label])' })
				)
		);
		expect(copyToClipboard).toHaveBeenCalledWith(URL);
	});
});
