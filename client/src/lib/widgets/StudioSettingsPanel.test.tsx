import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Rect } from '../core/layout';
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
	isAutostartEnabled,
	setAutostart
} = vi.hoisted(() => ({
	checkAppUpdate: vi.fn(),
	getAppPrefs: vi.fn(async () => ({ update_check: false })),
	setUpdateCheck: vi.fn(async (enabled: boolean) => ({ update_check: enabled })),
	copyToClipboard: vi.fn(() => Promise.resolve(true)),
	openDevtools: vi.fn(() => Promise.resolve()),
	rescueWindows: vi.fn(() => Promise.resolve()),
	isAutostartEnabled: vi.fn(async () => ({ enabled: false, error: null as string | null })),
	setAutostart: vi.fn(async (enabled: boolean) => ({ enabled, error: null as string | null }))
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

import StudioSettingsPanel, { SETTINGS_TABS, type SettingsTab } from './StudioSettingsPanel';
import { appUpdateStore } from '../appUpdate';

const baseProps = (over: Partial<Parameters<typeof StudioSettingsPanel>[0]> = {}) => {
	const workArea: Rect = { x: 0, y: 0, w: 1920, h: 1040 };
	return {
		tab: 'display' as SettingsTab,
		onTab: vi.fn(),
		display: {
			monName: 'DELL U2720Q',
			monSize: { w: 3840, h: 2160 },
			workArea,
			multiMonitor: false,
			zoom: 0.5,
			fit: vi.fn()
		},
		theme: {
			options: [
				{ value: '', label: 'Default' },
				{ value: 'neon', label: 'Neon' }
			],
			selected: '',
			setTheme: vi.fn(),
			lock: true,
			setLock: vi.fn()
		},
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
		clearMonitor: vi.fn(),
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

it('keeps the everyday settings on the page and the rest in closed sections', async () => {
	const { props, unmount } = await openPanel();
	expect(screen.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
	for (const name of ['Theme for all monitors', 'Widget layer', 'Keep clear of the taskbar'])
		expect(screen.getByLabelText(name)).toBeVisible();
	const sections = SETTINGS_TABS.slice(4).filter(({ id }) => id !== 'menubar');
	for (const { label } of sections)
		expect(screen.getByRole('button', { name: label })).toHaveAttribute('aria-expanded', 'false');
	expect(sections.at(-1)!.id).toBe('danger');
	fireEvent.click(screen.getByRole('button', { name: 'Shortcuts' }));
	expect(props.onTab).toHaveBeenLastCalledWith('controls');
	// Only a Mac has a menu bar to set up.
	expect(screen.queryByRole('button', { name: 'Menu bar' })).toBeNull();
	unmount();
	vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Macintosh AppleWebKit');
	await openPanel();
	expect(screen.getByRole('button', { name: 'Menu bar' })).toBeVisible();
});

describe('monitor and theme', () => {
	it('names the monitor, its size and its work area, and fits it', async () => {
		const { props, again } = await openPanel({}, (p) => {
			p.display.workArea = { x: 0, y: 0, w: 1919.6, h: 1040.2 };
		});
		expect(screen.getByText('DELL U2720Q, 3840×2160')).toHaveAttribute(
			'title',
			'Work area 1920×1040'
		);
		expect(screen.queryByText(/To move a widget to another monitor/)).toBeNull();
		fireEvent.click(screen.getByText('Fit to window (50%)'));
		expect(props.display.fit).toHaveBeenCalledOnce();
		Object.assign(props.display, { monName: '', multiMonitor: true });
		again();
		expect(screen.getByText('Unnamed, 3840×2160')).toBeVisible();
		expect(screen.getByText(/To move a widget to another monitor/)).toBeVisible();
	});

	it('picks one theme for all monitors, or one for this monitor', async () => {
		const { props, again } = await openPanel();
		expect(box('One theme for all monitors')).toBeChecked();
		await toggle('One theme for all monitors');
		expect(props.theme.setLock).toHaveBeenCalledWith(false);
		await pick('Theme for all monitors', 'Neon');
		expect(props.theme.setTheme).toHaveBeenCalledWith('neon');
		props.theme.lock = false;
		again();
		expect(screen.getByText('Theme for DELL U2720Q')).toBeVisible();
		expect(screen.getByLabelText('Theme for this monitor')).toBeVisible();
		props.display.monName = '';
		again();
		expect(screen.getByText('Theme for this monitor')).toBeVisible();
	});
});

describe('overlay', () => {
	it('writes the taskbar, layer and GPU settings', async () => {
		const { props } = await openPanel();
		const { setPrefs } = props.overlay;
		await toggle('Keep clear of the taskbar');
		expect(setPrefs).toHaveBeenLastCalledWith({ respectWorkArea: false });
		await pick('Widget layer', 'Behind desktop icons (experimental)');
		expect(setPrefs).toHaveBeenLastCalledWith({ overlayLayer: 'wallpaper' });
		await pick('Widget layer', 'On desktop');
		expect(setPrefs).toHaveBeenLastCalledWith({ overlayLayer: 'desktop' });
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
			['top', /./, /Above every other window/],
			['wallpaper', 'Behind desktop icons', /This Windows feature is experimental/]
		] as const) {
			props.overlay.prefs = { ...props.overlay.prefs, overlayLayer: layer };
			again();
			expect(screen.getByLabelText('Widget layer')).toHaveTextContent(name);
			expect(screen.getByText(help)).toBeVisible();
		}
		expect(screen.queryByRole('alert')).toBeNull();
		props.overlay.layerStatus = 'main: wallpaper — FAILED (no desktop host window)';
		again();
		expect(screen.getByRole('alert')).toHaveTextContent('FAILED (no desktop host window)');
		fireEvent.click(screen.getByLabelText('Widget layer'));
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

	it('is unavailable outside the app', async () => {
		getEditHotkey.mockResolvedValueOnce(null);
		await openPanel();
		expect(screen.getByText('Unavailable')).toBeVisible();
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
	(await openPanel({ tab: 'about' })).unmount();
	await act(async () => settle.forEach((done) => done()));
	expect(settle).toHaveLength(3);
	expect(errors).not.toHaveBeenCalled();
});

it('passes the shortcut handlers on to the Shortcuts section', async () => {
	await openPanel({ tab: 'controls' });
	expect(screen.getByTestId('controls-panel')).toHaveAttribute('data-has-rebind', 'true');
});

it('Diagnostics rescues windows, and has the developer tools only in developer mode', async () => {
	const { props, again } = await openPanel({ tab: 'diagnostics' });
	expect(screen.getByTestId('diagnostics-panel')).toBeVisible();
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

describe('about', () => {
	const URL = 'https://github.com/gyng/widgetsack/releases/tag/v1.3.0';
	const update = { updateAvailable: true, current: '1.2.3', latest: '1.3.0', url: URL };

	it('shows the version and licence, copies the source link, and reports opening and closing', async () => {
		const { props, again } = await openPanel({ tab: 'about' });
		expect(screen.getByText('1.2.3')).toBeVisible();
		expect(screen.getByText('MIT OR Apache-2.0')).toBeVisible();
		await press('Copy the source link');
		expect(copyToClipboard).toHaveBeenCalledWith('https://github.com/gyng/widgetsack');
		props.appVersion = null as never;
		again();
		expect(screen.getByText('Version').parentElement).toHaveTextContent('Version…');
		expect(screen.getByRole('button', { name: 'About' })).toHaveAttribute('aria-expanded', 'true');
		await press('About');
		expect(props.onTab).toHaveBeenLastCalledWith('display');
	});

	it('checks for updates by itself only when asked to, and says when that cannot be saved', async () => {
		const LABEL = /Check for updates automatically/;
		await openPanel({ tab: 'about' });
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

	it('checks on request: failed, up to date, then a newer version for the whole app', async () => {
		await openPanel({ tab: 'about' });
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
		await openPanel({ tab: 'about' });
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

it('clears this monitor, and says how to undo it', async () => {
	const { props, container } = await openPanel({ tab: 'danger' });
	await press(/Clear this monitor/);
	expect(props.clearMonitor).toHaveBeenCalledOnce();
	// Matches the clearMonitor confirm: history survives switching sections; it is reset only by a
	// def edit (widget designer) or a layout reload / revert.
	expect(container.textContent).toContain(
		'Ctrl+Z brings them back, until you open the widget builder or reload the layout'
	);
});

it('has the MCP settings without an AI provider', async () => {
	await openPanel({ tab: 'mcp' });
	await vi.waitFor(() => expect(screen.getByLabelText('Enable MCP')).toBeEnabled());
	expect(screen.getByLabelText('Enable MCP')).not.toBeChecked();
});
