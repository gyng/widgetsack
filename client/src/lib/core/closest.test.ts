import { expect, it } from 'vitest';
import { closest, didYouMean } from './closest';

it('finds misspellings and partial names, best first, and stays quiet otherwise', () => {
	const sensors = ['cpu.total', 'cpu.temp', 'mem.used', 'mem.used.bytes'];
	expect(closest('cpu.totl', sensors)[0]).toBe('cpu.total');
	expect(closest('Mem.Used', sensors)).toEqual(['mem.used', 'mem.used.bytes']);
	expect(closest('cpu', sensors, 1)).toHaveLength(1);
	expect(didYouMean('lable', ['label', 'max'])).toBe(' Did you mean "label"?');
	expect(didYouMean('zzzzzz', sensors)).toBe('');
	expect(closest('battery.pct', ['battery.rate', 'battery.percent'])[0]).toBe('battery.percent');
});
