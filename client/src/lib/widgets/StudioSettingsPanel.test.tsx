import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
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

afterEach(async () => {
	// Settle the login and shortcut reads every mount starts, before the tree unmounts.
	await flush();
	vi.restoreAllMocks();
});

describe('StudioSettingsPanel — sections', () => {
	const SECTIONS = SETTINGS_TABS.slice(4).filter(({ id }) => id !== 'menubar');

	it('keeps the everyday settings on the page and the rest in closed sections', async () => {
		const { getByRole, getByLabelText } = render(<StudioSettingsPanel {...baseProps()} />);
		expect(getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
		for (const name of ['Theme for all monitors', 'Widget layer', 'Keep clear of the taskbar'])
			expect(getByLabelText(name)).toBeVisible();
		for (const { label } of SECTIONS)
			expect(getByRole('button', { name: label })).toHaveAttribute('aria-expanded', 'false');
		expect(SECTIONS.at(-1)!.id).toBe('danger');
		await flush();
	});

	it('has a Menu bar section on a Mac only', async () => {
		const { queryByRole, unmount } = render(<StudioSettingsPanel {...baseProps()} />);
		expect(queryByRole('button', { name: 'Menu bar' })).toBeNull();
		await flush();
		unmount();
		vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Macintosh AppleWebKit');
		const mac = render(<StudioSettingsPanel {...baseProps()} />);
		expect(mac.getByRole('button', { name: 'Menu bar' })).toBeVisible();
		await flush();
	});

	it('opens the section of the current tab, and reports opening and closing one', async () => {
		const onTab = vi.fn();
		const { getByRole } = render(<StudioSettingsPanel {...baseProps({ onTab, tab: 'about' })} />);
		expect(getByRole('button', { name: 'About' })).toHaveAttribute('aria-expanded', 'true');
		fireEvent.click(getByRole('button', { name: 'Shortcuts' }));
		expect(onTab).toHaveBeenLastCalledWith('controls');
		fireEvent.click(getByRole('button', { name: 'About' }));
		expect(onTab).toHaveBeenLastCalledWith('display');
		await flush();
	});
});

describe('StudioSettingsPanel — Monitor section', () => {
	it('shows the monitor name, size and rounded work area, with no move hint for one monitor', () => {
		const props = baseProps();
		props.display.workArea = { x: 0, y: 0, w: 1919.6, h: 1040.2 };
		const { getByText, queryByText } = render(<StudioSettingsPanel {...props} />);
		expect(getByText('DELL U2720Q, 3840×2160')).toHaveAttribute('title', 'Work area 1920×1040');
		expect(queryByText(/To move a widget to another monitor/)).toBeNull();
		expect(() => getByText('Fit to window (50%)')).not.toThrow();
	});

	it('names an unnamed monitor and shows the move hint when there are several', () => {
		const props = baseProps();
		props.display.monName = '';
		props.display.multiMonitor = true;
		const { getByText, queryByText } = render(<StudioSettingsPanel {...props} />);
		expect(() => getByText('Unnamed, 3840×2160')).not.toThrow();
		expect(queryByText(/To move a widget to another monitor/)).not.toBeNull();
	});

	it('Fit to screen calls the supplied fit handler', () => {
		const props = baseProps();
		const { getByText } = render(<StudioSettingsPanel {...props} />);
		fireEvent.click(getByText(/Fit to window/));
		expect(props.display.fit).toHaveBeenCalledOnce();
	});

	it('locked theme: shows the global picker, toggling lock + theme', () => {
		const props = baseProps();
		const { getByText, getByLabelText } = render(<StudioSettingsPanel {...props} />);
		const lock = getByLabelText('One theme for all monitors');
		expect(lock).toBeChecked();
		fireEvent.click(lock);
		expect(props.theme.setLock).toHaveBeenCalledWith(false);
		// The picker is the shared <Select> (a Downshift listbox), labelled for all monitors when locked:
		// open it, pick.
		fireEvent.click(getByLabelText('Theme for all monitors'));
		fireEvent.click(getByText('Neon'));
		expect(props.theme.setTheme).toHaveBeenCalledWith('neon');
	});

	it('unlocked theme: names this monitor beside a per-monitor picker', () => {
		const props = baseProps();
		props.theme.lock = false;
		const { getByText, getByLabelText } = render(<StudioSettingsPanel {...props} />);
		expect(() => getByText('Theme for DELL U2720Q')).not.toThrow();
		expect(getByLabelText('Theme for this monitor')).toBeTruthy();
	});

	it('unlocked theme on an unnamed monitor falls back to "this monitor" in the picker label', () => {
		const props = baseProps();
		props.theme.lock = false;
		props.display.monName = '';
		const { getByText } = render(<StudioSettingsPanel {...props} />);
		expect(() => getByText('Theme for this monitor')).not.toThrow();
	});
});

describe('StudioSettingsPanel — Overlay section', () => {
	const overlayProps = (over: Partial<OverlayPrefs> = {}) => {
		const props = baseProps({ tab: 'overlay' });
		props.overlay.prefs = { ...props.overlay.prefs, ...over };
		return props;
	};

	it('limits the GPU themes', () => {
		const props = overlayProps();
		const { getByLabelText, getByRole } = render(<StudioSettingsPanel {...props} />);
		const pick = (name: string, option: string) => {
			fireEvent.click(getByLabelText(name));
			fireEvent.click(getByRole('option', { name: option }));
		};
		expect(getByLabelText('GPU effects frame rate')).toHaveTextContent('30 fps');
		pick('GPU effects frame rate', '10 fps');
		expect(props.overlay.setPrefs).toHaveBeenCalledWith({ gpuFps: 10 });
		pick('GPU effects resolution', '50%');
		expect(props.overlay.setPrefs).toHaveBeenCalledWith({ gpuScale: 0.5 });
	});

	it('toggles keep-clear-of-taskbar, and the layer picker through setPrefs', () => {
		const props = overlayProps();
		const { getByLabelText, getByText } = render(<StudioSettingsPanel {...props} />);
		fireEvent.click(getByLabelText('Keep clear of the taskbar'));
		expect(props.overlay.setPrefs).toHaveBeenCalledWith({ respectWorkArea: false });

		// The layer picker is the shared <Select>, in the shared vocabulary (never "WorkerW").
		fireEvent.click(getByLabelText('Widget layer'));
		fireEvent.click(getByText('Behind desktop icons (experimental)'));
		expect(props.overlay.setPrefs).toHaveBeenCalledWith({ overlayLayer: 'wallpaper' });
	});

	it.each([
		['bottom', /Show Desktop hides the widgets/],
		['desktop', /Show Desktop keeps the widgets visible/],
		['top', /Above every other window/],
		['wallpaper', /This Windows feature is experimental/]
	] as const)('says what the %s layer means', (overlayLayer, help) => {
		const { getByText } = render(<StudioSettingsPanel {...overlayProps({ overlayLayer })} />);
		expect(getByText(help)).toBeVisible();
	});

	it('offers On desktop and reports it as the selected layer', () => {
		const props = overlayProps();
		const view = render(<StudioSettingsPanel {...props} />);
		fireEvent.click(view.getByLabelText('Widget layer'));
		fireEvent.click(view.getByRole('option', { name: 'On desktop' }));
		expect(props.overlay.setPrefs).toHaveBeenCalledWith({ overlayLayer: 'desktop' });
		props.overlay.prefs.overlayLayer = 'desktop';
		view.rerender(<StudioSettingsPanel {...props} />);
		expect(view.getByLabelText('Widget layer')).toHaveTextContent('On desktop');
	});

	it('flags a FAILED apply beside the picker, and nothing otherwise', () => {
		const props = overlayProps();
		const { queryByRole, getByRole, rerender } = render(<StudioSettingsPanel {...props} />);
		expect(queryByRole('alert')).toBeNull();
		props.overlay.layerStatus = 'main: wallpaper — FAILED (no desktop host window)';
		rerender(<StudioSettingsPanel {...props} />);
		expect(getByRole('alert')).toHaveTextContent('FAILED (no desktop host window)');
	});

	it('never says WorkerW / wallpaper layer in the layer picker', () => {
		const { getByLabelText, container } = render(<StudioSettingsPanel {...overlayProps()} />);
		fireEvent.click(getByLabelText('Widget layer'));
		expect(document.body.textContent).not.toMatch(/WorkerW|Wallpaper layer/);
		expect(container.textContent).toContain('Below windows');
	});
});

describe('StudioSettingsPanel — Startup section', () => {
	it('reads the launch-at-login state on mount and writes through the toggle', async () => {
		isAutostartEnabled.mockResolvedValue({ enabled: true, error: null });
		const { getByLabelText } = render(<StudioSettingsPanel {...baseProps({ tab: 'startup' })} />);
		const box = getByLabelText(/Open at login/) as HTMLInputElement;
		await waitFor(() => expect(box.disabled).toBe(false));
		expect(box.checked).toBe(true);
		fireEvent.click(box);
		await waitFor(() => expect(setAutostart).toHaveBeenCalledWith(false));
		await waitFor(() => expect(box.checked).toBe(false));
	});

	it('shows the reason and reflects the re-read state when the change fails', async () => {
		setAutostart.mockResolvedValue({ enabled: false, error: 'Access is denied (HKCU Run key)' });
		const { getByLabelText, findByRole } = render(
			<StudioSettingsPanel {...baseProps({ tab: 'startup' })} />
		);
		const box = getByLabelText(/Open at login/) as HTMLInputElement;
		await waitFor(() => expect(box.disabled).toBe(false));
		fireEvent.click(box); // optimistic tick…
		const alert = await findByRole('alert');
		expect(alert.textContent).toBe(
			'Couldn’t change Open at login: Access is denied (HKCU Run key)'
		);
		expect(box.checked).toBe(false); // …reverted to what the OS actually says
	});

	it('surfaces a failed initial read too, and ignores a read that lands after unmount', async () => {
		let resolveRead!: (r: { enabled: boolean; error: string | null }) => void;
		isAutostartEnabled.mockImplementationOnce(() => new Promise((r) => (resolveRead = r)));
		const { unmount } = render(<StudioSettingsPanel {...baseProps({ tab: 'startup' })} />);
		unmount();
		await act(async () => resolveRead({ enabled: true, error: null })); // no setState after unmount

		isAutostartEnabled.mockResolvedValueOnce({ enabled: false, error: 'plugin unavailable' });
		const { findByRole } = render(<StudioSettingsPanel {...baseProps({ tab: 'startup' })} />);
		expect((await findByRole('alert')).textContent).toContain('plugin unavailable');
	});

	it('warns about the AltGr clash only for the shortcut that has it', async () => {
		const { findByText, queryByText, unmount } = render(<StudioSettingsPanel {...baseProps()} />);
		expect(await findByText(/AltGr/)).toBeVisible();
		unmount();
		getEditHotkey.mockResolvedValueOnce({ hotkey: 'Win+Alt+E', active: true, error: null });
		const other = render(<StudioSettingsPanel {...baseProps()} />);
		await other.findByLabelText('Edit mode shortcut');
		expect(queryByText(/AltGr/)).toBeNull();
	});

	describe('edit mode shortcut', () => {
		const renderStartup = () => render(<StudioSettingsPanel {...baseProps({ tab: 'startup' })} />);

		it('shows the configured shortcut and switches to a preset through the backend', async () => {
			const { findByLabelText, getByText, queryByRole } = renderStartup();
			const picker = await findByLabelText('Edit mode shortcut');
			expect(picker.textContent).toContain('Ctrl+Alt+E');
			fireEvent.click(picker);
			fireEvent.click(getByText('Win+Alt+E'));
			await waitFor(() => expect(setEditHotkey).toHaveBeenCalledWith('Win+Alt+E'));
			await waitFor(() => expect(picker.textContent).toContain('Win+Alt+E'));
			expect(queryByRole('alert')).toBeNull();
		});

		it('disables the picker while a change is in flight, so two changes cannot race', async () => {
			let resolve!: (s: HotkeyStatus) => void;
			setEditHotkey.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
			const { findByLabelText, getByText } = renderStartup();
			const picker = await findByLabelText('Edit mode shortcut');
			fireEvent.click(picker);
			fireEvent.click(getByText('Win+Alt+E'));
			await waitFor(() => expect((picker as HTMLButtonElement).disabled).toBe(true));
			await act(async () => resolve({ hotkey: 'Win+Alt+E', active: true, error: null }));
			expect((picker as HTMLButtonElement).disabled).toBe(false);
			expect(picker.textContent).toContain('Win+Alt+E');
		});

		it('can turn the shortcut off', async () => {
			const { findByLabelText, getByText } = renderStartup();
			fireEvent.click(await findByLabelText('Edit mode shortcut'));
			fireEvent.click(getByText('Off (no global shortcut)'));
			await waitFor(() => expect(setEditHotkey).toHaveBeenCalledWith('Off'));
		});

		it('reports a chord another app already owns (no edit shortcut active)', async () => {
			setEditHotkey.mockResolvedValueOnce({
				hotkey: 'Win+Alt+E',
				active: false,
				error: 'HotKey already registered'
			});
			const { findByLabelText, getByText, findByRole } = renderStartup();
			fireEvent.click(await findByLabelText('Edit mode shortcut'));
			fireEvent.click(getByText('Win+Alt+E'));
			expect((await findByRole('alert')).textContent).toBe(
				'Couldn’t register Win+Alt+E: HotKey already registered. No edit shortcut is active.'
			);
		});

		it('shows the reason when the backend rejects the change (Error or string)', async () => {
			setEditHotkey.mockRejectedValueOnce(new Error('disk full'));
			const { findByLabelText, getByText, findByRole } = renderStartup();
			const picker = await findByLabelText('Edit mode shortcut');
			fireEvent.click(picker);
			fireEvent.click(getByText('Win+Alt+E'));
			expect((await findByRole('alert')).textContent).toBe(
				'Couldn’t change the edit shortcut: disk full'
			);
			expect(picker.textContent).toContain('Ctrl+Alt+E'); // unchanged

			setEditHotkey.mockRejectedValueOnce('unrecognised shortcut');
			fireEvent.click(picker);
			fireEvent.click(getByText('Ctrl+Shift+F9'));
			await waitFor(() =>
				expect(getByText(/Couldn’t change the edit shortcut: unrecognised shortcut/)).toBeTruthy()
			);
		});

		it('says unavailable outside the app, and ignores a read that lands after unmount', async () => {
			let resolve!: (s: HotkeyStatus | null) => void;
			getEditHotkey.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
			const first = renderStartup();
			first.unmount();
			await act(async () => resolve({ hotkey: 'Off', active: false, error: null }));

			getEditHotkey.mockResolvedValueOnce(null);
			const { findByText, queryByLabelText } = renderStartup();
			expect(await findByText('Unavailable')).toBeTruthy();
			expect(queryByLabelText('Edit mode shortcut')).toBeNull();
		});
	});
});

describe('StudioSettingsPanel — Shortcuts section', () => {
	it('mounts ControlsPanel with the pass-through handlers under the "Shortcuts" title', () => {
		const props = baseProps({ tab: 'controls' });
		const { getByTestId } = render(<StudioSettingsPanel {...props} />);
		const panel = getByTestId('controls-panel');
		expect(panel.getAttribute('data-has-rebind')).toBe('true');
	});
});

describe('StudioSettingsPanel — Diagnostics section', () => {
	it('mounts DiagnosticsPanel, wires the rescue button, and hides devtools until developer mode is on', () => {
		const props = baseProps({ tab: 'diagnostics' });
		const { getByText, getByTestId, queryByText, getByLabelText } = render(
			<StudioSettingsPanel {...props} />
		);
		expect(getByTestId('diagnostics-panel')).toBeTruthy();
		fireEvent.click(getByText(/Rescue all windows/));
		expect(rescueWindows).toHaveBeenCalledOnce();
		// Developer mode is off by default → no devtools item; the toggle writes the pref.
		expect(queryByText('Open developer tools')).toBeNull();
		fireEvent.click(getByLabelText(/Developer mode/));
		expect(props.overlay.setPrefs).toHaveBeenCalledWith({ developerMode: true });
		fireEvent.click(getByLabelText(/Windowed mode/));
		expect(props.overlay.setPrefs).toHaveBeenCalledWith({ debugWindowed: true });
		// The last layer result is here for a bug report; the page itself only shows a failure.
		expect(getByText('main: bottom — ok (applied)')).toBeVisible();
		expect(getByText('Ctrl+Alt+Shift+E')).toBeVisible();
	});

	it('shows the devtools item in developer mode', () => {
		const props = baseProps({ tab: 'diagnostics' });
		props.overlay.prefs = { ...props.overlay.prefs, developerMode: true };
		const { getByText } = render(<StudioSettingsPanel {...props} />);
		fireEvent.click(getByText('Open developer tools'));
		expect(openDevtools).toHaveBeenCalledOnce();
	});
});

describe('StudioSettingsPanel — About section', () => {
	it('shows the version + license and copies the repo link', async () => {
		const props = baseProps({ tab: 'about' });
		const { getByText, getByRole } = render(<StudioSettingsPanel {...props} />);
		expect(getByText('1.2.3')).toBeVisible();
		expect(() => getByText('MIT OR Apache-2.0')).not.toThrow();
		expect(getByText('github.com/gyng/widgetsack')).toBeVisible();
		fireEvent.click(getByRole('button', { name: 'Copy the source link' }));
		expect(copyToClipboard).toHaveBeenCalledWith('https://github.com/gyng/widgetsack');
		await flush();
	});

	it('shows an ellipsis placeholder when the app version is null', async () => {
		const props = baseProps({ tab: 'about', appVersion: null });
		const { getByText } = render(<StudioSettingsPanel {...props} />);
		expect(getByText('Version').parentElement).toHaveTextContent('Version…');
		await flush();
	});

	describe('AppUpdateCheck', () => {
		it('the automatic check is OFF by default and the toggle writes through', async () => {
			const props = baseProps({ tab: 'about' });
			const { getByLabelText } = render(<StudioSettingsPanel {...props} />);
			const box = getByLabelText(/Check for updates automatically/) as HTMLInputElement;
			await waitFor(() => expect(box.disabled).toBe(false)); // prefs loaded
			expect(box.checked).toBe(false);
			fireEvent.click(box);
			await waitFor(() => expect(setUpdateCheck).toHaveBeenCalledWith(true));
			await waitFor(() => expect(box.checked).toBe(true));
		});

		it('reverts the toggle and shows the error when the pref cannot be saved', async () => {
			setUpdateCheck.mockRejectedValueOnce(new Error('disk full'));
			const props = baseProps({ tab: 'about' });
			const { getByLabelText, findByText } = render(<StudioSettingsPanel {...props} />);
			const box = getByLabelText(/Check for updates automatically/) as HTMLInputElement;
			await waitFor(() => expect(box.disabled).toBe(false));
			fireEvent.click(box);
			expect(await findByText(/Update check failed: disk full/)).toBeTruthy();
			expect(box.checked).toBe(false);
		});

		it('ignores a prefs read that resolves after the panel unmounted, and stringifies a non-Error save failure', async () => {
			let resolvePrefs!: (p: { update_check: boolean }) => void;
			getAppPrefs.mockImplementationOnce(() => new Promise((r) => (resolvePrefs = r)));
			const props = baseProps({ tab: 'about' });
			const { unmount } = render(<StudioSettingsPanel {...props} />);
			unmount();
			await act(async () => resolvePrefs({ update_check: true })); // no setState after unmount

			setUpdateCheck.mockRejectedValueOnce('nope');
			const { getByLabelText, findByText } = render(<StudioSettingsPanel {...props} />);
			const box = getByLabelText(/Check for updates automatically/) as HTMLInputElement;
			await waitFor(() => expect(box.disabled).toBe(false));
			fireEvent.click(box);
			expect(await findByText(/Update check failed: nope/)).toBeTruthy();
		});

		it('says no check has run yet, then "up to date" once a manual check finds nothing newer', async () => {
			checkAppUpdate.mockResolvedValue({
				updateAvailable: false,
				current: '1.2.3',
				latest: '1.2.3',
				url: 'https://x'
			});
			const props = baseProps({ tab: 'about' });
			const { getByText, findByText, queryByText, getByRole } = render(
				<StudioSettingsPanel {...props} />
			);
			expect(() => getByText('No update check has run yet.')).not.toThrow();
			fireEvent.click(getByRole('button', { name: 'Check for updates' }));
			// The button flips to a busy label while the check is in flight.
			expect(() => getByText('Checking…')).not.toThrow();
			expect(await findByText(/You’re up to date \(v1\.2\.3\)/)).toBeTruthy();
			expect(queryByText(/Open release page/)).toBeNull();
		});

		it('shows the persisted background result on mount (no click) with Open + copy affordances', async () => {
			appUpdateStore.set({
				updateAvailable: true,
				current: '1.2.3',
				latest: '1.3.0',
				url: 'https://github.com/gyng/widgetsack/releases/tag/v1.3.0'
			});
			const props = baseProps({ tab: 'about' });
			const { getByText } = render(<StudioSettingsPanel {...props} />);
			expect(checkAppUpdate).not.toHaveBeenCalled();
			expect(() => getByText('v1.3.0 available (you have v1.2.3).')).not.toThrow();
			fireEvent.click(getByText(/Open release page/));
			expect(openReleasePage).toHaveBeenCalledWith(
				'https://github.com/gyng/widgetsack/releases/tag/v1.3.0'
			);
			fireEvent.click(getByText('Copy link', { selector: 'button:not([aria-label])' }));
			await waitFor(() =>
				expect(copyToClipboard).toHaveBeenCalledWith(
					'https://github.com/gyng/widgetsack/releases/tag/v1.3.0'
				)
			);
		});

		it('a manual check that finds an update feeds the shared store (badge / tray agree)', async () => {
			checkAppUpdate.mockResolvedValue({
				updateAvailable: true,
				current: '1.2.3',
				latest: '1.3.0',
				url: 'https://github.com/gyng/widgetsack/releases/tag/v1.3.0'
			});
			const props = baseProps({ tab: 'about' });
			const { findByText, getByRole } = render(<StudioSettingsPanel {...props} />);
			fireEvent.click(getByRole('button', { name: 'Check for updates' }));
			expect(await findByText(/Open release page/)).toBeTruthy();
			expect(appUpdateStore.getSnapshot()?.latest).toBe('1.3.0');
		});

		it('surfaces an Error message inline when the check throws', async () => {
			checkAppUpdate.mockRejectedValue(new Error('offline'));
			const props = baseProps({ tab: 'about' });
			const { findByText, getByRole } = render(<StudioSettingsPanel {...props} />);
			fireEvent.click(getByRole('button', { name: 'Check for updates' }));
			expect(await findByText(/Update check failed: offline/)).toBeTruthy();
		});

		it('stringifies a non-Error rejection in the failure message', async () => {
			checkAppUpdate.mockRejectedValue('nope');
			const props = baseProps({ tab: 'about' });
			const { findByText, getByRole } = render(<StudioSettingsPanel {...props} />);
			fireEvent.click(getByRole('button', { name: 'Check for updates' }));
			expect(await findByText(/Update check failed: nope/)).toBeTruthy();
		});
	});
});

describe('StudioSettingsPanel — Danger section', () => {
	it('clears this monitor when the danger button is pressed, and says how to undo', () => {
		const props = baseProps({ tab: 'danger' });
		const { getByRole, container } = render(<StudioSettingsPanel {...props} />);
		fireEvent.click(getByRole('button', { name: /Clear this monitor/ }));
		expect(props.clearMonitor).toHaveBeenCalledOnce();
		// Matches the clearMonitor confirm: history survives switching sections; it is reset only by a
		// def edit (widget designer) or a layout reload / revert.
		expect(container.textContent).toContain(
			'Ctrl+Z brings them back, until you open the widget builder or reload the layout'
		);
		expect(container.textContent).not.toContain('There is no undo');
	});
});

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
it('opens the dedicated MCP page without needing an AI provider', async () => {
	const view = render(<StudioSettingsPanel {...baseProps({ tab: 'mcp' })} />);
	await waitFor(() => expect(view.getByLabelText('Enable MCP')).toBeEnabled());
	expect(view.getByLabelText('Enable MCP')).not.toBeChecked();
});
