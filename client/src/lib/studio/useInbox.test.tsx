import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	mac: true,
	layout: null as string | null,
	bar: vi.fn(),
	blocked: vi.fn(),
	listeners: [] as (() => void)[],
	stop: vi.fn(),
	listen: vi.fn()
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: mocks.listen }));
vi.mock('../keyNames', () => ({
	get onMac() {
		return mocks.mac;
	}
}));
vi.mock('../bridge/layouts', () => ({ loadLayoutRaw: async () => mocks.layout }));
vi.mock('../bridge/menubar', () => ({ loadMenuBarConfig: mocks.bar }));
vi.mock('../appUpdate', async () => {
	const { createStore } = await import('../../stores/createStore');
	const update = { updateAvailable: true, latest: '9.0.0', current: '1.0.0', url: '' };
	return {
		getAppPrefs: async () => ({ tray_widgets: [] }),
		claudeNeedsKeychain: mocks.blocked,
		updateAsideStore: createStore(null),
		useAppUpdate: () => update
	};
});
import { createTelemetryHub } from '../core/telemetry';
import type { Plugin } from '../widgets/plugin';
import { requestUsageRefresh } from '../widgets/plugins/ai-usage-source';
import { dismiss, dismissedStore } from './inboxState';
import { useInbox } from './useInbox';

const plugins = [
	{ id: 'mqtt', name: 'MQTT', statusSensor: 'mqtt.status' },
	{
		id: 'weather',
		name: 'Weather',
		statusSensor: 'weather.status',
		widgets: [{ meta: { type: 'weather' } }]
	},
	{ id: 'plain', name: 'Plain' }
] as unknown as Plugin[];
const text = (sensor: string, value: string) => ({
	sensor,
	ts_ms: 0,
	value: { kind: 'text' as const, value }
});
const rect = { x: 0, y: 0, w: 10, h: 10 };
const layout = (unit: object, defs?: object[]) =>
	JSON.stringify({
		version: 2,
		monitors: {
			default: {
				root: { id: 'root', kind: 'col', children: [] },
				floating: [{ id: 'f', rect, unit: { id: 'u', rect, config: {}, ...unit } }]
			}
		},
		...(defs && { library: { version: 1, defs } })
	});
const def = (id: string, children: object[]) => ({
	id,
	name: id,
	size: { w: 10, h: 10 },
	child: { id: 'box', kind: 'col', children: children.map((unit) => ({ id: 'l', unit })) }
});
const command = {
	id: 'c',
	rect,
	type: 'aiusage',
	config: { providers: [{ source: 'command', command: 'x' }] }
};

beforeEach(() => {
	vi.useFakeTimers();
	mocks.mac = true;
	mocks.layout = null;
	mocks.bar.mockReset().mockResolvedValue({ enabled: true, items: [{ sensor: 'ai.claude.week' }] });
	mocks.blocked.mockReset().mockResolvedValue(true);
	mocks.listeners = [];
	mocks.stop.mockReset();
	mocks.listen.mockReset().mockImplementation(async (_: string, run: () => void) => {
		mocks.listeners.push(run);
		return mocks.stop;
	});
	dismissedStore.set([]);
});
afterEach(() => vi.useRealTimers());

const settle = () => act(async () => vi.advanceTimersByTime(0));
const open = async () => {
	const hub = createTelemetryHub();
	const hook = renderHook(() => useInbox(hub, plugins, false).map((item) => item.id));
	await settle();
	return { hub, hook };
};

it('follows the menu bar, the layout once it rests, the statuses and what is dismissed', async () => {
	const { hub, hook } = await open();
	expect(hook.result.current).toEqual(['claude', 'update:9.0.0']);

	mocks.blocked.mockResolvedValue(false);
	mocks.layout = layout(
		{ kind: 'group', def: 'd', size: rect, child: { id: 'own', kind: 'col', children: [] } },
		[def('d', [command, { id: 't', rect, type: 'text', config: {}, sensor: 'mqtt.door' }])]
	);
	await act(async () => mocks.listeners.forEach((run) => run()));
	await act(async () => vi.advanceTimersByTime(900));
	expect(hook.result.current).toEqual(['claude', 'update:9.0.0']);
	await act(async () => vi.advanceTimersByTime(200));
	expect(hook.result.current).toEqual(['command:x', 'update:9.0.0']);

	act(() => {
		hub.ingest(text('mqtt.status', 'connecting'));
		hub.ingest(text('ai.claude.status', 'expired'));
	});
	expect(hook.result.current).toEqual(['command:x', 'Claude usage:expired', 'update:9.0.0']);
	act(() => hub.ingest(text('mqtt.status', 'error')));
	const [, problem] = hook.result.current;
	expect(hook.result.current).toHaveLength(4);
	act(() => hub.ingest(text('mqtt.status', 'connecting')));
	expect(hook.result.current).toHaveLength(4); // trying again says nothing new
	act(() => {
		dismiss(problem);
		dismiss('command:x');
	});
	expect(hook.result.current).toEqual(['Claude usage:expired', 'update:9.0.0']);
	hook.unmount();
	await settle();
	expect(mocks.stop).toHaveBeenCalled();
});

it('asks only for sensors of what is in use', async () => {
	mocks.bar.mockResolvedValue({ enabled: false, items: [{ sensor: 'ai.codex.week' }] });
	mocks.layout = layout({ type: 'text' }, [
		def('unused', [{ id: 'w', rect, config: {}, type: 'weather' }])
	]);
	const { hub } = await open();
	expect(hub.activeSensorIds()).toEqual([]);
	mocks.layout = layout({ type: 'weather' });
	await act(async () => requestUsageRefresh());
	expect(hub.activeSensorIds()).toEqual(['weather.status']);
});

it.each(['{}', '[null]'])(
	'leaves a file with a broken library (%s) to its recovery',
	async (defs) => {
		mocks.layout = layout(command).replace(/}$/, `,"library":{"version":1,"defs":${defs}}}`);
		expect((await open()).hook.result.current).toEqual(['claude', 'update:9.0.0']);
	}
);

it('asks nothing of a Mac elsewhere', async () => {
	mocks.mac = false;
	expect((await open()).hook.result.current).toEqual(['update:9.0.0']);
	expect(mocks.bar).not.toHaveBeenCalled();
	expect(mocks.blocked).not.toHaveBeenCalled();
});

it('survives what cannot be read, and a read that ends too late', async () => {
	mocks.layout = '{';
	mocks.bar.mockRejectedValue('no');
	mocks.blocked.mockRejectedValue('no');
	mocks.listen.mockRejectedValue('no');
	const { hook } = await open();
	expect(hook.result.current).toEqual(['update:9.0.0']);
	hook.unmount();
	const hub = createTelemetryHub();
	renderHook(() => useInbox(hub, plugins, true)).unmount();
	await settle();
});
