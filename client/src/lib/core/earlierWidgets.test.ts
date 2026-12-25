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
});
