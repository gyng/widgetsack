import { useLayoutEffect, useRef } from 'react';
import { isMacWebview } from '../../core/platform';
import { PANEL_SELECTOR } from './stageHit';
import type { DragHint as Hint } from './useCanvasDrag';

const say = (key: Hint['keys'][number]) =>
	key === 'share'
		? 'Shift to share the cell'
		: isMacWebview(navigator.userAgent)
			? '⌥ to float'
			: 'Alt to float';

const OFF = { x: 16, y: 20 };

/** Beside the pointer, or on its other side where there is no room before `right` or `bottom`. */
export function hintAt(
	pointer: { x: number; y: number },
	size: { w: number; h: number },
	room: { right: number; bottom: number }
): { x: number; y: number } {
	const place = (at: number, length: number, off: number, end: number) =>
		at + off + length <= end ? at + off : Math.max(0, at - off - length);
	return {
		x: place(pointer.x, size.w, OFF.x, room.right),
		y: place(pointer.y, size.h, OFF.y, room.bottom)
	};
}

/** Beside the pointer while dragging: where this lands, and the keys that would change it. */
export default function DragHint({ x, y, text, keys }: Hint) {
	const ref = useRef<HTMLDivElement>(null);
	// Before the browser paints, so it is never seen cut off.
	useLayoutEffect(() => {
		const el = ref.current!;
		const surface = el.parentElement!;
		const canvas = surface.getBoundingClientRect();
		// A column beside the stage covers it.
		const columns = [...surface.querySelectorAll(PANEL_SELECTOR)]
			.map((panel) => panel.getBoundingClientRect())
			.filter((r) => r.height > canvas.height / 2 && r.left > canvas.left + x);
		const right = Math.min(canvas.right, ...columns.map((r) => r.left)) - canvas.left;
		const size = { w: el.offsetWidth, h: el.offsetHeight };
		const at = hintAt({ x, y }, size, { right, bottom: canvas.height });
		el.style.left = `${at.x}px`;
		el.style.top = `${at.y}px`;
	});
	return (
		<div ref={ref} className="drag-hint">
			{text}
			{keys.length > 0 && <span>{keys.map(say).join(' · ')}</span>}
		</div>
	);
}
