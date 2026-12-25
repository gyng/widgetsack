import { describe, expect, it } from 'vitest';
import { container, group, leaf, type MonitorLayout } from './layoutTree';
import { standalone } from './standaloneLayout';

const widget = { id: 'w', type: 'clock', rect: { x: 1, y: 2, w: 10, h: 10 }, config: {} };
const monitor: MonitorLayout = {
	root: container('root', 'col', []),
	floating: [leaf({ ...widget, id: 'f' })]
};

describe('standalone', () => {
	it('writes linked widgets in at every depth, and leaves the rest as it is', () => {
		const size = { w: 10, h: 10 };
		const linked = (id: string, def: string) => leaf(group(id, size, leaf(widget), { def }));
		const defs = [
			{ id: 'inner', name: 'Inner', size, child: leaf({ ...widget, id: 'deep' }) },
			{ id: 'outer', name: 'Outer', size, child: container('c', 'row', [linked('i', 'inner')]) }
		];
		const own = {
			...monitor,
			root: container('root', 'col', [linked('o', 'outer'), linked('m', 'missing')])
		};
		const made = standalone(own, { version: 1, defs });
		expect(JSON.stringify(made.root)).toContain('"deep"');
		expect(JSON.stringify(made.root.children[0])).not.toContain('"def"');
		expect(made.root.children[1]).toEqual(own.root.children[1]);
		expect(made.floating).toEqual(monitor.floating);
	});
});
