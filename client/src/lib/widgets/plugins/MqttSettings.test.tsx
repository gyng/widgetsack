import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';

// Mock the MQTT command adapter (the source it drives uses these too). Password is write-only.
vi.mock('./mqtt-commands', () => ({
	mqttConfigStatus: vi.fn(() =>
		Promise.resolve({
			configured: true,
			host: 'broker.local',
			port: 1883,
			username: 'u',
			client_id: 'personal-id',
			topics: ['zigbee2mqtt/#', 'tasmota/SENSOR'],
			tls: false,
			insecure: false,
			discovery: true
		})
	),
	saveMqttConfig: vi.fn(() => Promise.resolve()),
	mqttConnect: vi.fn(() => Promise.resolve()),
	mqttReconnect: vi.fn(() => Promise.resolve()),
	mqttCatalog: vi.fn(() =>
		Promise.resolve([
			{ id: 'mqtt.zigbee2mqtt/temp', topic: 'zigbee2mqtt/temp', label: 'Temp', unit: '°C' }
		])
	)
}));
vi.mock('../../overlay', () => ({ copyToClipboard: vi.fn(() => Promise.resolve(true)) }));

import MqttSettings from './MqttSettings';
import { mqttCatalog, mqttReconnect, saveMqttConfig } from './mqtt-commands';
import { copyToClipboard } from '../../overlay';
import { renderWithHub } from '../testHub';

const renderPanel = () => renderWithHub(<MqttSettings />);

// Opens one of the form's nested sections.
const open = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => vi.clearAllMocks());

describe('MqttSettings', () => {
	it('prefills the broker form and never shows a password', async () => {
		const { container } = renderPanel();
		const host = container.querySelector('input[type="text"]') as HTMLInputElement;
		await waitFor(() => expect(host.value).toBe('broker.local'));
		const pw = container.querySelector('input[type="password"]') as HTMLInputElement;
		expect(pw.value).toBe('');
	});

	it('saves the parsed topic list then reconnects', async () => {
		const { getByText, container } = renderPanel();
		const host = container.querySelector('input[type="text"]') as HTMLInputElement;
		await waitFor(() => expect(host.value).toBe('broker.local'));
		fireEvent.click(getByText('Connect'));
		await waitFor(() =>
			expect(saveMqttConfig).toHaveBeenCalledWith(
				expect.objectContaining({
					host: 'broker.local',
					topics: ['zigbee2mqtt/#', 'tasmota/SENSOR'],
					discovery: true
				})
			)
		);
		await waitFor(() => expect(mqttReconnect).toHaveBeenCalled());
	});

	it('lists catalog topics and copies the mqtt.<topic> id', async () => {
		const { findByText, getByLabelText } = renderPanel();
		open(/^Received topics/);
		await findByText('Temp');
		fireEvent.click(getByLabelText('Copy sensor id mqtt.zigbee2mqtt/temp'));
		expect(copyToClipboard).toHaveBeenCalledWith('mqtt.zigbee2mqtt/temp');
	});

	it('edits every broker field, toggles the options and folds them into the save body', async () => {
		const { container, getByText, getByLabelText } = renderPanel();
		const host = container.querySelector('input[type="text"]') as HTMLInputElement;
		await waitFor(() => expect(host.value).toBe('broker.local'));

		open(/^Advanced/);
		fireEvent.change(host, { target: { value: 'mqtt.example' } });
		const port = container.querySelector('input[type="number"]') as HTMLInputElement;
		fireEvent.change(port, { target: { value: '8883' } });
		const username = getByLabelText('Username') as HTMLInputElement;
		fireEvent.change(username, { target: { value: 'alice' } });
		const password = container.querySelector('input[type="password"]') as HTMLInputElement;
		fireEvent.change(password, { target: { value: 'secret' } });
		const clientId = getByLabelText('Client ID') as HTMLInputElement;
		fireEvent.change(clientId, { target: { value: 'cid' } });

		// Removing a topic chip drives the TokenListField onChange.
		fireEvent.click(getByLabelText('Remove tasmota/SENSOR'));

		// Discovery defaults ON (status.discovery=true) → toggle it OFF; flip TLS + insecure ON.
		const discovery = [...container.querySelectorAll('input[type="checkbox"]')].find((c) =>
			c.closest('label')?.textContent?.includes('discovery')
		) as HTMLInputElement;
		const tls = [...container.querySelectorAll('input[type="checkbox"]')].find((c) =>
			c.closest('label')?.textContent?.includes('Use TLS')
		) as HTMLInputElement;
		const insecure = [...container.querySelectorAll('input[type="checkbox"]')].find((c) =>
			c.closest('label')?.textContent?.includes('self-signed')
		) as HTMLInputElement;
		fireEvent.click(discovery);
		fireEvent.click(tls);
		fireEvent.click(insecure);
		// The self-signed warning renders once insecure is checked.
		expect(getByText(/only for a trusted LAN broker/)).toBeTruthy();

		fireEvent.click(getByText('Connect'));
		await waitFor(() =>
			expect(saveMqttConfig).toHaveBeenCalledWith(
				expect.objectContaining({
					host: 'mqtt.example',
					port: 8883,
					username: 'alice',
					password: 'secret',
					clientId: 'cid',
					topics: ['zigbee2mqtt/#'],
					tls: true,
					insecure: true,
					discovery: false
				})
			)
		);
	});

	it('falls back to port 1883 when the port field is cleared', async () => {
		const { container, getByText } = renderPanel();
		const host = container.querySelector('input[type="text"]') as HTMLInputElement;
		await waitFor(() => expect(host.value).toBe('broker.local'));
		const port = container.querySelector('input[type="number"]') as HTMLInputElement;
		fireEvent.change(port, { target: { value: '' } });
		fireEvent.click(getByText('Connect'));
		await waitFor(() =>
			expect(saveMqttConfig).toHaveBeenCalledWith(expect.objectContaining({ port: 1883 }))
		);
	});

	it('refreshes the topic catalog on demand and falls back to the topic when an entry has no label', async () => {
		// First mount loads the default catalog; the refresh returns a label-less entry → topic fallback.
		const { findByText, getByText } = renderPanel();
		open(/^Received topics/);
		await findByText('Temp');
		vi.mocked(mqttCatalog).mockResolvedValueOnce([
			{ id: 'mqtt.tasmota/x', topic: 'tasmota/x', label: null, unit: null }
		]);
		fireEvent.click(getByText('Refresh'));
		// The label-less entry renders its topic as the name (e.label ?? e.topic).
		const name = await findByText('tasmota/x');
		expect(name).toBeTruthy();
	});
});
