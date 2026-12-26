import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, type RenderResult } from '@testing-library/react';

// Capture the Tauri event handlers the component registers, so a test can fire drag/arrange events.
const handlers: Record<string, (e: { payload: unknown }) => unknown> = {};
vi.mock('@tauri-apps/api/event', () => ({
	listen: vi.fn((name: string, cb: (e: { payload: unknown }) => unknown) => {
		handlers[name] = cb;
		return Promise.resolve(() => delete handlers[name]);
	})
}));
vi.mock('@tauri-apps/api/window', () => ({ currentMonitor: vi.fn() }));

type Pointer = { x: number; y: number; shift: boolean };
type Monitor = Awaited<ReturnType<typeof currentMonitor>>;
const readLayout = vi.fn<() => Promise<string>>();
const pointerProbe = vi.fn<() => Promise<Pointer>>();
const snapWindow = vi.fn<(hwnd: number, rect: unknown) => Promise<boolean>>();
const listWindows = vi.fn<() => Promise<ReturnType<typeof notepad>[]>>();
vi.mock('../overlay', () => ({
	monitorParam: () => null,
	loadLayoutRaw: () => readLayout(),
	pointerProbe: () => pointerProbe(),
	snapWindow: (hwnd: number, rect: unknown) => snapWindow(hwnd, rect),
	listWindows: () => listWindows()
}));

import DragSnapLayer from './DragSnapLayer';
import { currentMonitor } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';

// ---- layouts: one monitor whose zones all accept Notepad ----

const zone = (id: string, x = 0) => ({
	id,
	unit: {
		id,
		type: 'zone',
		rect: { x, y: 0, w: 960, h: 1080 },
		config: { matchExe: 'notepad.exe' }
	}
});
const layoutOf = (floating: unknown[], docked: unknown[] = [], defs: unknown[] = []) =>
	JSON.stringify({
		version: 2,
		monitors: { default: { root: { id: 'root', kind: 'col', children: docked }, floating } },
		library: { version: 1, defs }
	});
const LEFT = layoutOf([zone('z1')]);
const RIGHT = layoutOf([zone('z2', 960)]);
const NONE = layoutOf([]);
/** In the flow tree, so its place is only known by measuring the rendered element. */
const DOCKED = layoutOf([], [zone('dz')]);

const LEFT_RECT = { x: 0, y: 0, w: 960, h: 1080 };
const IN_LEFT = { x: 480, y: 540, shift: true };

const notepad = (hwnd = 42) => ({
	hwnd,
	exe: 'C:\\Windows\\System32\\Notepad.exe',
	className: 'Notepad',
	title: 'Untitled - Notepad',
	rect: { x: 0, y: 0, w: 100, h: 100 }
});
const monitorAt = (x: number, y: number, width: number, height: number, scaleFactor: number) =>
	({ position: { x, y }, size: { width, height }, scaleFactor }) as Monitor;

/** What the overlay renders for a docked zone (happy-dom has no layout, so its boxes are given). */
function renderedZone(id: string | null, box = [100, 200, 800, 600], origin = [0, 0]) {
	const at =
		([x, y, w, h]: number[]) =>
		() =>
			new DOMRect(x, y, w, h);
	const world = document.createElement('div');
	world.className = 'world';
	world.getBoundingClientRect = at([...origin, 1920, 1080]);
	const element = document.createElement('div');
	element.dataset.type = 'zone';
	if (id) element.dataset.w = id;
	element.getBoundingClientRect = at(box);
	const parent = document.createElement('div');
	parent.append(element);
	world.append(parent);
	document.body.append(world);
	return { element, parent };
}

// ---- what a user or the system does ----

const run = (what: () => unknown = () => {}, ms = 0) =>
	act(async () => {
		await what();
		await vi.advanceTimersByTimeAsync(ms);
	});
