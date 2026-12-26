import { expect, it, vi } from 'vitest';
import { chime } from './chime';

it('plays three notes and then lets go of the sound output', () => {
	const notes: { onended?: () => void; start: () => void }[] = [];
	const close = vi.fn(() => Promise.resolve());
	class Fake {
		currentTime = 0;
		destination = {};
		close = close;
		createOscillator() {
			const note = { frequency: {}, connect: (to: object) => to, start: vi.fn(), stop: vi.fn() };
			notes.push(note);
			return note;
		}
		createGain() {
			const gain = { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() };
			return { gain, connect: vi.fn() };
		}
	}
	chime(Fake as unknown as typeof AudioContext);
	expect(notes).toHaveLength(3);
	notes.forEach((note) => expect(note.start).toHaveBeenCalled());
	notes[2].onended!();
	expect(close).toHaveBeenCalledOnce();
});

it('stays silent where there is no sound', () => {
	expect(() => chime(undefined)).not.toThrow();
});
