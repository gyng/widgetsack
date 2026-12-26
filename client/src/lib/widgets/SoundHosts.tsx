// The containers of the widgets that listen to what the computer plays: BPM and Key, Note and Pitch, and
// Level Meter. Each takes a stream while it is mounted and hands plain values to its meter.
import { useContext, useEffect, useRef, useState } from 'react';
import type { SoundView, SpectrumFrame } from '../audio/source';
import { isNewBeat } from '../core/music';
import { METER_START, moveMeter } from '../core/soundLevel';
import LevelMeter from './meters/LevelMeter';
import Pitch from './meters/Pitch';
import Tempo from './meters/Tempo';
import { SpectrumContext } from './spectrumContext';

function useSound(device: string, view: SoundView, onFrame: (frame: SpectrumFrame) => void) {
	const source = useContext(SpectrumContext);
	const latest = useRef(onFrame);
	useEffect(() => {
		latest.current = onFrame;
	});
	useEffect(() => {
		if (!source) return;
		const stream = source.acquire(device, 'log', view);
		stream.onFrame((frame) => latest.current(frame));
		return () => stream.release();
	}, [source, device, view]);
}

type TempoProps = { device?: string; showKey?: boolean; color?: string };

export function TempoHost({ device = '', ...look }: TempoProps) {
	const [heard, setHeard] = useState<{ bpm: number | null; musicKey: number | null }>({
		bpm: null,
		musicKey: null
	});
	const [beats, setBeats] = useState(0);
	const phase = useRef(0);
	useSound(device, 'music', ({ music }) => {
		if (!music) return;
		const bpm = music.bpm === null ? null : Math.round(music.bpm);
		const musicKey = music.key;
		setHeard((was) => (was.bpm === bpm && was.musicKey === musicKey ? was : { bpm, musicKey }));
		if (bpm !== null && isNewBeat(phase.current, music.beat)) setBeats((count) => count + 1);
		phase.current = music.beat;
	});
	return <Tempo {...heard} beats={beats} {...look} />;
}

type PitchProps = { device?: string; a4?: number; showHz?: boolean; color?: string };
/** A note stays for this long after it ends, or the widget would blink between notes. */
const NOTE_STAYS = 600;

export function PitchHost({ device = '', ...look }: PitchProps) {
	const [hz, setHz] = useState<number | null>(null);
	const heardAt = useRef(0);
	useSound(device, 'music', ({ music, ts_ms }) => {
		if (!music) return;
		if (music.pitch !== null) heardAt.current = ts_ms;
		else if (ts_ms - heardAt.current < NOTE_STAYS) return;
		setHz(music.pitch === null ? null : Math.round(music.pitch * 10) / 10);
	});
	return <Pitch hz={hz} {...look} />;
}

type LevelProps = { device?: string; vertical?: boolean; showDb?: boolean; color?: string };

export function LevelMeterHost({ device = '', ...look }: LevelProps) {
	const root = useRef<HTMLDivElement>(null);
	const meters = useRef([METER_START, METER_START]);
	// Up to 60 times a second: straight to the element, without rendering.
	useSound(device, 'levels', ({ levels, ts_ms }) => {
		if (!levels || !root.current) return;
		meters.current = meters.current.map((was, side) =>
			moveMeter(was, levels[side], levels[side + 2], ts_ms)
		);
		meters.current.forEach(({ level, peak }, side) => {
			root.current!.style.setProperty(`--level-${side}`, level.toFixed(3));
			root.current!.style.setProperty(`--peak-${side}`, peak.toFixed(3));
		});
	});
	return <LevelMeter ref={root} {...look} />;
}