const emit = (name: string, payload: unknown = {}) => run(() => handlers[name]?.({ payload }));
const layoutChanged = () => emit('layout_changed');
const arrange = () => emit('arrange_zones');
const startDrag = (hwnd = 7) => emit('win_drag_start', { hwnd });
const poll = () => run(undefined, 33);
const release = (pointer: Pointer | null = IN_LEFT, hwnd = 7) =>
	emit('win_drag_end', { hwnd, pointer });
/** Fire without waiting: something it reads is still held back. */
const begin = (name: string, payload: unknown = {}) =>
	act(async () => {
		void handlers[name]?.({ payload });
		await Promise.resolve();
	});

/** Holds back the next call of a mock until the test settles it. */
function hold<T>(mock: { mockImplementationOnce(fn: () => Promise<T>): unknown }) {
	let resolve!: (value: T) => void, reject!: (error: Error) => void;
	const pending = new Promise<T>((yes, no) => ([resolve, reject] = [yes, no]));
	mock.mockImplementationOnce(() => pending);
	return {
		resolve: (value: T) => run(() => resolve(value)),
		reject: (error: Error) => run(() => reject(error))
	};
}

let view: RenderResult;
let warn: ReturnType<typeof vi.spyOn>;
async function open(layout = LEFT) {
	readLayout.mockResolvedValue(layout);
	view = render(<DragSnapLayer />);
	await run();
}
const highlight = () => view.container.querySelector<HTMLElement>('.zone-drag-highlight');

beforeEach(() => {
	vi.useFakeTimers();
	warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
	for (const name of Object.keys(handlers)) delete handlers[name];
	readLayout.mockReset().mockResolvedValue(LEFT);
	pointerProbe.mockReset().mockResolvedValue(IN_LEFT);
	snapWindow.mockReset().mockResolvedValue(true);
	listWindows.mockReset().mockResolvedValue([notepad()]);
	vi.mocked(currentMonitor)
		.mockReset()
		.mockResolvedValue(monitorAt(0, 0, 1920, 1080, 1));
});
afterEach(() => {
	view.unmount();
	vi.useRealTimers();
	vi.restoreAllMocks();
	document.querySelectorAll('.world').forEach((el) => el.remove());
});

