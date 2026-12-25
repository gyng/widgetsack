import { describe, expect, it } from 'vitest';
import { cellsOf, spanOf, usualGrid } from './cells';
import { fitted, floatingBox } from './layoutMode';
import { isGroup } from './layoutTree';
import { MAC_UNSUPPORTED_WIDGETS } from './platform';
import { WELCOME_SETS } from './welcome';

const set = (id: string) => WELCOME_SETS.find((each) => each.id === id)!;

describe('sets to start from', () => {
	it.each(WELCOME_SETS.filter(({ id }) => id !== 'empty'))(
		'$name fits a laptop and a wide screen, each widget in cells of its own',
		({ id, make }) => {
			for (const [w, h] of [
				[1440, 852],
				[1920, 1032],
				[2560, 1392],
				[3440, 1392]
			]) {
				const area = { x: 0, y: 0, w, h };
				const cells = cellsOf(usualGrid(area), area);
				const spans = fitted(make(), { area })
					.floating.map((node) => floatingBox(node))
					.map((box) => spanOf(box, cells));
				const taken = spans.flatMap(({ col, row, w: across, h: down }) =>
					Array.from({ length: across * down }, (_, i) =>
						[col + (i % across), row + Math.floor(i / across)].join()
					)
				);
				expect(new Set(taken).size).toBe(taken.length);
				// Both edges, except for the small one.
				expect(Math.min(...spans.map(({ col }) => col))).toBe(0);
				const last = Math.max(...spans.map((span) => span.col + span.w));
				if (id === 'minimal') expect(last).toBe(2);
				else expect(last).toBe(cells.cols);
			}
		}
	);

	it('is made of widgets that can be moved one by one', () => {
		const names = set('work')
			.make()
			.floating.map(({ unit }) => (isGroup(unit) ? unit.name : unit.type));
		expect(names).toEqual(['Time and date', 'agenda', 'timer', 'checklist', 'alerts']);
	});

	it('gives new ids each time, so a set can be picked again', () => {
		const ids = () => WELCOME_SETS[2].make().floating.map(({ id }) => id);
		expect(ids()).not.toEqual(ids());
	});

	it('is safe for anyone: every platform has it, and nothing acts on the computer or needs an account', () => {
		const text = JSON.stringify(WELCOME_SETS.map(({ make }) => make()));
		for (const type of [
			...MAC_UNSUPPORTED_WIDGETS,
			'command',
			'iframe',
			'aiusage',
			'servicehealth'
		])
			expect(text.includes(`"type":"${type}"`), type).toBe(false);
		expect(text.includes('"locale":"ja"')).toBe(false);
	});

	it('can start empty', () => {
		expect(set('empty').make().floating).toEqual([]);
	});
});
