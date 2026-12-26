// What every connection's settings form has in common. Each form's own fields are in its own test;
// saving, "Saved" and stale results are in useSettingsOperations.test.ts.
import type { ComponentType } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { createTelemetryHub } from '../../core/telemetry';
import { feed, renderWithHub } from '../testHub';
import AgendaSettings from './AgendaSettings';
import HaSettings from './HaSettings';
import MqttSettings from './MqttSettings';
import RssSettings from './RssSettings';
import StocksSettings from './StocksSettings';
import WeatherSettings from './WeatherSettings';

type Call = (command: string, args?: unknown) => Promise<unknown>;
const invoke = vi.hoisted(() => vi.fn<Call>());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

const settle = () => act(async () => {});

interface Form {
	id: string;
	Panel: ComponentType;
	/** What the backend reports as configured, and the field that shows part of it. */
	status: Record<string, unknown>;
	field: string;
	shows: string;
	/** The same field before anything is configured. */
	blank: string;
	edit: string;
	submit?: string;
}

const forms: Form[] = [
	{
		id: 'rss',
		Panel: RssSettings,
		status: { url: 'https://example.com/feed.xml', title: '', count: 8, pollSeconds: 900 },
		field: 'Feeds, one address on each line',
		shows: 'https://example.com/feed.xml',
		blank: '',
		edit: 'https://other.test/rss'
	},
	{
		id: 'agenda',
		Panel: AgendaSettings,
		status: { hosts: ['calendar.example.com'], title: 'Work', pollSeconds: 900 },
		field: 'Title',
		shows: 'Work',
		blank: '',
		edit: 'Home'
	},
	{
		id: 'weather',
		Panel: WeatherSettings,
		status: { latitude: 51.5, longitude: -0.1, unit: 'celsius', pollSeconds: 900 },
		field: 'Latitude',
		shows: '51.5',
		blank: '',
		edit: '1.3'
	},
	{
		id: 'stocks',
		Panel: StocksSettings,
		status: { provider: 'yahoo', symbols: ['AAPL'], pollSeconds: 90 },
		field: 'Refresh, seconds',
		shows: '90',
		blank: '60',
		edit: '120'
	},
	{
		id: 'mqtt',
		Panel: MqttSettings,
		status: { host: 'broker.local', port: 1883, username: '', client_id: 'me', topics: [] },
		field: 'Host',
		shows: 'broker.local',
		blank: '',
		edit: 'other.local',
		submit: 'Connect'
	},
	{
		id: 'ha',
		Panel: HaSettings,
		status: { url: 'http://ha:8123', insecure: false, base_path: '' },
		field: 'Address',
		shows: 'http://ha:8123',
		blank: '',
		edit: 'http://other:8123',
		submit: 'Connect'
	}
];

beforeEach(() => invoke.mockReset());

describe.each(forms)('$id settings', (form) => {
	const { id, Panel, field, submit = 'Save' } = form;
	const status = { configured: true, ...form.status };
	const input = () => screen.getByLabelText<HTMLInputElement>(field);

	it('connects, shows the live connection and reports a save that fails', async () => {
		invoke.mockImplementation(async (command) => {
			if (command === `${id}_config_status`) return status;
			if (command === `save_${id}_config`) throw new Error('disk full');
			return [];
		});
		const hub = createTelemetryHub();
		renderWithHub(<Panel />, hub);
		await settle();
		expect(input().value).toBe(form.shows);
		expect(invoke.mock.calls.map(([command]) => command)).toContain(`${id}_connect`);
		expect(screen.getByText('Not connected')).toBeVisible();
		feed(hub, { [`${id}.status`]: 'connected' });
		expect(screen.getByText('Connected')).toBeVisible();

		fireEvent.click(screen.getByRole('button', { name: submit }));
		expect(await screen.findByText(/Couldn.t save: disk full/)).toBeVisible();
		expect(screen.queryByText('Saved')).toBeNull();
	});

	it('stays usable without a backend, and a late answer does not undo an edit', async () => {
		invoke.mockRejectedValue(new Error('no backend'));
		const { unmount } = renderWithHub(<Panel />);
		await settle();
		expect(input().value).toBe(form.blank);
		unmount();

		let answer!: (value: unknown) => void;
		invoke.mockImplementation((command) =>
			command === `${id}_config_status`
				? new Promise((resolve) => (answer = resolve))
				: Promise.resolve([])
		);
		renderWithHub(<Panel />);
		fireEvent.change(input(), { target: { value: form.edit } });
		await act(async () => answer(status));
		expect(input().value).toBe(form.edit);
	});

	it('ignores answers that arrive after it was closed', async () => {
		const errors = vi.spyOn(console, 'error');
		invoke.mockImplementation(async (command) => (command === `${id}_config_status` ? status : []));
		renderWithHub(<Panel />).unmount();
		await settle();
		expect(errors).not.toHaveBeenCalled();
		errors.mockRestore();
	});
});
