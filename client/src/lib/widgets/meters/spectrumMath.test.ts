import { describe, expect, it } from 'vitest';
import {
	freqLabel,
	groupBands,
	magnitudeColor,
	pipPositions,
	spectrumBars,
	linePoints,
	mirrored,
	ringSpokes,
	sinkCaps,
	levelled,
	loudestOf,
	loudestWave
} from './spectrumMath';

describe('groupBands', () => {
	it('passes bands through unchanged when count >= length', () => {
		expect(groupBands([0.1, 0.2, 0.3], 3)).toEqual([0.1, 0.2, 0.3]);
		expect(groupBands([0.1, 0.2], 8)).toEqual([0.1, 0.2]);
	});

	it('max-pools adjacent bands into the requested number of groups', () => {
		// 4 bands → 2 groups: max(0.1,0.9)=0.9, max(0.3,0.2)=0.3.
		expect(groupBands([0.1, 0.9, 0.3, 0.2], 2)).toEqual([0.9, 0.3]);
	});

	it('handles degenerate inputs', () => {
		expect(groupBands([], 4)).toEqual([]);
		expect(groupBands([0.5], 0)).toEqual([]);
	});
});

describe('spectrumBars', () => {
	it('produces one bar per band rising from the baseline', () => {
		const bars = spectrumBars([0, 0.5, 1], 30, 100, 0);
		expect(bars).toHaveLength(3);
		// gap 0 → full slot width (30 / 3 = 10).
		expect(bars[0].w).toBeCloseTo(10);
		// Heights are magnitude × height; y is inverted (baseline at height).
		expect(bars[0].h).toBeCloseTo(0);
		expect(bars[0].y).toBeCloseTo(100);
		expect(bars[1].h).toBeCloseTo(50);
		expect(bars[1].y).toBeCloseTo(50);
		expect(bars[2].h).toBeCloseTo(100);
		expect(bars[2].y).toBeCloseTo(0);
	});

	it('applies the fractional gap and clamps out-of-range values', () => {
		const bars = spectrumBars([2, -1], 20, 50, 0.2);
		// slot = 10, gap 0.2 → bar width 8, centred in the slot.
		expect(bars[0].w).toBeCloseTo(8);
		expect(bars[0].x).toBeCloseTo(1);
		// value 2 clamps to 1 → full height; -1 clamps to 0 → empty.
		expect(bars[0].h).toBeCloseTo(50);
		expect(bars[1].h).toBeCloseTo(0);
	});

	it('returns nothing for empty bands or zero-size canvas', () => {
		expect(spectrumBars([], 100, 100)).toEqual([]);
		expect(spectrumBars([0.5], 0, 100)).toEqual([]);
		expect(spectrumBars([0.5], 100, 0)).toEqual([]);
	});
});

describe('freqLabel', () => {
	it('formats Hz and kHz compactly', () => {
		expect(freqLabel(100)).toBe('100');
		expect(freqLabel(1000)).toBe('1k');
		expect(freqLabel(1500)).toBe('1.5k');
		expect(freqLabel(10000)).toBe('10k');
	});
});

describe('pipPositions', () => {
	it('maps endpoints to 0 and 1 and stays monotonic (log)', () => {
		const pips = pipPositions([30, 16000], 30, 16000, false);
		expect(pips).toHaveLength(2);
		expect(pips[0].frac).toBeCloseTo(0);
		expect(pips[1].frac).toBeCloseTo(1);
		// 1 kHz sits past the midpoint on a log axis spanning 30..16000.
		const [k] = pipPositions([1000], 30, 16000, false);
		expect(k.frac).toBeGreaterThan(0.4);
		expect(k.frac).toBeLessThan(0.7);
		expect(k.label).toBe('1k');
	});

	it('spaces linearly when linear=true', () => {
		const [mid] = pipPositions([8015], 30, 16000, true); // ~midpoint of 30..16000
		expect(mid.frac).toBeCloseTo(0.5, 1);
	});

	it('drops frequencies outside the range and handles a bad range', () => {
		expect(pipPositions([10, 20000], 30, 16000, false)).toEqual([]);
		expect(pipPositions([1000], 16000, 30, false)).toEqual([]);
	});
});

describe('magnitudeColor', () => {
	it('maps the endpoints to the dark floor and the hot top', () => {
		expect(magnitudeColor(0)).toEqual([10, 12, 30]);
		expect(magnitudeColor(1)).toEqual([240, 80, 60]);
		// Out-of-range clamps.
		expect(magnitudeColor(-5)).toEqual([10, 12, 30]);
		expect(magnitudeColor(5)).toEqual([240, 80, 60]);
	});

	it('interpolates between stops', () => {
		// Exactly on a stop returns that stop's colour.
		expect(magnitudeColor(0.5)).toEqual([40, 170, 160]);
		// Between stops the channels lie strictly between the neighbours.
		const mid = magnitudeColor(0.125);
		expect(mid[0]).toBeGreaterThan(10);
		expect(mid[0]).toBeLessThan(30);
	});
});

describe('other shapes of the spectrum', () => {
	it('grows bars from the middle', () => {
		const [bar] = mirrored([{ x: 0, y: 60, w: 5, h: 40 }], 100);
		expect(bar).toEqual({ x: 0, y: 30, w: 5, h: 40 });
	});

	it('closes the ring where both halves have the same band', () => {
		const spokes = ringSpokes([1, 0], 100, 100);
		const length = spokes.map((s) => Math.round(Math.hypot(s.x2 - s.x1, s.y2 - s.y1)));
		expect(length).toEqual([22, 0, 0, 22]);
		expect(Math.hypot(spokes[0].x2 - 50, spokes[0].y2 - 50)).toBeCloseTo(50);
	});

	it('draws a line from edge to edge', () => {
		expect(linePoints([-1, 0, 5], 100, 40, [-1, 1])).toEqual([
			{ x: 0, y: 40 },
			{ x: 50, y: 20 },
			{ x: 100, y: 0 }
		]);
		expect(linePoints([0], 100, 40, [0, 1])).toEqual([{ x: 0, y: 40 }]);
	});

	it('lets caps sink to their bar', () => {
		expect(sinkCaps([0.9, 0.2], [0.5, 0.4, 0.1], 0.1)).toEqual([0.8, 0.4, 0.1]);
	});
});

describe('auto level', () => {
	it('fills the picture at any volume, and comes down slowly', () => {
		const loudest = loudestOf(0, [0.2, 0.5], 0);
		expect(loudest).toBe(0.5);
		expect(levelled([0.5, 0.1, 0], loudest)).toEqual([
			expect.closeTo(0.92),
			expect.closeTo(0.184),
			0
		]);
		expect(loudestOf(loudest, [0.1], 1)).toBeCloseTo(0.4);
	});

	it('follows a waveform down to a whisper', () => {
		expect(loudestWave(0, [-0.02, 0.01], 0)).toBe(0.02);
		expect(loudestWave(0.02, [0], 2)).toBe(0.01);
		expect(loudestWave(0.02, [0], 60)).toBe(0.001);
	});

	it('leaves silence flat', () => {
		expect(loudestOf(0, [], 0)).toBe(0.15);
		expect(levelled([0], 0.15)).toEqual([0]);
	});
});
