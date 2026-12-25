import { describe, expect, it } from 'vitest';
import { container, leaf, type MonitorLayout } from '../../core/layoutTree';
import { createWidget } from '../../core/widget';
import { sendToMonitor } from './sendToMonitor';

const widget = (id: string) =>
	leaf({ ...createWidget('text', id), rect: { x: 10, y: 10, w: 200, h: 100 } });
const monitor: MonitorLayout = {
	root: container('root', 'col', [widget('A')]),
	floating: [widget('f')],
	mode: 'free'
};
const area = { x: 0, y: 0, w: 1000, h: 800 };
const to = { key: 'tv', area, boxes: new Map() };
const free: MonitorLayout = { ...monitor, root: container('r', 'col', []) };

describe('sendToMonitor', () => {
	it('takes widgets from the layout and from above it, and keeps them on the screen', () => {
		const sent = sendToMonitor(
			{ monitor, others: { tv: { ...free, floating: [] } }, library: undefined },
			[
				{ id: 'A', rect: { x: 950.4, y: -20, w: 200, h: 100 } },
				{ id: 'f', rect: { x: 100, y: 300, w: 200, h: 100 } },
				{ id: 'gone', rect: area }
			],
			to
		)!;
		expect(sent.monitor).toMatchObject({ floating: [], root: { children: [] } });
		expect(sent.others.tv.floating.map((l) => l.id)).toEqual(['A', 'f']);
		expect(sent.ids).toEqual(['A', 'f']);
		expect(sent.area).toEqual({ x: 100, y: 0, w: 900, h: 400 });
	});

	it('gives a widget another id when that one is taken', () => {
		const sent = sendToMonitor(
			{ monitor, others: { tv: free }, library: undefined },
			[{ id: 'f', rect: { x: 400, y: 400, w: 200, h: 100 } }],
			to
		)!;
		const [mine, moved] = sent.others.tv.floating;
		expect(mine.id).toBe('f');
		expect(sent.ids).toEqual([moved.id]);
		expect(moved.id).not.toBe('f');
	});

	it('starts a monitor that has nothing yet, and leaves containers where they are', () => {
		const s = { monitor, library: undefined };
		const large = { x: 0, y: 0, w: 1900, h: 900 };
		const sent = sendToMonitor(s, [{ id: 'f', rect: large }], to)!;
		// No larger than the screen, whose cells it takes.
		expect(sent.area!.x + sent.area!.w).toBeLessThanOrEqual(1000);
		expect(Object.keys(sent.others)).toEqual(['tv']);
		expect(sendToMonitor(s, [{ id: 'root', rect: area }], to)).toBeNull();
	});
});
