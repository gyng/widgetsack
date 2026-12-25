import { expect, it } from 'vitest';
import { earlierWidgets } from './earlierWidgets';
import { isGroup } from './layoutTree';

it('are the widgets of 0.0.74, where they were', () => {
	const found = earlierWidgets().map((lf) => {
		const { unit } = lf;
		return isGroup(unit)
			? [lf.id, unit.config?.x, unit.config?.y]
			: [unit.type, unit.rect.x, unit.rect.y];
	});
	expect(found).toEqual([
		['earlier-system', 16, 16],
		['earlier-network', 16, 176],
		['earlier-nowplaying', 210, 16],
		['button', 16, 310]
	]);
	// Bars and all, though the Add list has a newer Network speed.
	const { unit } = earlierWidgets()[1];
	expect(
		isGroup(unit) && [unit.size, JSON.stringify(unit.child).match(/"histogram":true/g)]
	).toEqual([{ w: 170, h: 150 }, ['"histogram":true', '"histogram":true']]);
});
