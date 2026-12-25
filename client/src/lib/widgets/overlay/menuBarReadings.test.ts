import { beforeEach, expect, it, vi } from 'vitest';
import { createTelemetryHub } from '../../core/telemetry';

const { ids, onSensors, send } = vi.hoisted(() => ({
	ids: vi.fn(),
	onSensors: vi.fn(),
	send: vi.fn()
}));
vi.mock('../../bridge/menubar', () => ({
	menuBarLocalSensors: ids,
	onMenuBarSensors: onSensors,
	sendMenuBarReadings: send
}));
import { startMenuBarReadings } from './menuBarReadings';

const settle = () => new Promise((done) => setTimeout(done));
const text = (sensor: string, value: string) => ({
	sensor,
	ts_ms: 1,
	value: { kind: 'text' as const, value }
});
let change: () => void;
beforeEach(() => {
	vi.resetAllMocks();
	send.mockResolvedValue(undefined);
	onSensors.mockImplementation(async (run) => {
		change = run;
		return () => undefined;
	});
});

it('sends what is known, then each change once, and follows the menu bar', async () => {
	const hub = createTelemetryHub();
	hub.ingest(text('np.title', 'One'));
	ids.mockResolvedValue(['np.title', 'np.artist']);
	const stop = startMenuBarReadings(hub);
	await settle();
	expect(send.mock.calls).toEqual([[{ 'np.title': 'One' }]]);
	hub.ingestBatch([text('np.title', 'Two'), text('np.artist', 'Someone')]);
	await settle();
	expect(send).toHaveBeenCalledTimes(2);
	expect(send).toHaveBeenLastCalledWith({ 'np.title': 'Two', 'np.artist': 'Someone' });
	ids.mockResolvedValue([]);
	change();
	await settle();
	hub.ingest(text('np.title', 'Three'));
	await settle();
	expect(send).toHaveBeenCalledTimes(2);
	stop();
});

it('sends nothing once it is stopped', async () => {
	const hub = createTelemetryHub();
	ids.mockResolvedValue(['np.title']);
	const stop = startMenuBarReadings(hub);
	await settle();
	hub.ingest(text('np.title', 'One'));
	stop();
	await settle();
	startMenuBarReadings(hub)(); // stopped before the list arrives
	await settle();
	expect(send).not.toHaveBeenCalled();
});

it('reports a failure and goes on', async () => {
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	const hub = createTelemetryHub();
	ids.mockRejectedValueOnce(new Error('no backend'));
	const stop = startMenuBarReadings(hub);
	await settle();
	expect(warn).toHaveBeenCalledOnce();
	hub.ingest(text('np.title', 'One'));
	ids.mockResolvedValue(['np.title']);
	change();
	await settle();
	expect(send).toHaveBeenCalledOnce();
	stop();
	warn.mockRestore();
});
