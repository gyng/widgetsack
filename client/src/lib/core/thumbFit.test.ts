import { describe, expect, it } from 'vitest';
import { drawnBox, thumbFit } from './thumbFit';

const box = (left: number, top: number, right: number, bottom: number) => ({
	left,
	top,
	right,
	bottom
});

describe('thumbFit', () => {
	it('goes around what is drawn and skips empty boxes', () => {
		expect(drawnBox([box(10, 10, 30, 20), box(0, 0, 0, 50), box(20, 5, 60, 12)])).toEqual(
			box(10, 5, 60, 20)
		);
		expect(drawnBox([box(0, 0, 0, 0)])).toBeNull();
	});
	it('shrinks the content to fit, at the right and in the middle', () => {
		expect(thumbFit(box(10, 20, 58, 68), 48, 24)).toEqual({ scale: 0.5, x: 19, y: -10 });
	});
	it('never enlarges', () => {
		expect(thumbFit(box(0, 0, 20, 10), 48, 24)).toEqual({ scale: 1, x: 28, y: 7 });
	});
});
