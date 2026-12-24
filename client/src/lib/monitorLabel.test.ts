import { describe, expect, it } from 'vitest';
import { compareMonitorOptions, monitorOptionLabel, tellApart } from './monitorLabel';

describe('compareMonitorOptions', () => {
	it('puts the primary first, then natural device order (DISPLAY2 before DISPLAY10)', () => {
		const opts = [
			{ key: 'DISPLAY10', name: 'DISPLAY10' },
			{ key: 'DISPLAY2', name: 'DISPLAY2' },
			{ key: 'default', name: 'DISPLAY3' },
			{ key: 'DISPLAY1', name: 'DISPLAY1' }
		];
		expect(opts.sort(compareMonitorOptions).map((o) => o.key)).toEqual([
			'default',
			'DISPLAY1',
			'DISPLAY2',
			'DISPLAY10'
		]);
	});

	it('treats two "default" entries as equal', () => {
		expect(
			compareMonitorOptions({ key: 'default', name: 'A' }, { key: 'default', name: 'B' })
		).toBe(0);
	});
});

describe('monitorOptionLabel', () => {
	it('drops the model number macOS gives a display once its name is known', () => {
		const mac = { device: 'Monitor #41059', isPrimary: true, w: 1470, h: 956 };
		expect(monitorOptionLabel({ ...mac, friendly: 'Built-in Retina Display' })).toBe(
			'Built-in Retina Display (primary) · 1470×956'
		);
		expect(monitorOptionLabel({ ...mac, friendly: '' })).toBe(
			'Monitor #41059 (primary) · 1470×956'
		);
	});

	it('appends the friendly name after the device tag (and the primary marker) when known', () => {
		expect(
			monitorOptionLabel({
				device: 'DISPLAY1',
				friendly: 'Dell U2720Q',
				isPrimary: true,
				w: 2560,
				h: 1440
			})
		).toBe('DISPLAY1 — Dell U2720Q (primary) · 2560×1440');
	});

	it('falls back to the device tag alone when the friendly name is unknown', () => {
		expect(
			monitorOptionLabel({
				device: 'DISPLAY2',
				friendly: '',
				isPrimary: false,
				w: 1920,
				h: 1080
			})
		).toBe('DISPLAY2 · 1920×1080');
	});
});

it('names the place of two displays that would read the same', () => {
	const at = (label: string, x: number) => ({ label, x, y: 0 });
	expect(tellApart([at('Studio Display', 0), at('Studio Display', 2560), at('LG', 9)])).toEqual([
		{ label: 'Studio Display at 0, 0', x: 0, y: 0 },
		{ label: 'Studio Display at 2560, 0', x: 2560, y: 0 },
		at('LG', 9)
	]);
});
