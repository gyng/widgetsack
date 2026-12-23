import { describe, expect, it } from 'vitest';
import { SECTIONS } from './studioSections';

describe('Studio sections', () => {
	it('starts at the layout and ends at settings, in the order Ctrl+1..8 uses', () => {
		expect(SECTIONS.map((s) => s.id)).toEqual([
			'layouts',
			'widget-designer',
			'themes',
			'background',
			'sensors',
			'plugins',
			'sacks',
			'settings'
		]);
	});

	it('uses plain words, not internal ones', () => {
		for (const s of SECTIONS) expect(s.label).not.toMatch(/\b(Defs?|Backdrop|Sacks?|Designer)\b/i);
	});
});
