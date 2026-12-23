import { isMacWebview } from '../../core/platform';
import type { DragHint as Hint } from './useCanvasDrag';

const say = (key: Hint['keys'][number]) =>
	key === 'share'
		? 'Shift to share the cell'
		: isMacWebview(navigator.userAgent)
			? '⌥ to float'
			: 'Alt to float';

/** Beside the pointer while dragging: where this lands, and the keys that would change it. */
export default function DragHint({ x, y, text, keys }: Hint) {
	return (
		<div className="drag-hint" style={{ left: x, top: y }}>
			{text}
			{keys.length > 0 && <span>{keys.map(say).join(' · ')}</span>}
		</div>
	);
}
