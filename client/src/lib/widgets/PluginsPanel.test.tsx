import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import type { Plugin } from './plugin';
import { settingsPane } from './settingsPane';
import type { PackageRow } from './plugins/packages';

// Keep the real package STORES (the panel subscribes to them via useStore) but spy the action
// functions — installPackage / togglePackage / removePackage / checkPackageUpdate / updatePackage —
// so a click's emitted call is observable without the Tauri command layer. importOriginal preserves
// `packagesStore` + `enabledPackages` (real createStore/createPersistedStore instances) so a test
// can drive the rendered rows with `.set(...)`.
vi.mock('./plugins/packages', async (importOriginal) => {
	const actual = await importOriginal<typeof import('./plugins/packages')>();
	return {
		...actual,
		installPackage: vi.fn(() => Promise.resolve({ ok: true })),
		togglePackage: vi.fn(() => Promise.resolve()),
		removePackage: vi.fn(() => Promise.resolve({ ok: true })),
		checkPackageUpdate: vi.fn(() =>
			Promise.resolve({ ok: true, current: '1.0.0', latest: '2.0.0', updateAvailable: true })
		),
		updatePackage: vi.fn(() => Promise.resolve({ ok: true }))
	};
});
// The built-in plugin-load-error table (registerBuiltinPlugins records throws here). Mocked so a
// test can assert the "failed to load" rows render without actually breaking a plugin registration.
vi.mock('./plugins', () => ({ pluginLoadErrors: vi.fn(() => []) }));

import PluginsPanel from './PluginsPanel';
import {
	checkPackageUpdate,
	enabledPackages,
	installPackage,
	packagesStore,
	removePackage,
	togglePackage,
	updatePackage
} from './plugins/packages';
import { pluginLoadErrors } from './plugins';
import { createTelemetryHub, type TelemetryHub } from '../core/telemetry';
import { feed } from './testHub';

let hub: TelemetryHub;

function renderPanel(over: Partial<Parameters<typeof PluginsPanel>[0]> = {}) {
	hub = createTelemetryHub();
	const props = {
		hub,
		plugins: [] as Plugin[],
		selectedId: null as string | null,
		onSelect: vi.fn(),
		...over
	};
	return { ...render(<PluginsPanel {...props} />), props };
}

