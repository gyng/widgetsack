import { act, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { SpectrumFrame } from '../audio/source';
import { LevelMeterHost, PitchHost, TempoHost } from './SoundHosts';
import { SpectrumContext } from './spectrumContext';

function playing(widget: React.ReactNode) {
	let send: (frame: SpectrumFrame) => void = () => undefined;
	const release = vi.fn();
	const acquire = vi.fn(() => ({
		onFrame: (cb: typeof send) => {
			send = cb;
			return () => undefined;
		},
		latestFrame: () => null,
		release
	}));
	const view = render(
		<SpectrumContext.Provider value={{ acquire }}>{widget}</SpectrumContext.Provider>
	);
	const hear = (frame: Partial<SpectrumFrame>) =>
		act(() => send({ bands: [], rms: 0.1, ts_ms: 0, ...frame }));
	return { ...view, hear, acquire, release };
}
const music = { bpm: null, beat: 0, pitch: null, key: null };

describe('BPM and Key', () => {
	it('shows the tempo, flashes on each beat, and lets go of the stream', () => {
		const { container, hear, acquire, release, unmount } = playing(
			<TempoHost device="hdmi" color="red" />
		);
		expect(acquire).toHaveBeenCalledWith('hdmi', 'log', 'music');
		expect(container.textContent).toBe('—BPM');
		hear({ music: { ...music, bpm: 123.7, beat: 0.9, key: 21 } });
		expect(container.textContent).toBe('124BPMA minor');
		const dot = container.querySelector('.tempo-dot');
		hear({ music: { ...music, bpm: 123.7, beat: 0.95, key: 21 } });
		expect(container.querySelector('.tempo-dot')).toBe(dot);
		hear({ music: { ...music, bpm: 123.7, beat: 0.05, key: 21 } });
		expect(container.querySelector('.tempo-dot')).not.toBe(dot);
		hear({});
		hear({ music: { ...music, bpm: 123.7, beat: 0.1, key: 0 } });
		expect(container.textContent).toBe('124BPMC major');
		unmount();
		expect(release).toHaveBeenCalledTimes(1);
	});

	it('can leave out the key, and is empty without a sound source', () => {
		const { container, hear } = playing(<TempoHost showKey={false} />);
		hear({ music });
		expect(container.textContent).toBe('—BPM');
		hear({ music: { ...music, bpm: 90, key: 0 } });
		expect(container.textContent).toBe('90BPM');
		expect(render(<TempoHost />).container.textContent).toBe('—BPM');
	});
});

describe('Note and Pitch', () => {
	it('names the note, and keeps it for a moment after it ends', () => {
		const { container, hear } = playing(<PitchHost color="red" />);
		expect(container.textContent).toBe('—No clear note');
		hear({ ts_ms: 1000, music: { ...music, pitch: 441.52 } });
		expect(container.textContent).toBe('A4441.5 Hz · +6 cents');
		expect(container.querySelector('[data-tuned]')).toBeTruthy();
		hear({ ts_ms: 1100, music });
		expect(container.textContent).toContain('A4');
		hear({ ts_ms: 1200 });
		hear({ ts_ms: 1700, music });
		expect(container.textContent).toBe('—No clear note');
	});

	it('goes by what the instrument is tuned to', () => {
		const { container, hear } = playing(<PitchHost a4={432} showHz={false} />);
		hear({ music: { ...music, pitch: 424 } });
		expect(container.textContent).toBe('A4');
		expect(container.querySelector('[data-tuned]')).toBeNull();
	});

	it('says when a note is flat', () => {
		const { container, hear } = playing(<PitchHost />);
		hear({ music: { ...music, pitch: 435 } });
		expect(container.textContent).toBe('A4435.0 Hz · -20 cents');
	});
});

describe('Level Meter', () => {
	it('moves both bars without rendering again', () => {
		const { container, hear } = playing(<LevelMeterHost color="red" vertical showDb />);
		const root = container.querySelector<HTMLElement>('.levels')!;
		hear({});
		expect(root.style.getPropertyValue('--level-0')).toBe('');
		hear({ ts_ms: 1000, levels: [1, 0, 1, 0.0316] });
		const values = ['--level-0', '--peak-0', '--level-1', '--peak-1'];
		expect(values.map((name) => Number(root.style.getPropertyValue(name)))).toEqual([
			1,
			1,
			0,
			expect.closeTo(0.5, 2)
		]);
		expect(container.textContent).toBe('-48-36-24-120');
	});

	it('is a plain pair of bars by default', () => {
		const { container } = playing(<LevelMeterHost />);
		expect(container.querySelectorAll('.level-bar')).toHaveLength(2);
		expect(container.textContent).toBe('');
	});
});
