// What is being dragged out of the catalog. A browser hides a drag's data until it is dropped, and the
// canvas needs the size before that, to show where it would land.
import type { DragEvent } from 'react';
import { getTemplate } from '../../core/templates';
import { getMeta } from '../../core/widget';
import type { WidgetDef } from '../../core/layoutTree';
import type { CatalogItem } from './editorOps';

const MIME = 'text/x-catalog-item';
const FALLBACK = { w: 160, h: 80 };
type Dragged = { item: CatalogItem; size: { w: number; h: number } };
let current: Dragged | null = null;

export function startCatalogDrag(e: DragEvent, item: CatalogItem, defs: WidgetDef[] = []): void {
	const size =
		'type' in item
			? getMeta(item.type)?.defaultSize
			: 'def' in item
				? defs.find((d) => d.id === item.def)?.size
				: getTemplate(item.template)?.size;
	current = { item, size: size ?? FALLBACK };
	e.dataTransfer.setData(MIME, JSON.stringify(item));
	e.dataTransfer.effectAllowed = 'copy';
	window.addEventListener('dragend', () => (current = null), { once: true, capture: true });
}

/** The catalog item in this drag, or null for any other drag (a file, text, another window's). */
export const catalogDrag = (e: DragEvent): Dragged | null =>
	e.dataTransfer.types.includes(MIME) ? current : null;