describe('dragging a window', () => {
	it('highlights the zone under a Shift-drag, and snaps the window into it on release', async () => {
		await open(
			layoutOf([
				{ id: 'g1', unit: { id: 'g1', kind: 'group', size: { w: 50, h: 50 }, child: null } },
				{ id: 'w1', unit: { ...zone('w1').unit, type: 'clock' } },
				zone('z1')
			])
		);
		await startDrag();
		await poll();
		expect(highlight()!.style).toMatchObject({ left: '0px', width: '960px' });
		await release();
		expect(highlight()).toBeNull();
		expect(snapWindow).toHaveBeenCalledExactlyOnceWith(7, LEFT_RECT);
	});

	it.each([
		['Shift is up', { ...IN_LEFT, shift: false }],
		['the pointer has left the zone', { ...IN_LEFT, x: 1500 }],
		['the pointer could not be read', null]
	])('does not snap when %s at release, whatever was highlighted', async (_, pointer) => {
		await open();
		await startDrag();
		await poll();
		expect(highlight()).not.toBeNull();
		await release(pointer);
		expect(snapWindow).not.toHaveBeenCalled();
	});

	it('ignores the release of another window', async () => {
		await open();
		await startDrag(8);
		await poll();
		await release(IN_LEFT, 7);
		expect(snapWindow).not.toHaveBeenCalled();
		expect(highlight()).not.toBeNull();
		await release(IN_LEFT, 8);
		expect(snapWindow).toHaveBeenCalledWith(8, LEFT_RECT);
	});

	it('snaps into a docked zone as measured, unless it is hidden by then', async () => {
		const { element } = renderedZone('dz');
		await open(DOCKED);
		await startDrag();
		await poll();
		await release();
		expect(snapWindow).toHaveBeenCalledExactlyOnceWith(7, { x: 100, y: 200, w: 800, h: 600 });
		await startDrag();
		await poll();
		expect(highlight()).not.toBeNull();
		element.style.visibility = 'hidden';
		await release();
		expect(snapWindow).toHaveBeenCalledOnce();
	});

	it('uses the default origin when the monitor is unknown', async () => {
		vi.mocked(currentMonitor).mockResolvedValue(null);
		await open();
		await startDrag();
		await release();
		expect(snapWindow).toHaveBeenCalledWith(7, LEFT_RECT);
	});

	it('never has more than one pointer probe in flight', async () => {
		await open();
		const probe = hold(pointerProbe);
		await startDrag();
		await run(undefined, 250);
		expect(pointerProbe).toHaveBeenCalledOnce();
		await probe.resolve(IN_LEFT);
		await poll();
		expect(pointerProbe).toHaveBeenCalledTimes(2);
	});

	it('does not restore the highlight from a probe that outlives its drag', async () => {
		await open();
		const probe = hold(pointerProbe);
		await startDrag();
		await poll();
		await release();
		await probe.resolve(IN_LEFT);
		expect(highlight()).toBeNull();
		expect(snapWindow).toHaveBeenCalledWith(7, LEFT_RECT);
	});

	it('does not let a stale probe arm an old zone for the next window', async () => {
		await open();
		await startDrag(7);
		await poll();
		expect(highlight()).not.toBeNull();
		const probe = hold(pointerProbe);
		await poll();
		readLayout.mockResolvedValue(RIGHT);
		await layoutChanged();
		await startDrag(8);
		await probe.resolve(IN_LEFT);
		expect(highlight()).toBeNull();
		await release(IN_LEFT, 8);
		expect(snapWindow).not.toHaveBeenCalled();
	});

	it.each(['unmount', 'next drag'])(
		'drops a release whose monitor is read after %s',
		async (by) => {
			await open();
			await startDrag();
			const monitor = hold(vi.mocked(currentMonitor));
			await begin('win_drag_end', { hwnd: 7, pointer: IN_LEFT });
			if (by === 'unmount') view.unmount();
			else await startDrag(8);
			await monitor.resolve(null);
			expect(snapWindow).not.toHaveBeenCalled();
		}
	);

	it.each(['end', 'unmount'])('does not poll when the drag meets its %s first', async (ending) => {
		await open();
		const monitor = hold(vi.mocked(currentMonitor));
		await begin('win_drag_start', { hwnd: 7 });
		if (ending === 'end') await release({ ...IN_LEFT, shift: false });
		else view.unmount();
		await monitor.resolve(null);
		await run(undefined, 100);
		expect(pointerProbe).not.toHaveBeenCalled();
		expect(snapWindow).not.toHaveBeenCalled();
	});

	it.each(['monitor', 'pointer'])('stops a drag whose %s cannot be read', async (failure) => {
		await open();
		const error = new Error('temporary native read failure');
		if (failure === 'monitor') vi.mocked(currentMonitor).mockRejectedValueOnce(error);
		else pointerProbe.mockRejectedValueOnce(error);
		await startDrag();
		await run(undefined, 100);
		await release();
		expect(snapWindow).not.toHaveBeenCalled();
		expect(highlight()).toBeNull();
		expect(warn).toHaveBeenCalledWith('Zone drag failed', error);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('is quiet about a probe that fails after its drag, not about a window that closed', async () => {
		await open();
		const probe = hold(pointerProbe);
		await startDrag();
		await poll();
		await release();
		await probe.reject(new Error('obsolete failure'));
		expect(warn).not.toHaveBeenCalled();
		await startDrag();
		await poll();
		const error = new Error('window no longer exists');
		snapWindow.mockRejectedValueOnce(error);
		await release();
		expect(warn).toHaveBeenCalledWith('Zone drag failed', error);
		expect(highlight()).toBeNull();
	});
});

describe('arranging windows', () => {
	it.each(['drag', 'arrange'])('reads the monitor position and scale before %s', async (mode) => {
		await open();
		vi.mocked(currentMonitor).mockResolvedValue(monitorAt(2000, 100, 2880, 1620, 1.5));
		if (mode === 'arrange') await arrange();
		else {
			await startDrag(42);
			await release({ x: 2480, y: 640, shift: true }, 42);
		}
		expect(snapWindow).toHaveBeenCalledWith(42, { x: 2000, y: 100, w: 1440, h: 1620 });
	});

	it('measures docked zones, and skips those not on screen', async () => {
		const { element, parent } = renderedZone('dz');
		await open(DOCKED);
		await arrange();
		expect(snapWindow).toHaveBeenCalledExactlyOnceWith(42, { x: 100, y: 200, w: 800, h: 600 });
		const without = async (hide: () => void, show: () => void) => {
			hide();
			await arrange();
			expect(snapWindow, String(hide)).toHaveBeenCalledOnce();
			show();
		};
		await without(
			() => (parent.dataset.hidden = ''),
			() => delete parent.dataset.hidden
		);
		for (const value of ['hidden', 'collapse'])
			await without(
				() => (element.style.visibility = value),
				() => (element.style.visibility = '')
			);
		await without(
			() => delete element.dataset.w,
			() => (element.dataset.w = 'dz')
		);
		element.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
		await arrange();
		expect(snapWindow).toHaveBeenCalledOnce();
	});

	it.each(['docked', 'floating'])('finds a zone in a %s reusable widget', async (placement) => {
		const inner = zone('dz');
		inner.unit.config.matchExe = 'other.exe';
		const size = { w: 800, h: 600 };
		const group = {
			id: 'group',
			unit: {
				id: 'group',
				kind: 'group',
				def: 'zones',
				size,
				child: { id: 'fallback', kind: 'col', children: [] },
				params: { exe: 'notepad.exe' }
			}
		};
		const def = {
			id: 'zones',
			name: 'Zones',
			size,
			child: inner,
			params: [{ key: 'exe', target: 'unit.config.matchExe' }]
		};
		renderedZone('group/dz', [120, 230, 800, 600], [20, 30]);
		await open(
			placement === 'docked' ? layoutOf([], [group], [def]) : layoutOf([group], [], [def])
		);
		await arrange();
		expect(snapWindow).toHaveBeenCalledWith(42, { x: 100, y: 200, w: 800, h: 600 });
	});

	it('stops between two windows when the layout changes', async () => {
		listWindows.mockResolvedValue([notepad(42), notepad(43)]);
		await open(layoutOf([zone('z1'), zone('z2', 960)]));
		const first = hold(snapWindow);
		await begin('arrange_zones');
		expect(snapWindow).toHaveBeenCalledOnce();
		await layoutChanged();
		await first.resolve(true);
		expect(snapWindow).toHaveBeenCalledOnce();
	});

	it.each(['unmount', 'newer request'])('drops a window list that %s overtook', async (by) => {
		await open();
		const windows = hold(listWindows);
		await begin('arrange_zones');
		if (by === 'unmount') view.unmount();
		else await arrange();
		await windows.resolve([notepad(7)]);
		expect(snapWindow).not.toHaveBeenCalledWith(7, expect.anything());
		expect(snapWindow).toHaveBeenCalledTimes(by === 'unmount' ? 0 : 1);
	});

	it.each(['unmount', 'newer request'])('is quiet about a failure that %s overtook', async (by) => {
		await open();
		const windows = hold(listWindows);
		await begin('arrange_zones');
		if (by === 'unmount') view.unmount();
		else await arrange();
		await windows.reject(new Error('obsolete failure'));
		expect(warn).not.toHaveBeenCalled();
	});

	it('reports a failure to read the monitor or the windows, or to move one', async () => {
		await open();
		const error = new Error('temporary native failure');
		for (const mock of [vi.mocked(currentMonitor), listWindows, snapWindow]) {
			(mock as typeof listWindows).mockRejectedValueOnce(error);
			warn.mockClear();
			await arrange();
			expect(warn).toHaveBeenCalledWith('Zone arrangement failed', error);
		}
	});
});

describe('layout changes', () => {
	it.each(['idle', 'probe', 'monitor'])(
		'drops the highlight at once and finds the new zones, while %s',
		async (stage) => {
			await open();
			await startDrag();
			await poll();
			expect(highlight()).not.toBeNull();
			if (stage === 'monitor') await layoutChanged();
			const probe = stage === 'probe' && hold(pointerProbe);
			const monitor = stage === 'monitor' && hold(vi.mocked(currentMonitor));
			if (stage !== 'idle') await poll();
			const layout = hold(readLayout);
			await begin('layout_changed');
			if (probe) await probe.resolve(IN_LEFT);
			if (monitor) await monitor.resolve(null);
			await poll();
			expect(highlight()).toBeNull();
			await layout.resolve(RIGHT);
			pointerProbe.mockResolvedValue({ ...IN_LEFT, x: 1080 });
			await poll();
			expect(highlight()!.style.left).toBe('960px');
		}
	);

	it.each(['arrange monitor', 'arrange windows', 'release monitor', 'drag monitor'])(
		'uses no cached zone when a reload starts during %s',
		async (stage) => {
			await open();
			if (stage === 'release monitor') await startDrag();
			const windows = stage === 'arrange windows' && hold(listWindows);
			const monitor = !windows && hold(vi.mocked(currentMonitor));
			if (stage === 'release monitor') await begin('win_drag_end', { hwnd: 7, pointer: IN_LEFT });
			else if (stage === 'drag monitor') await begin('win_drag_start', { hwnd: 7 });
			else await begin('arrange_zones');
			const layout = hold(readLayout);
			await begin('layout_changed');
			if (windows) await windows.resolve([notepad()]);
			if (monitor) await monitor.resolve(null);
			expect(snapWindow).not.toHaveBeenCalled();
			await layout.resolve(LEFT);
			if (stage !== 'drag monitor') return;
			await poll();
			expect(highlight()).not.toBeNull();
		}
	);

	it('has no zones for an empty or malformed file, and gets them once it is valid', async () => {
		await open('');
		await arrange();
		readLayout.mockResolvedValue('{ not valid json');
		await layoutChanged();
		await startDrag();
		await poll();
		await release();
		expect(snapWindow).not.toHaveBeenCalled();
		readLayout.mockResolvedValue(LEFT);
		await layoutChanged();
		await startDrag();
		await release();
		expect(snapWindow).toHaveBeenCalledWith(7, LEFT_RECT);
	});

	it('forgets a zone that is removed during a drag', async () => {
		await open();
		await startDrag();
		await poll();
		readLayout.mockResolvedValue(NONE);
		await layoutChanged();
		await release();
		expect(snapWindow).not.toHaveBeenCalled();
	});

	it('does not bring removed zones back when an older read ends late', async () => {
		await open();
		const older = hold(readLayout);
		await begin('layout_changed');
		readLayout.mockResolvedValue(NONE);
		await layoutChanged();
		await older.resolve(LEFT);
		await arrange();
		expect(snapWindow).not.toHaveBeenCalled();
	});

	it('reads again after a failed read, and uses no zones until one succeeds', async () => {
		await open();
		const error = new Error('temporary layout IO error');
		readLayout.mockRejectedValueOnce(error).mockRejectedValueOnce(error);
		await layoutChanged();
		await arrange();
		expect(snapWindow).not.toHaveBeenCalled();
		await arrange();
		expect(snapWindow).toHaveBeenCalledWith(42, LEFT_RECT);
		expect(warn).toHaveBeenCalledTimes(2);
		expect(warn).toHaveBeenCalledWith('Zone layout reload failed', error);
	});

	it.each(['unmount', 'newer read'])('is quiet about a read that fails after %s', async (by) => {
		await open();
		const read = hold(readLayout);
		await begin('layout_changed');
		if (by === 'unmount') view.unmount();
		else await layoutChanged();
		await read.reject(new Error('obsolete read failed'));
		expect(warn).not.toHaveBeenCalled();
	});
});

describe('starting and stopping', () => {
	it('loads the zones even when the first monitor read fails', async () => {
		const error = new Error('initial monitor query failed');
		vi.mocked(currentMonitor).mockRejectedValueOnce(error);
		await open();
		await arrange();
		expect(snapWindow).toHaveBeenCalledWith(42, LEFT_RECT);
		expect(warn).toHaveBeenCalledWith('Initial zone monitor read failed', error);
	});

	it.each(['fails', 'ends'])(
		'does nothing more when the first monitor read %s too late',
		async (how) => {
			const monitor = hold(vi.mocked(currentMonitor));
			view = render(<DragSnapLayer />);
			view.unmount();
			if (how === 'fails') await monitor.reject(new Error('closed window'));
			else await monitor.resolve(null);
			expect(warn).not.toHaveBeenCalled();
			expect(readLayout).not.toHaveBeenCalled();
		}
	);

	it('ignores queued events once it is gone', async () => {
		await open();
		const queued = { ...handlers };
		view.unmount();
		vi.mocked(currentMonitor).mockClear();
		readLayout.mockClear();
		await run(async () => {
			await queued['win_drag_start']({ payload: { hwnd: 7 } });
			await queued['arrange_zones']({ payload: {} });
			await queued['layout_changed']({ payload: {} });
		});
		expect(currentMonitor).not.toHaveBeenCalled();
		expect(readLayout).not.toHaveBeenCalled();
		expect(snapWindow).not.toHaveBeenCalled();
	});

	it('reads the layout before arranging when it cannot hear of changes', async () => {
		const layoutListener = hold(vi.mocked(listen));
		await open();
		const error = new Error('layout listener unavailable');
		await layoutListener.reject(error);
		expect(warn).toHaveBeenCalledWith('Zone layout listener registration failed', error);
		readLayout.mockResolvedValue(NONE);
		await arrange();
		expect(snapWindow).not.toHaveBeenCalled();
	});

	it('takes no part in drags when it can hear only some of their events', async () => {
		const original = vi.mocked(listen).getMockImplementation()!;
		const error = new Error('end listener unavailable');
		vi.mocked(listen)
			.mockImplementationOnce(original)
			.mockImplementationOnce(original)
			.mockImplementationOnce(original)
			.mockRejectedValueOnce(error);
		await open();
		expect(warn).toHaveBeenCalledWith('Zone drag listener registration failed', error);
		expect(handlers['win_drag_start']).toBeUndefined();
		expect(handlers['arrange_zones']).toBeUndefined();
	});

	it('says so when it cannot hear that another layout is shown', async () => {
		vi.mocked(listen).mockImplementationOnce(vi.mocked(listen).getMockImplementation()!);
		const error = new Error('no events');
		vi.mocked(listen).mockRejectedValueOnce(error);
		await open();
		expect(warn).toHaveBeenCalledWith('Zone layout switch listener failed', error);
	});

	// In the order they are registered.
	const LISTENERS = ['layout', 'layout switch', 'drag'];
	it.each(LISTENERS)('releases a %s listener it gets after it is gone', async (which) => {
		const original = vi.mocked(listen).getMockImplementation()!;
		for (let i = 0; i < LISTENERS.indexOf(which); i++)
			vi.mocked(listen).mockImplementationOnce(original);
		const listener = hold(vi.mocked(listen));
		view = render(<DragSnapLayer />);
		view.unmount();
		const error = new Error('late unlisten failed');
		const stop = vi.fn(async () => {
			throw error;
		});
		await listener.resolve(stop);
		expect(stop).toHaveBeenCalledOnce();
		expect(warn).toHaveBeenCalledExactlyOnceWith('Zone listener cleanup failed', error);
	});

	it.each(LISTENERS)('is quiet when a %s listener fails after it is gone', async (which) => {
		const original = vi.mocked(listen).getMockImplementation()!;
		for (let i = 0; i < LISTENERS.indexOf(which); i++)
			vi.mocked(listen).mockImplementationOnce(original);
		const listener = hold(vi.mocked(listen));
		view = render(<DragSnapLayer />);
		view.unmount();
		await listener.reject(new Error('late listener failure'));
		expect(warn).not.toHaveBeenCalled();
	});
});
