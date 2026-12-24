import { useMemo, type DragEvent, type RefObject } from 'react';
import { PANEL_SELECTOR } from '../widgets/canvas/stageHit';
import { catalogDrag } from '../widgets/canvas/catalogDrag';
import type { StageEditor } from '../widgets/canvas/useStageEditor';
import type { LayoutOp } from '../widgets/ops';

/** Dragging something out of the catalog onto the stage. Over a column it is that column's: the outline
 * takes its own drops. */
export function useCatalogDrop(
	live: RefObject<{ active: boolean; previewing: boolean }>,
	{ onNewOver, newAt, clearDrag }: StageEditor['drag'],
	onOp: (op: LayoutOp) => void
) {
	return useMemo(() => {
		const dragged = (event: DragEvent) => {
			const { active, previewing } = live.current;
			if (!active || previewing || (event.target as HTMLElement).closest(PANEL_SELECTOR))
				return null;
			return catalogDrag(event);
		};
		const keys = (event: DragEvent) => ({ free: event.altKey, share: event.shiftKey });
		return {
			onDragOver(event: DragEvent) {
				const item = dragged(event);
				if (!item) return;
				event.preventDefault();
				event.dataTransfer.dropEffect = 'copy';
				onNewOver(item.size, event.clientX, event.clientY, keys(event));
			},
			onDragLeave(event: DragEvent) {
				const to = event.relatedTarget as Element | null;
				if (!to || !event.currentTarget.contains(to) || to.closest(PANEL_SELECTOR)) clearDrag();
			},
			onDrop(event: DragEvent) {
				const item = dragged(event);
				if (!item) return;
				event.preventDefault();
				const to = newAt(item.size, event.clientX, event.clientY, keys(event));
				onOp({ op: 'placeNew', item: item.item, to });
			}
		};
	}, [live, onNewOver, newAt, clearDrag, onOp]);
}
