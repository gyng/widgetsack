// Container (AGENTS.md §6) for Monitor Brightness: reads it, and sends what the slider asks for.
import { useEffect, useRef, useState } from 'react';
import { monitorBrightness, setMonitorBrightness } from '../ddc/brightness';
import Brightness from './meters/Brightness';

type Props = { monitor?: string; label?: string; color?: string; previewMode?: boolean };

/** Asking a monitor is slow, and it seldom changes by itself. */
const READ_MS = 60_000;
/** After a change, a monitor may say the old value for a moment. */
const SETTLE_MS = 2000;

type State = { target: string; level: number | null };

export default function BrightnessHost({ monitor, label, color, previewMode = false }: Props) {
	const target = monitor?.trim() ?? '';
	// Null: not read yet.
	const [state, setState] = useState<State | null>(null);
	const wanted = useRef<{ target: string; level: number } | null>(null);
	const writing = useRef(false);
	const changed = useRef(-Infinity);

	useEffect(() => {
		if (previewMode) return;
		let current = true;
		let reading = false;
		const read = async () => {
			if (reading || document.visibilityState === 'hidden') return;
			reading = true;
			const asked = performance.now();
			const level = await monitorBrightness(target);
			reading = false;
			// What the user does meanwhile counts more.
			if (current && !writing.current && asked - changed.current > SETTLE_MS)
				setState({ target, level });
		};
		const look = () => void read();
		look();
		const timer = setInterval(look, READ_MS);
		window.addEventListener('focus', look);
		document.addEventListener('visibilitychange', look);
		return () => {
			current = false;
			clearInterval(timer);
			window.removeEventListener('focus', look);
			document.removeEventListener('visibilitychange', look);
		};
	}, [target, previewMode]);

	// One at a time, and only the latest: a slider asks for more than a monitor can follow.
	const set = async (level: number) => {
		setState({ target, level });
		wanted.current = { target, level };
		if (writing.current) return;
		writing.current = true;
		while (wanted.current !== null) {
			const next = wanted.current;
			wanted.current = null;
			await setMonitorBrightness(next.target, next.level).catch((error: unknown) =>
				console.warn('brightness change failed', error)
			);
			changed.current = performance.now();
		}
		writing.current = false;
	};

	const known = previewMode ? { level: 70 } : state?.target === target ? state : null;
	return (
		<Brightness
			level={known?.level ?? null}
			notice={known && known.level === null ? 'Not available on this monitor' : undefined}
			label={label}
			color={color}
			onSet={(level) => void set(level)}
		/>
	);
}