// A minimal package row; override the bits a test cares about.
function pkgRow(over: Partial<PackageRow> = {}): PackageRow {
	return {
		id: 'demo',
		name: 'Demo Pack',
		version: '1.2.0',
		error: null,
		warnings: [],
		templates: 0,
		themeName: null,
		sensors: 0,
		hosts: [],
		installedFrom: null,
		pendingConsent: [],
		...over
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	packagesStore.set([]);
	enabledPackages.set([]);
	vi.mocked(pluginLoadErrors).mockReturnValue([]);
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe('PluginsPanel plugin list', () => {
	it('shows the empty stub when no plugins are registered', () => {
		const { getByText } = renderPanel();
		expect(getByText('No plugins.')).toBeTruthy();
	});

	it('lists each plugin and fires onSelect with its id on click', () => {
		const plugins: Plugin[] = [
			{ id: 'home-assistant', name: 'Home Assistant' },
			{ id: 'now-playing', name: 'Now Playing' }
		];
		const { getByText, props } = renderPanel({ plugins, selectedId: 'home-assistant' });
		fireEvent.click(getByText('Now Playing'));
		expect(props.onSelect).toHaveBeenCalledWith('now-playing');
		// The open one closes on a second click.
		fireEvent.click(getByText('Home Assistant'));
		expect(props.onSelect).toHaveBeenLastCalledWith('');
	});

	it('renders a plugin status that reflects the live status-sensor value', () => {
		const plugins: Plugin[] = [
			{ id: 'home-assistant', name: 'Home Assistant', statusSensor: 'ha.status' }
		];
		const { getByRole } = renderPanel({ plugins });
		expect(getByRole('button', { name: 'Home Assistant Not connected' })).toBeTruthy();
		feed(hub, { 'ha.status': 'connected' });
		expect(getByRole('button', { name: 'Home Assistant Connected' })).toBeTruthy();
	});

	it('lists plugins whose registration threw as inert rows with the reason', () => {
		vi.mocked(pluginLoadErrors).mockReturnValue([
			{ id: 'mqtt', name: 'MQTT', error: 'boom while registering' }
		]);
		const { getByText } = renderPanel();
		expect(getByText('MQTT')).toBeTruthy();
		expect(getByText('Could not load')).toBeTruthy();
		expect(getByText('boom while registering')).toBeTruthy();
	});
});

describe('PluginsPanel detail pane', () => {
	it('keeps every plugin closed when none is selected', () => {
		const { getByRole } = renderPanel({ plugins: [{ id: 'a', name: 'A' }] });
		expect(getByRole('button', { name: 'A' })).toHaveAttribute('aria-expanded', 'false');
	});

	it('renders the selected plugin name + description and its custom settings panel', () => {
		const Settings = () => <div data-testid="custom-settings">my settings UI</div>;
		const plugins: Plugin[] = [
			{ id: 'a', name: 'Alpha', description: 'the alpha plugin', settings: Settings }
		];
		const { getByText, getByTestId } = renderPanel({ plugins, selectedId: 'a' });
		expect(getByText('Alpha')).toBeTruthy();
		expect(getByText('the alpha plugin')).toBeTruthy();
		expect(getByTestId('custom-settings').textContent).toBe('my settings UI');
	});

	it('leaves others open, so the name under the pointer never moves', () => {
		const plugins = [
			{ id: 'a', name: 'Alpha' },
			{ id: 'b', name: 'Beta' }
		];
		const view = renderPanel({ plugins, selectedId: 'a' });
		const heading = (name: string) => view.getByRole('button', { name });
		fireEvent.click(heading('Beta'));
		expect(view.props.onSelect).toHaveBeenLastCalledWith('b');
		view.rerender(<PluginsPanel {...view.props} selectedId="b" />);
		for (const name of ['Alpha', 'Beta'])
			expect(heading(name)).toHaveAttribute('aria-expanded', 'true');
		vi.mocked(view.props.onSelect).mockClear();
		fireEvent.click(heading('Alpha'));
		expect(heading('Alpha')).toHaveAttribute('aria-expanded', 'false');
		expect(heading('Beta')).toHaveAttribute('aria-expanded', 'true');
		expect(view.props.onSelect).not.toHaveBeenCalled();
	});

	it('fetches the settings before one is opened, and shrugs off a failure', async () => {
		const settings = settingsPane(() => Promise.resolve({ default: () => <p>its settings</p> }));
		const broken = settingsPane(() => Promise.reject(new Error('offline')));
		const load = vi.spyOn(settings, 'preload');
		const plugins = [
			{ id: 'a', name: 'Alpha', settings },
			{ id: 'b', name: 'Beta', settings: broken }
		];
		const view = renderPanel({ plugins });
		expect(load).toHaveBeenCalledOnce();
		view.rerender(<PluginsPanel {...view.props} selectedId="a" />);
		await waitFor(() => expect(view.getByText('its settings')).toBeVisible());
	});

	it('isolates a throwing settings panel behind the ErrorBoundary instead of blanking the rail', () => {
		const Boom = () => {
			throw new Error('settings exploded');
		};
		const plugins: Plugin[] = [{ id: 'a', name: 'Alpha', settings: Boom }];
		// Silence the boundary's componentDidCatch console.error for a clean run.
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { getByRole } = renderPanel({ plugins, selectedId: 'a' });
		const alert = getByRole('alert');
		expect(alert.textContent).toContain('Alpha settings failed to render');
		expect(alert.textContent).toContain('settings exploded');
	});

	it('falls back to a Sources + Widget types summary when the plugin ships no settings panel', () => {
		const plugins: Plugin[] = [
			{
				id: 'sys',
				name: 'System',
				sources: [
					{ id: 'system', start: async () => () => undefined, catalog: () => ['cpu.total'] }
				],
				widgets: [
					{
						meta: { type: 'gauge', label: 'Gauge', binds: 'scalar' },
						// oxlint-disable-next-line @typescript-eslint/no-explicit-any
						component: (() => null) as any
					}
				]
			}
		];
		const { getByText } = renderPanel({ plugins, selectedId: 'sys' });
		expect(getByText('system')).toBeTruthy();
		expect(getByText('1 sensor')).toBeTruthy(); // the source's catalog count
		expect(getByText('cpu.total')).toBeTruthy(); // SensorList row
		expect(getByText('Widgets')).toBeTruthy();
		expect(getByText('Gauge')).toBeTruthy();
	});

	it('shows the "no configurable settings" stub for a plugin with no settings, sources, or widgets', () => {
		const plugins: Plugin[] = [{ id: 'bare', name: 'Bare' }];
		const { getByText } = renderPanel({ plugins, selectedId: 'bare' });
		expect(getByText('This plugin has no settings.')).toBeTruthy();
	});

	it('renders only the Widget types section (no Sources, no stub) for a widgets-only plugin', () => {
		const plugins: Plugin[] = [
			{
				id: 'w',
				name: 'W',
				widgets: [
					{
						meta: { type: 'gauge', label: 'Gauge', binds: 'scalar' },
						// oxlint-disable-next-line @typescript-eslint/no-explicit-any
						component: (() => null) as any
					}
				]
			}
		];
		const { getByText, queryByText } = renderPanel({ plugins, selectedId: 'w' });
		expect(getByText('Widgets')).toBeTruthy();
		expect(queryByText(/sensors?$/)).toBeNull();
		// Has widgets → the "no configurable settings" stub must NOT appear.
		expect(queryByText('This plugin has no settings.')).toBeNull();
	});

	it('renders only the Sources section (no Widget types, no stub) for a sources-only plugin', () => {
		const plugins: Plugin[] = [
			{
				id: 'src',
				name: 'Src',
				sources: [
					{ id: 'system', start: async () => () => undefined, catalog: () => ['cpu.total'] }
				]
			}
		];
		const { getByText, queryByText } = renderPanel({ plugins, selectedId: 'src' });
		expect(getByText('cpu.total')).toBeTruthy();
		expect(queryByText('Widgets')).toBeNull();
		// Has sources → the "no configurable settings" stub must NOT appear.
		expect(queryByText('This plugin has no settings.')).toBeNull();
	});

	it('renders "0 sensors" (no SensorList) for a source without a catalog, and a widget by type when it has no label', () => {
		const plugins: Plugin[] = [
			{
				id: 'p',
				name: 'P',
				// A source with no catalog() → 0 sensors, no SensorList rows.
				sources: [{ id: 'no-cat', start: async () => () => undefined }],
				widgets: [
					{
						// No `label` in the meta → the row falls back to the bare type string.
						meta: { type: 'spectrum', binds: 'none' },
						// oxlint-disable-next-line @typescript-eslint/no-explicit-any
						component: (() => null) as any
					}
				]
			}
		];
		const { getByText, queryByText } = renderPanel({ plugins, selectedId: 'p' });
		expect(getByText('0 sensors')).toBeTruthy();
		expect(queryByText('No sensors yet.')).toBeNull(); // SensorList suppressed at 0 ids
		// The bare type is the name, and is not repeated beside it.
		expect(getByText('spectrum')).toBeTruthy();
	});
});

describe('PluginsPanel packages list', () => {
	it('shows the no-packages stub and the inline install form when nothing is discovered', () => {
		const { getByText, getByLabelText } = renderPanel();
		expect(getByText('Install')).toBeTruthy();
		expect((getByLabelText('Package source') as HTMLInputElement).placeholder).toBe(
			'owner/repo or manifest URL'
		);
		expect(getByText(/None installed/)).toBeTruthy();
	});

	it('renders a package row with its name, version, and a singular contents subtext', () => {
		// One template + a theme + one sensor → both count ternaries take the singular ('') arm.
		act(() => packagesStore.set([pkgRow({ templates: 1, themeName: 'Midnight', sensors: 1 })]));
		const { getByText } = renderPanel();
		expect(getByText('Demo Pack')).toBeTruthy();
		expect(getByText('1.2.0')).toBeTruthy();
		// packageSubtext joins the contents with commas.
		expect(getByText('1 template, theme Midnight, 1 sensor')).toBeTruthy();
	});

	it('pluralizes the template and sensor counts when there is more than one', () => {
		act(() => packagesStore.set([pkgRow({ templates: 3, sensors: 2 })]));
		const { getByText } = renderPanel();
		expect(getByText('3 templates, 2 sensors')).toBeTruthy();
	});

	it('renders an "empty" subtext for a package that ships no templates, theme, or sensors', () => {
		act(() => packagesStore.set([pkgRow()]));
		const { getByText } = renderPanel();
		expect(getByText('Empty')).toBeTruthy();
	});

	it('says where the templates of a package are once it is on', () => {
		act(() => packagesStore.set([pkgRow({ templates: 2 })]));
		const view = renderPanel();
		const where = /^Listed under .+ in the Add list\.$/;
		expect(view.queryByText(where)).toBeNull();
		act(() => enabledPackages.set(['demo']));
		expect(view.getByText(where)).toBeVisible();
	});

	it('tells the user which capabilities await re-approval after an update', () => {
		act(() => packagesStore.set([pkgRow({ pendingConsent: ['templates', 'network'] })]));
		act(() => enabledPackages.set(['demo']));
		const { getByText } = renderPanel();
		const note = getByText('Turn off and on again to approve what changed: templates, network');
		expect(note.closest('[role="status"]')).not.toBeNull();
	});

	it('says what was skipped in a package that parsed with warnings, and keeps it switchable', () => {
		act(() => packagesStore.set([pkgRow({ warnings: ['dropped an unsupported template'] })]));
		const { getByText, getByLabelText } = renderPanel();
		expect(getByText('Skipped: dropped an unsupported template')).toBeTruthy();
		expect((getByLabelText('Enable Demo Pack') as HTMLInputElement).disabled).toBe(false);
	});

	it('shows why a package could not load, and disables its switch', () => {
		act(() => packagesStore.set([pkgRow({ error: 'bad manifest', version: '' })]));
		const { getByRole, getByLabelText } = renderPanel();
		expect(getByRole('alert')).toHaveTextContent('Could not load: bad manifest');
		expect((getByLabelText('Enable Demo Pack') as HTMLInputElement).disabled).toBe(true);
	});

	it('reflects the enabled allowlist in the toggle and emits togglePackage on change', () => {
		act(() => packagesStore.set([pkgRow()]));
		act(() => enabledPackages.set(['demo']));
		const { getByLabelText } = renderPanel();
		const box = getByLabelText('Enable Demo Pack') as HTMLInputElement;
		expect(box.checked).toBe(true);
		fireEvent.click(box); // unchecking
		expect(togglePackage).toHaveBeenCalledWith('demo', false, expect.any(Function));
	});

	it('wires the consent confirm callback through to window.confirm', () => {
		act(() => packagesStore.set([pkgRow()]));
		const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
		// Drive the consent path: when the panel toggles, togglePackage invokes the confirm callback
		// it was handed (the first-enable consent dialog) — assert it routes to window.confirm.
		vi.mocked(togglePackage).mockImplementation((_id, _enabled, confirmEnable) => {
			confirmEnable?.('Enable Demo Pack and allow network?');
			return Promise.resolve();
		});
		const { getByLabelText } = renderPanel();
		fireEvent.click(getByLabelText('Enable Demo Pack')); // enabling
		expect(confirmSpy).toHaveBeenCalledWith('Enable Demo Pack and allow network?');
	});

	it('shows the declared network hosts with the contents', () => {
		act(() => packagesStore.set([pkgRow({ hosts: ['api.example.com', 'cdn.example.com'] })]));
		const { getByText } = renderPanel();
		expect(getByText('Empty, uses api.example.com, cdn.example.com')).toBeTruthy();
	});

	it('removes a package after the confirm dialog is accepted', async () => {
		act(() => packagesStore.set([pkgRow()]));
		vi.spyOn(window, 'confirm').mockReturnValue(true);
		const { getByText } = renderPanel();
		fireEvent.click(getByText('Remove'));
		await waitFor(() => expect(removePackage).toHaveBeenCalledWith('demo'));
	});

	it('shows the reason inline on the row (no alert) when removal fails', async () => {
		act(() => packagesStore.set([pkgRow()]));
		vi.spyOn(window, 'confirm').mockReturnValue(true);
		const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
		vi.mocked(removePackage).mockResolvedValue({ ok: false, error: 'folder locked' });
		const { getByText, findByText } = renderPanel();
		fireEvent.click(getByText('Remove'));
		expect(await findByText('Remove failed: folder locked')).toBeTruthy();
		expect(alertSpy).not.toHaveBeenCalled();
	});

	it('does NOT remove when the confirm dialog is declined', async () => {
		act(() => packagesStore.set([pkgRow()]));
		vi.spyOn(window, 'confirm').mockReturnValue(false);
		const { getByText } = renderPanel();
		fireEvent.click(getByText('Remove'));
		// Give the (declined) async handler a tick — it must short-circuit before removePackage.
		await act(async () => undefined);
		expect(removePackage).not.toHaveBeenCalled();
	});

	it('installs from the inline form (trimmed source) and names the package that landed', async () => {
		// installPackage refreshes the discovered rows; simulate the new row appearing.
		vi.mocked(installPackage).mockImplementationOnce(async () => {
			packagesStore.set([pkgRow({ id: 'fresh', name: 'Fresh Pack' })]);
			return { ok: true };
		});
		const { getByText, getByLabelText, findByText } = renderPanel();
		const field = getByLabelText('Package source') as HTMLInputElement;
		const install = getByText('Install') as HTMLButtonElement;
		expect(install.disabled).toBe(true); // nothing typed yet
		fireEvent.change(field, { target: { value: '  owner/repo  ' } });
		expect(install.disabled).toBe(false);
		fireEvent.click(install);
		await waitFor(() => expect(installPackage).toHaveBeenCalledWith('owner/repo'));
		expect(await findByText(/^Installed Fresh Pack\./)).toBeTruthy();
		expect(field.value).toBe(''); // cleared for the next one
	});

	it('falls back to the typed source in the success line when no new row appeared (re-install)', async () => {
		act(() => packagesStore.set([pkgRow({ id: 'demo' })]));
		const { getByText, getByLabelText, findByText } = renderPanel();
		fireEvent.change(getByLabelText('Package source'), { target: { value: 'owner/demo' } });
		fireEvent.click(getByText('Install'));
		expect(await findByText(/^Installed owner\/demo\./)).toBeTruthy();
	});

	it('shows the reason inline (no alert) when the install fails, and a default when it has none', async () => {
		const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
		vi.mocked(installPackage).mockResolvedValue({ ok: false, error: 'not found' });
		const { getByText, getByLabelText, findByRole } = renderPanel();
		const field = getByLabelText('Package source') as HTMLInputElement;
		fireEvent.change(field, { target: { value: 'owner/repo' } });
		fireEvent.click(getByText('Install'));
		expect((await findByRole('alert')).textContent).toBe('Install failed: not found');
		expect(alertSpy).not.toHaveBeenCalled();
		expect(field.value).toBe('owner/repo'); // kept so it can be corrected
		vi.mocked(installPackage).mockResolvedValue({ ok: false });
		fireEvent.click(getByText('Install'));
		await waitFor(() =>
			expect(document.querySelector('[role="alert"]')?.textContent).toBe(
				'Install failed: install failed'
			)
		);
	});

	it('does not install when the form is submitted with an empty source (Enter in the field)', async () => {
		const { container } = renderPanel();
		fireEvent.submit(container.querySelector('form')!);
		await act(async () => undefined);
		expect(installPackage).not.toHaveBeenCalled();
	});

	it('offers a manual update check for a URL-installed row and surfaces an available update', async () => {
		act(() => packagesStore.set([pkgRow({ installedFrom: 'owner/repo' })]));
		const { getByText, findByText } = renderPanel();
		expect(getByText('Empty, from owner/repo')).toBeTruthy();
		fireEvent.click(getByText('Check for updates'));
		expect(checkPackageUpdate).toHaveBeenCalledWith('demo');
		// The available-update state surfaces an Update button + a version line.
		expect(await findByText('Version 2.0.0 is available. You have 1.0.0.')).toBeTruthy();
		fireEvent.click(getByText('Update'));
		await waitFor(() => expect(updatePackage).toHaveBeenCalledWith('demo'));
	});

	it('falls back to "Update failed" when the update returns an error-less failure', async () => {
		act(() => packagesStore.set([pkgRow({ installedFrom: 'owner/repo' })]));
		vi.mocked(updatePackage).mockResolvedValue({ ok: false }); // no `error` → default message
		const { getByText, findByText } = renderPanel();
		fireEvent.click(getByText('Check for updates'));
		fireEvent.click(await findByText('Update'));
		expect(await findByText('Update failed')).toBeTruthy();
	});

	it('reports "Up to date" when the manual check finds no newer version', async () => {
		act(() => packagesStore.set([pkgRow({ installedFrom: 'owner/repo' })]));
		vi.mocked(checkPackageUpdate).mockResolvedValue({
			ok: true,
			current: '1.2.0',
			latest: '1.2.0',
			updateAvailable: false
		});
		const { getByText, findByText } = renderPanel();
		fireEvent.click(getByText('Check for updates'));
		expect(await findByText('Up to date')).toBeTruthy();
	});

	it('surfaces the manual update-check error message when the check fails', async () => {
		act(() => packagesStore.set([pkgRow({ installedFrom: 'owner/repo' })]));
		vi.mocked(checkPackageUpdate).mockResolvedValue({ ok: false, error: 'network unreachable' });
		const { getByText, findByText } = renderPanel();
		fireEvent.click(getByText('Check for updates'));
		expect(await findByText('network unreachable')).toBeTruthy();
	});
});
