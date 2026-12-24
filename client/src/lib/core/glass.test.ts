import { describe, expect, it } from 'vitest';
import { readEffect } from './effect';
import { glassEffect, glassIn, glassOf, glassPanes, wantsDarkGlass } from './glass';

describe('glass', () => {
	it('reads the token, and takes anything else as none', () => {
		expect([' clear', 'regular', 'none', ''].map(glassOf)).toEqual([
			'clear',
			'regular',
			null,
			null
		]);
	});

	it('finds the kinds a stylesheet asks for', () => {
		expect(glassIn('[data-w="a"] { --np-glass: clear; }')).toEqual(['clear']);
		expect(glassIn(':root { --np-glass:regular; } .x { --np-glass: clear }')).toEqual([
			'regular',
			'clear'
		]);
		expect(glassIn('[data-w="a"] { --np-glass: none; }')).toEqual([]);
	});

	it('draws each kind with the same program', () => {
		expect(glassEffect('clear').values.fx_clear).toBe(1);
		expect(glassEffect('regular').values.fx_clear).toBe(0);
		expect(glassEffect('clear').hash).toBe(glassEffect('regular').hash);
		expect(readEffect('')).toBeNull();
	});

	it('puts dark glass under light text', () => {
		expect(wantsDarkGlass('rgb(255, 255, 255)')).toBe(true);
		expect(wantsDarkGlass('rgba(20, 20, 20, 0.9)')).toBe(false);
		expect(wantsDarkGlass('')).toBe(true);
	});

	it('reaches past the widget, but not into its neighbour', () => {
		const item = (x: number, w: number) => ({
			box: { x, y: 100, w, h: 100 },
			style: 'clear' as const,
			dark: true
		});
		expect(glassPanes([item(100, 200)], 1000, 800)).toEqual([
			{ x: 84, y: 84, w: 232, h: 132, radius: 28, clear: true, dark: true }
		]);
		const [left, right] = glassPanes([item(100, 200), item(312, 200)], 1000, 800);
		expect(right.x - (left.x + left.w)).toBe(4);
	});

	it('never rounds a pane past half its size', () => {
		const box = { x: 100, y: 100, w: 200, h: 10 };
		expect(glassPanes([{ box, style: 'regular', dark: false }], 1000, 800)[0].radius).toBe(21);
	});
});
