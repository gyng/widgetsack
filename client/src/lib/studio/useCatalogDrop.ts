import { useMemo, useRef, type DragEvent, type RefObject } from 'react';
import { PANEL_SELECTOR } from '../widgets/canvas/stageHit';
import { catalogDrag } from '../widgets/canvas/catalogDrag';
import type { StageEditor } from '../widgets/canvas/useStageEditor';
import type { LayoutOp } from '../widgets/ops';

/** Dragging something out of the catalog onto the stage. Over a column it is that column's: the outline
 * takes its own drops. */
export function useCatalogDrop(
	live: RefObject<{ active: boolean; previewing: boolean }>,
	{ onNewOver, newAt, clearDrag, besideAt }: StageEditor['drag'],
	onOp: (op: LayoutOp) => void,
	/** Held over another screen, that one opens. */
	openMonitor: (key: string) => boolean
) {
	// Once a screen has opened, the pointer must move on before the next one does: the view slides, and
	// another one may come to lie under it. Opening one gives new handlers, so this is kept outside them.
	const opened = useRef<{ x: number; y: number } | null>(null);
	return useMemo(() => {
		const dragged = (event: DragEvent) => {
			const { active, previewing } = live.current;
			if (!active || previewing || (event.target as HTMLElement).closest(PANEL_SELECTOR))
				return null;
			return catalogDrag(event);
		};
		const movedOn = ({ clientX, clientY }: DragEvent) => {
			const at = opened.current;
			return !at || Math.hypot(clientX - at.x, clientY - at.y) > 48;
		};
		const keys = (event: DragEvent) => ({ free: event.altKey, share: event.shiftKey });
		return {
			onDragOver(event: DragEvent) {
				const item = dragged(event);
				if (!item) return;
				event.preventDefault();
				event.dataTransfer.dropEffect = 'copy';
				const to = besideAt(event.clientX, event.clientY);
				if (to && movedOn(event) && openMonitor(to.key)) {
					opened.current = { x: event.clientX, y: event.clientY };
					return;
				}
				onNewOver(item.size, event.clientX, event.clientY, keys(event));
			},
			onDragLeave(event: DragEvent) {
				const to = event.relatedTarget as Element | null;
				if (!to || !event.currentTarget.contains(to) || to.closest(PANEL_SELECTOR)) {
					opened.current = null;
					clearDrag();
				}
			},
			onDrop(event: DragEvent) {
				const item = dragged(event);
				if (!item) return;
				event.preventDefault();
				opened.current = null;
				const to = newAt(item.size, event.clientX, event.clientY, keys(event));
				onOp({ op: 'placeNew', item: item.item, to });
			}
		};
	}, [live, onNewOver, newAt, clearDrag, besideAt, onOp, openMonitor]);
}
