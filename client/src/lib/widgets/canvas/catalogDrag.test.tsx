import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import '../registry';
import { getTemplate } from '../../core/templates';
import { getMeta } from '../../core/widget';
import { container, type WidgetDef } from '../../core/layoutTree';
import { catalogDrag, startCatalogDrag } from './catalogDrag';
import DragHint from './DragHint';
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
	const view = render(<DragHint x={4} y={8} text="Row, before CPU" keys={['free', 'share']} />);
	expect(screen.getByText('Row, before CPU')).toHaveStyle({ left: '4px', top: '8px' });
	expect(screen.getByText('Alt to float · Shift to share the cell')).toBeVisible();
	vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Macintosh AppleWebKit/605.1.15');
	view.rerender(<DragHint x={4} y={8} text="Row, before CPU" keys={['free']} />);
	expect(screen.getByText('⌥ to float')).toBeVisible();
	vi.restoreAllMocks();
	view.rerender(<DragHint x={4} y={8} text="Stays here" keys={[]} />);
	expect(view.container.querySelector('span')).toBeNull();
});
