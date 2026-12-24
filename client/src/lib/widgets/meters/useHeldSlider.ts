import { useEffect, useState } from 'react';
import { HA_HELD_MS } from '../../core/haControls';

/**
 * A slider for something slow to answer: it drags a LOCAL draft and sends one value on release (pointer
 * up, key up, blur), then shows the sent value until `reported` changes.
 */
export function useHeldSlider(reported: number, onCommit: (value: number) => void) {
	const [local, setLocal] = useState<{ value: number; sent: boolean } | null>(null);
	// What was sent and not answered yet: dragging back to `reported` must still be sent.
	const [pending, setPending] = useState<number | null>(null);
	// A sent value is held until something new is reported; an unsent drag survives any echo.
	const [previous, setPrevious] = useState(reported);
	if (reported !== previous) {
		setPrevious(reported);
		setPending(null);
		if (local?.sent) setLocal(null);
	}
	// A call that failed (or that HA ignored) never changes the state: let the slider snap back.
	useEffect(() => {
		if (!local?.sent) return;
		const t = setTimeout(() => {
			setLocal(null);
			setPending(null);
		}, HA_HELD_MS);
		return () => clearTimeout(t);
	}, [local]);
	const commit = (): void => {
		if (!local || local.sent) return;
		setLocal({ value: local.value, sent: true });
		if (local.value === (pending ?? reported)) return;
		setPending(local.value);
		onCommit(local.value);
	};
	return {
		/** The value being dragged or just sent, else null. */
		draft: local?.value ?? null,
		inputProps: {
			value: local?.value ?? reported,
			onChange: (e: { currentTarget: HTMLInputElement }) =>
				setLocal({ value: Number(e.currentTarget.value), sent: false }),
			onPointerUp: commit,
			onLostPointerCapture: commit,
			onKeyUp: commit,
			onBlur: commit
		}
	};
}
