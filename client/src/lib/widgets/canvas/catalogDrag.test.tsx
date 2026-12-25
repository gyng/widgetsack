import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import '../registry';
import { getTemplate } from '../../core/templates';
import { getMeta } from '../../core/widget';
import { container, type WidgetDef } from '../../core/layoutTree';
import { catalogDrag, startCatalogDrag } from './catalogDrag';
import DragHint, { hintAt } from './DragHint';
import type { CatalogItem } from './editorOps';

const event = () => {
	const types: string[] = [];
	return { dataTransfer: { types, effectAllowed: '', setData: (k: string) => types.push(k) } };
};
const def: WidgetDef = {
	id: 'd1',
	name: 'Mine',
	size: { w: 33, h: 44 },
	child: container('c', 'col', [])
};

it.each([
	[{ type: 'gauge' }, getMeta('gauge')!.defaultSize],
	[{ template: 'system' }, getTemplate('system')!.size],
	[{ def: 'd1' }, def.size],
	[{ def: 'gone' }, { w: 160, h: 80 }]
] as [CatalogItem, object][])('knows the size of %o while it is dragged', (item, size) => {
	const e = event();
	startCatalogDrag(e as never, item, [def]);
	expect(catalogDrag(e as never)).toEqual({ item, size });
	expect(catalogDrag(event() as never)).toBeNull();
	fireEvent.dragEnd(window);
	expect(catalogDrag(e as never)).toBeNull();
});

it('needs no saved widgets for a built-in one', () => {
	const e = event();
	startCatalogDrag(e as never, { def: 'd1' });
	expect(catalogDrag(e as never)!.size).toEqual({ w: 160, h: 80 });
});

it('says where a drag lands, and only the keys that would change it', () => {
	const view = render(<DragHint x={4} y={8} text="In row, left of CPU" keys={['free', 'share']} />);
	expect(screen.getByText('In row, left of CPU')).toBeVisible();
	expect(screen.getByText('Alt to float · Shift to share the cell')).toBeVisible();
	vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Macintosh AppleWebKit/605.1.15');
	view.rerender(<DragHint x={4} y={8} text="In row, left of CPU" keys={['free']} />);
	expect(screen.getByText('⌥ to float')).toBeVisible();
	vi.restoreAllMocks();
	view.rerender(<DragHint x={4} y={8} text="Stays here" keys={[]} />);
	expect(view.container.querySelector('span')).toBeNull();
});

it('keeps the words in view, clear of the column beside the stage', () => {
	const size = { w: 100, h: 30 };
	const room = { right: 500, bottom: 300 };
	expect(hintAt({ x: 384, y: 250 }, size, room)).toEqual({ x: 400, y: 270 });
	expect(hintAt({ x: 385, y: 251 }, size, room)).toEqual({ x: 269, y: 201 });
	expect(hintAt({ x: 20, y: 5 }, { w: 600, h: 400 }, room)).toEqual({ x: 0, y: 0 });

	const rect = (el: Element, r: object) => {
		el.getBoundingClientRect = () => ({ ...r }) as DOMRect;
	};
	const Surface = () => (
		<div ref={(el) => void (el && rect(el, { left: 0, right: 800, height: 600 }))}>
			<aside className="st" ref={(el) => void (el && rect(el, { left: 500, height: 600 }))} />
			<div className="st" ref={(el) => void (el && rect(el, { left: 300, height: 20 }))} />
			<DragHint x={490} y={100} text="Floating" keys={[]} />
		</div>
	);
	const view = render(<Surface />);
	// The measurements above are in place from the second render on.
	view.rerender(<Surface />);
	expect(screen.getByText('Floating')).toHaveStyle({ left: '474px', top: '120px' });
});
