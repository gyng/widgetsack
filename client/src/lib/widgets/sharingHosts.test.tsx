// The widgets that can share their result as a sensor do, under the name they are given.
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const { invoke, share } = vi.hoisted(() => ({ invoke: vi.fn(), share: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('../bridge/sharedSensors', () => ({
	sharesSensors: () => true,
	shareWidgetSensors: share
}));
vi.mock('./plugins/service-health-commands', () => ({
	checkServiceHealth: async () => ({ status: 200, latencyMs: 42, certificateDays: 9, error: null })
}));
vi.mock('../ddc/monitors', () => ({
	listMonitorInputs: async () => [
		{
			gdi: 'one',
			key: 'one',
			name: 'Desk',
			primary: true,
			inputs: [15, 17],
			current_input: 17,
			width: 1,
			height: 1,
			refresh_hz: 60
		}
	],
	setMonitorInput: vi.fn(),
	setMonitorVolume: vi.fn()
}));
import CommandHost from './CommandHost';
import MonitorSwitchHost from './MonitorSwitchHost';
import ServiceHealthHost from './ServiceHealthHost';

beforeEach(() => share.mockReset().mockResolvedValue(undefined));

it('shares how a service is', async () => {
	render(<ServiceHealthHost url="https://nas" sensorName="NAS" />);
	await vi.waitFor(() =>
		expect(share).toHaveBeenCalledWith(expect.any(String), {
			'widget.nas': 'certificate warning',
			'widget.nas.up': 1,
			'widget.nas.ms': 42,
			'widget.nas.cert': 9
		})
	);
});

it('goes on checking a shared service while nobody sees the page', async () => {
	const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
	const { rerender } = render(<ServiceHealthHost url="https://nas" sensorName="NAS" />);
	await vi.waitFor(() =>
		expect(share).toHaveBeenLastCalledWith(
			expect.any(String),
			expect.objectContaining({ 'widget.nas.up': 1 })
		)
	);
	document.dispatchEvent(new Event('visibilitychange'));
	// Without an address there is nothing to say, least of all the old service's state.
	rerender(<ServiceHealthHost url="" sensorName="NAS" />);
	await vi.waitFor(() => expect(share).toHaveBeenLastCalledWith(expect.any(String), {}));
	hidden.mockRestore();
});

it('shares what a command printed, once it has run', async () => {
	invoke.mockResolvedValue({ stdout: '7\n', stderr: '', exitCode: 0, truncated: false });
	render(<CommandHost command="count" sensorName="Mail" />);
	expect(share).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole('button'));
	await vi.waitFor(() =>
		expect(share).toHaveBeenCalledWith(expect.any(String), {
			'widget.mail': 7,
			'widget.mail.exit': 0
		})
	);
	invoke.mockRejectedValue('timed out');
	fireEvent.click(screen.getByRole('button'));
	await vi.waitFor(() =>
		expect(share).toHaveBeenLastCalledWith(expect.any(String), {
			'widget.mail': '',
			'widget.mail.exit': -1
		})
	);
});

it("shares a monitor's input by the name the user gave it", async () => {
	render(<MonitorSwitchHost sources="0x11=Console" sensorName="desk" />);
	await vi.waitFor(() =>
		expect(share).toHaveBeenCalledWith(expect.any(String), { 'widget.desk': 'Console' })
	);
});
