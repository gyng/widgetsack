import { describe, expect, it } from 'vitest';
import {
	clockMinutes,
	clockText,
	freeHotkeys,
	newRule,
	startWhen,
	toggleDay,
	whenText,
	withShown,
	type LayoutRule
} from './layoutRules';
import { emptyMonitorLayout } from './layoutTree';

const rule = (over: Partial<LayoutRule> = {}): LayoutRule => ({
	...newRule('Night', 'default'),
	...over
});

describe('layout rules', () => {
	it('start by hand, each with an id of its own', () => {
		const [a, b] = [rule(), rule()];
		expect(a).toMatchObject({ layout: 'Night', when: { kind: 'asked' }, hotkey: null });
		expect(a.id).not.toBe(b.id);
	});

	it('read and write a time field', () => {
		expect(clockText(425)).toBe('07:05');
		expect(clockMinutes('07:05')).toBe(425);
		expect(clockMinutes('23:59:00')).toBe(1439);
		expect(clockMinutes('')).toBeNull();
	});

	it('add and take out days, in order', () => {
		expect(toggleDay([1, 5], 3)).toEqual([1, 3, 5]);
		expect(toggleDay([1, 3, 5], 3)).toEqual([1, 5]);
	});

	it('say when they apply', () => {
		const say = (kind: LayoutRule['when']['kind'], hotkey: string | null = null) =>
			whenText({ when: startWhen(kind), hotkey });
		expect(say('asked')).toBe('From the tray');
		expect(say('asked', 'Ctrl+Alt+1')).toBe('Ctrl+Alt+1');
		expect(say('time')).toBe('22:00–07:00');
		expect(say('fullscreen', 'Ctrl+Alt+2')).toBe('While an app is full screen, Ctrl+Alt+2');
		expect(say('app')).toBe('No app yet');
		expect(whenText({ when: { kind: 'app', exe: 'C:\\Games\\Game.exe' }, hotkey: null })).toBe(
			'While game.exe is open'
		);
	});

	it('offer only shortcuts that no other rule has', () => {
		const [a, b] = [rule({ hotkey: 'Ctrl+Alt+1' }), rule({ hotkey: 'Win+Alt+9' })];
		expect(freeHotkeys([a, b], a)[0]).toBe('Ctrl+Alt+1');
		expect(freeHotkeys([a, b], b).slice(0, 2)).toEqual(['Win+Alt+9', 'Ctrl+Alt+2']);
	});

	it('put a saved layout in the place of a monitor’s own', () => {
		const [own, side, night] = [emptyMonitorLayout(), emptyMonitorLayout(), emptyMonitorLayout()];
		const shown = withShown({ default: own, side }, { default: night, tv: night });
		expect(shown.default).toBe(night);
		expect(shown.side).toBe(side);
		expect(shown.tv).toBe(night);
	});
});
