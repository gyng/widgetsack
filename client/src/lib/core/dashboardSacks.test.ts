import { describe, expect, it } from 'vitest';
import { DASHBOARD_SACKS } from './dashboardSacks';
import { DESKTOP_NAME } from './desktopPack';
import { STARTER_NAME } from './starterPack';
import { unpackSack, mergeLibrary } from './sack';
import { isContainer } from './layoutTree';
describe('dashboard sacks', () => {
	it('ships importable reusable dashboards with unique IDs and coherent dimensions', () => {
		expect(Object.keys(DASHBOARD_SACKS)).toEqual([
			'Built-in: Starter',
			'Built-in: Desktop',
			'Built-in: Local desktop (legacy)',
			'Built-in: Work',
			'Built-in: Gaming',
			'Built-in: Home',
			'Built-in: Minimal'
		]);
		for (const [name, sack] of Object.entries(DASHBOARD_SACKS)) {
			// Widgets, not one dashboard: they have tests of their own.
			if (name === STARTER_NAME || name === DESKTOP_NAME) continue;
			expect(unpackSack(JSON.stringify(sack))).toEqual(sack);
			const def = sack.library!.defs[0];
			expect(def.size.w).toBeGreaterThanOrEqual(320);
			expect(isContainer(def.child)).toBe(true);
			if (!isContainer(def.child)) throw new Error('dashboard must be a flow container');
			expect(new Set(def.child.children.map((c) => c.id)).size).toBe(def.child.children.length);
			const merged = mergeLibrary(sack.library, sack.library!.defs);
			expect(merged.library.defs).toHaveLength(2);
			expect(merged.library.defs[1].id).not.toBe(def.id);
		}
	});

	it('leaves colors and cards to the theme', () => {
		for (const name of ['Work', 'Gaming', 'Home', 'Minimal']) {
			const { tokens, library } = DASHBOARD_SACKS[`Built-in: ${name}`];
			expect(tokens).toBeUndefined();
			expect(library!.defs[0].css).not.toMatch(/background|border|shadow|color/);
		}
	});
});
