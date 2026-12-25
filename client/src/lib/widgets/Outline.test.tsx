import { describe, expect, it, vi } from 'vitest';
import { createEvent, render, fireEvent, screen, within } from '@testing-library/react';
import { startCatalogDrag } from './canvas/catalogDrag';
import Outline, { rowSlot } from './Outline';
import { container, emptyRoot, group, leaf, type Container, type Leaf } from '../core/layoutTree';
import type { WidgetInstance } from '../core/layout';

// A small flow tree: root(col) > [row > [a, b], c]
function tree(): Container {
	const w = (id: string): WidgetInstance => ({
		id,
		type: 'text',
		rect: { x: 0, y: 0, w: 10, h: 10 },
		config: {}
	});
	return {
		id: 'root',
		kind: 'col',
		children: [
			{
				id: 'r1',
				kind: 'row',
				children: [leaf(w('a')), leaf(w('b'))]
			} as Container,
			leaf(w('c'))
		]
	} as Container;
}

describe('Outline ARIA tree semantics', () => {
	it('shows ids beside names in Developer mode', () => {
		const root = labelledRoot();
		root.children.push(
			leaf(
				group('named-group', { w: 100, h: 100 }, leaf(prim('inner', 'text')), {
					name: 'Named group'
				})
			)
		);
		const view = render(<Outline showIds root={root} selectedId="a-text" />);
		for (const id of ['root', 'rowA', 'a-text', 'named-group'])
			expect(within(view.getByRole('tree')).getByText(id)).toBeVisible();
	});
	it('names the type beside a label that is only a symbol', () => {
		const root = tree();
		(root.children[1] as Leaf).unit = {
			id: 'c',
			type: 'text',
			rect: { x: 0, y: 0, w: 10, h: 10 },
			config: { label: '↓' }
		};
		const { getByRole } = render(<Outline root={root} />);
		expect(getByRole('treeitem', { name: /Text ↓/ })).toBeVisible();
	});
	it('exposes a tree with treeitems carrying level / selection', () => {
		const { getByRole, getAllByRole } = render(
			<Outline root={tree()} selectedId="a" onOp={() => undefined} />
		);
		expect(getByRole('tree')).toHaveAttribute('aria-label');
		const items = getAllByRole('treeitem');
		// root + r1 + a + b + c
		expect(items.length).toBe(5);
		// the row container sits at level 2 (depth 0); its leaf children sit deeper (level 3)
		const rowItem = items.find((el) => el.textContent?.includes('Row'));
		expect(rowItem?.getAttribute('aria-level')).toBe('2');
		const deepLeaf = items.find((el) => el.getAttribute('aria-level') === '3');
		expect(deepLeaf).toBeTruthy();
		// the selected node is marked
		expect(items.some((el) => el.getAttribute('aria-selected') === 'true')).toBe(true);
	});

	it('gives every action button an accessible name (not glyph-only)', () => {
		const { getAllByLabelText, getAllByText, getByText } = render(
			<Outline root={tree()} selectedId="c" onOp={() => undefined} />
		);
		expect(getAllByLabelText('Collapse').length).toBe(1);
		expect(getAllByLabelText('More actions').length).toBe(4);
		fireEvent.click(within(getByText('Row').closest('.st-item')!).getByLabelText('More actions'));
		expect(getAllByText('Move up').length).toBe(1);
		expect(getAllByText('Move down').length).toBe(1);
	});
});

describe('Outline empty root', () => {
	it('renders a tree even with no children', () => {
		const { getByRole } = render(<Outline root={emptyRoot()} onOp={() => undefined} />);
		expect(getByRole('tree')).toBeTruthy();
	});
});

describe('Outline row context menu', () => {
	it('claims right-click on a row (preventDefault) and reports the node id + position', () => {
		const onMenu = vi.fn();
		const { getAllByText } = render(
			<Outline root={tree()} onOp={() => undefined} onNodeContextMenu={onMenu} />
		);
		const row = getAllByText('Text', { selector: '.st-item-name' })[0].closest(
			'.st-item'
		) as HTMLElement;
		const ev = fireEvent.contextMenu(row, { clientX: 40, clientY: 60, button: 2 });
		expect(onMenu).toHaveBeenCalledWith({ id: 'a', x: 40, y: 60 });
		expect(ev).toBe(false); // fireEvent returns false when preventDefault() was called
	});

	it('a keyboard-initiated contextmenu (no pointer position) anchors the menu at the row', () => {
		const onMenu = vi.fn();
		const { getAllByText } = render(
			<Outline root={tree()} onOp={() => undefined} onNodeContextMenu={onMenu} />
		);
		const row = getAllByText('Text', { selector: '.st-item-name' })[0].closest(
			'.st-item'
		) as HTMLElement;
		row.getBoundingClientRect = () => ({ left: 10, top: 100, width: 200, height: 24 }) as DOMRect;
		fireEvent.contextMenu(row, { clientX: 0, clientY: 0, button: 0 });
		expect(onMenu).toHaveBeenCalledWith({ id: 'a', x: 110, y: 112 });
	});

	it('leaves right-click native when no handler is supplied (overlay / preview)', () => {
		const { getAllByText } = render(<Outline root={tree()} onOp={() => undefined} />);
		const row = getAllByText('Text', { selector: '.st-item-name' })[0].closest(
			'.st-item'
		) as HTMLElement;
		expect(fireEvent.contextMenu(row)).toBe(true); // not prevented
	});
});

// --- a labelled tree so rows are individually addressable by their hint text -----------------------
const prim = (id: string, type: string, extra: Partial<WidgetInstance> = {}): WidgetInstance => ({
	id,
	type,
	rect: { x: 0, y: 0, w: 100, h: 24 },
	config: {},
	...extra
});

// root(col)
//   ├─ row "rowA"
//   │    ├─ text "a-text"  (config.label "Hello")
//   │    └─ gauge "a-gauge" (sensor "cpu.total")
//   └─ clock "b-clock"
const labelledRoot = (): Container =>
	container(
		'root',
		'col',
		[
			container('rowA', 'row', [
				leaf(prim('a-text', 'text', { config: { label: 'Hello' } })),
				leaf(prim('a-gauge', 'gauge', { sensor: 'cpu.total' }))
			]),
			leaf(prim('b-clock', 'clock'))
		],
		{ align: 'stretch' }
	);

describe('Outline row labels + hints', () => {
	it('names each row by its label, else its widget type', () => {
		const { getByText } = render(<Outline root={labelledRoot()} />);
		expect(getByText('Main column')).toBeTruthy();
		expect(getByText('Row')).toBeTruthy();
		expect(getByText('Hello')).toBeTruthy();
		expect(getByText('Gauge')).toBeTruthy();
		expect(getByText('Clock')).toBeTruthy();
	});

	it('shows sensors only beside rows that share a name', () => {
		const root = container('root', 'col', [
			leaf(prim('g1', 'gauge', { sensor: 'cpu.total' })),
			leaf(prim('g2', 'gauge', { sensor: 'my.thing' })),
			leaf(prim('s1', 'sparkline', { sensor: 'net.down' }))
		]);
		const { getByText, queryByText } = render(<Outline root={root} />);
		expect(getByText('CPU')).toBeVisible();
		expect(getByText('my.thing')).toBeVisible(); // it has no other name
		expect(queryByText('Download')).toBeNull();
	});

	it('shows a group leaf as "group" with its name as the hint', () => {
		const g = group('g1', { w: 50, h: 50 }, leaf(prim('inner', 'text')), { name: 'My Widget' });
		const root = container('root', 'col', [leaf(g)]);
		const { getByText } = render(<Outline root={root} />);
		expect(() => getByText('group')).toThrow();
		expect(getByText('My Widget')).toBeTruthy();
	});

	it('falls back to the def id, then the node id, when a group has no name', () => {
		// No name → surface the backing def id as the recognisable hint.
		const withDef = group('g-def', { w: 50, h: 50 }, leaf(prim('inner', 'text')), {
			def: 'clockDef'
		});
		const r1 = container('root', 'col', [leaf(withDef)]);
		const { getByText, unmount } = render(<Outline root={r1} />);
		expect(getByText('clockDef')).toBeTruthy();
		unmount();
		// No name AND no def → the node id is the last-resort hint.
		const bare = group('g-bare', { w: 50, h: 50 }, leaf(prim('inner', 'text')));
		const r2 = container('root', 'col', [leaf(bare)]);
		expect(render(<Outline root={r2} />).getByText('Group')).toBeTruthy();
	});

	it('is titled by its header, else by the scope, else Layout', () => {
		const view = render(<Outline root={labelledRoot()} />);
		expect(view.getByRole('heading', { name: 'Widgets' })).toBeVisible();
		view.rerender(<Outline root={labelledRoot()} scopeLabel="MyDef" />);
		expect(view.getByRole('heading', { name: 'MyDef' })).toBeVisible();
		view.rerender(<Outline root={labelledRoot()} scopeLabel="MyDef" header={<b>Mine</b>} />);
		expect(view.getByText('Mine')).toBeVisible();
		expect(view.queryByRole('heading', { name: 'MyDef' })).toBeNull();
	});
});

describe('Outline select + structural ops', () => {
	it('clicking a row label emits a select op for that node', () => {
		const onOp = vi.fn();
		const { getByText } = render(<Outline root={labelledRoot()} onOp={onOp} />);
		fireEvent.click(getByText('Hello'));
		expect(onOp).toHaveBeenCalledWith({ op: 'select', id: 'a-text' });
	});

	it('clicking the root row selects the root', () => {
		const onOp = vi.fn();
		const { getByText } = render(<Outline root={labelledRoot()} onOp={onOp} />);
		fireEvent.click(getByText('Main column'));
		expect(onOp).toHaveBeenCalledWith({ op: 'select', id: 'root' });
	});

	it('Rows and columns adds rows, columns and grids', () => {
		const onOp = vi.fn();
		const { getByText } = render(<Outline root={labelledRoot()} onOp={onOp} />);
		fireEvent.click(getByText('Rows and columns'));
		fireEvent.click(getByText('Add row'));
		fireEvent.click(getByText('Add column'));
		fireEvent.click(getByText('Add grid'));
		expect(onOp).toHaveBeenCalledWith({ op: 'addContainer', kind: 'row' });
		expect(onOp).toHaveBeenCalledWith({ op: 'addContainer', kind: 'col' });
		expect(onOp).toHaveBeenCalledWith({ op: 'addContainer', kind: 'grid' });
	});

	it('the per-row action buttons emit move/outdent/remove ops scoped to that node', () => {
		const onOp = vi.fn();
		// a-text is the FIRST child of rowA (siblings: a-text, a-gauge) → Move down/out/float enabled.
		const row = container('rowA', 'row', [
			leaf(prim('a-text', 'text')),
			leaf(prim('a-gauge', 'gauge'))
		]);
		const root = container('root', 'col', [row]);
		const { getByText } = render(<Outline root={root} onOp={onOp} />);
		// Scope the (per-row) action buttons to a-text's own row — every row renders the same set.
		// The moves sit behind the row's More actions (which closes after each action).
		const aRow = within(getByText('Text').closest('.st-item')!);
		fireEvent.click(aRow.getByLabelText('More actions'));
		fireEvent.click(aRow.getByText('Move down'));
		expect(onOp).toHaveBeenCalledWith({ op: 'moveDown', id: 'a-text' });
		expect(aRow.queryByRole('group', { name: 'Row actions' })).toBeNull(); // closed after acting
		fireEvent.click(aRow.getByLabelText('More actions'));
		fireEvent.click(aRow.getByText('Move out'));
		expect(onOp).toHaveBeenCalledWith({ op: 'outdent', id: 'a-text' });
		fireEvent.click(aRow.getByLabelText('More actions'));
		fireEvent.click(aRow.getByText('Place freely'));
		expect(onOp).toHaveBeenCalledWith({ op: 'float', id: 'a-text' });
		// More toggles: a second click closes without acting.
		fireEvent.click(aRow.getByLabelText('More actions'));
		fireEvent.click(aRow.getByLabelText('More actions'));
		expect(aRow.queryByRole('group', { name: 'Row actions' })).toBeNull();
	});

	it('disables Move up for a first child and Move out for a direct child of root', () => {
		// Two direct children of root so the disabled flags are unambiguous.
		const root = container('root', 'col', [leaf(prim('x', 'text')), leaf(prim('y', 'text'))]);
		const { getAllByText } = render(<Outline root={root} />);
		// x is the first direct child of root → Move up disabled; its parent IS root → Move out disabled.
		const xRow = within(getAllByText('Text')[0].closest('.st-item')!);
		fireEvent.click(xRow.getByLabelText('More actions'));
		expect((xRow.getByText('Move up') as HTMLButtonElement).disabled).toBe(true);
		expect((xRow.getByText('Move out') as HTMLButtonElement).disabled).toBe(true);
	});

	it('marks the selected row', () => {
		const { getByText } = render(<Outline root={labelledRoot()} selectedId="b-clock" />);
		const row = getByText('Clock').closest('.st-item')!;
		expect(row).toHaveAttribute('data-on', 'true');
		expect(row).toHaveAttribute('aria-selected', 'true');
	});
});

describe('Outline hover cross-highlight', () => {
	it('reports hover enter/leave for a row via onHover', () => {
		const onHover = vi.fn();
		const { getByText } = render(<Outline root={labelledRoot()} onHover={onHover} />);
		const row = getByText('Clock').closest('.st-item')!;
		fireEvent.mouseEnter(row);
		expect(onHover).toHaveBeenCalledWith('b-clock');
		fireEvent.mouseLeave(row);
		expect(onHover).toHaveBeenCalledWith(null);
	});

	it('marks every widget of a multiple selection', () => {
		const ids = new Set(['a', 'c']);
		const view = render(<Outline root={tree()} selectedId="c" selected={ids} />);
		expect(view.getAllByRole('treeitem', { selected: true })).toHaveLength(2);
	});

	it('lights the row of the widget hovered on the stage', () => {
		const { getByText } = render(<Outline root={labelledRoot()} hoverId="b-clock" />);
		const row = getByText('Clock').closest('.st-item')!;
		expect(row).toHaveAttribute('data-hover', 'true');
		expect(row).toHaveAttribute('aria-selected', 'false');
	});
});

describe('dragging in the outline', () => {
	// happy-dom has no DataTransfer; `types` is what the page may read before the drop.
	const transfer = () => {
		const types: string[] = [];
		return { effectAllowed: '', dropEffect: '', types, setData: (k: string) => types.push(k) };
	};
	const row = (name: string) => {
		const el = screen.getByText(name).closest<HTMLElement>('.st-item')!;
		el.getBoundingClientRect = () => new DOMRect(0, 100, 200, 40);
		return el;
	};
	const show = () => {
		const onOp = vi.fn();
		render(<Outline root={labelledRoot()} onOp={onOp} />);
		return onOp;
	};
	// happy-dom's drag events drop the pointer position.
	const at = (
		el: HTMLElement,
		type: 'dragOver' | 'drop',
		clientY: number,
		dataTransfer: object
	) => {
		const event = createEvent[type](el, { dataTransfer });
		Object.defineProperty(event, 'clientY', { value: clientY });
		fireEvent(el, event);
	};
	const over = (el: HTMLElement, clientY: number, dataTransfer: object) => {
		at(el, 'dragOver', clientY, dataTransfer);
		return el.getAttribute('data-drop');
	};

	it('goes before, inside or after a container by where on its row it is dropped', () => {
		const onOp = show();
		const dataTransfer = transfer();
		fireEvent.dragStart(row('Clock'), { dataTransfer });
		const target = row('Row');
		expect(over(target, 104, dataTransfer)).toBe('before');
		expect(over(target, 136, dataTransfer)).toBe('after');
		expect(over(target, 120, dataTransfer)).toBe('inside');
		fireEvent.dragLeave(target);
		expect(target).not.toHaveAttribute('data-drop');
		at(target, 'drop', 120, dataTransfer);
		expect(onOp).toHaveBeenLastCalledWith(
			expect.objectContaining({ op: 'reparent', id: 'b-clock', containerId: 'rowA' })
		);
	});

	it('goes before or after a widget, and only inside the main column', () => {
		const onOp = show();
		const dataTransfer = transfer();
		fireEvent.dragStart(row('Row'), { dataTransfer });
		const clock = row('Clock');
		expect(over(clock, 101, dataTransfer)).toBe('before');
		expect(over(clock, 139, dataTransfer)).toBe('after');
		expect(over(row('Main column'), 101, dataTransfer)).toBe('inside');
		at(clock, 'drop', 139, dataTransfer);
		expect(onOp).toHaveBeenLastCalledWith(
			expect.objectContaining({ op: 'reparent', id: 'rowA', containerId: 'root' })
		);
	});

	it('refuses itself, its own contents and anything that is not from the Studio', () => {
		const onOp = show();
		const dataTransfer = transfer();
		expect(over(row('Row'), 120, dataTransfer)).toBeNull();
		at(row('Row'), 'drop', 120, dataTransfer);
		fireEvent.dragStart(row('Row'), { dataTransfer });
		expect(over(row('Row'), 120, dataTransfer)).toBeNull();
		const inner = document.querySelectorAll<HTMLElement>('.st-item[aria-level="3"]')[0];
		expect(over(inner, 0, dataTransfer)).toBeNull();
		fireEvent.dragEnd(row('Row'));
		expect(over(row('Clock'), 101, dataTransfer)).toBeNull();
		expect(onOp).not.toHaveBeenCalled();
	});

	it('takes something from the catalog', () => {
		const onOp = show();
		const dataTransfer = transfer();
		startCatalogDrag({ dataTransfer } as never, { type: 'gauge' });
		expect(over(row('Clock'), 101, dataTransfer)).toBe('before');
		at(row('Clock'), 'drop', 101, dataTransfer);
		expect(onOp).toHaveBeenLastCalledWith(
			expect.objectContaining({ op: 'placeNew', item: { type: 'gauge' } })
		);
	});

	it('counts slots without the row being moved', () => {
		const root = container(
			'root',
			'col',
			['a', 'b', 'c'].map((id) => leaf(prim(id, 'text')))
		);
		const [a, , c] = root.children;
		expect(rowSlot(root, c, 'before', 'a')).toEqual({ containerId: 'root', index: 1 });
		expect(rowSlot(root, a, 'after', null)).toEqual({ containerId: 'root', index: 1 });
		expect(rowSlot(root, root, 'inside', 'b')).toEqual({ containerId: 'root', index: 2 });
	});

	it('calls what fills a grid a cell', () => {
		const cell = container('c1', 'col', [leaf(prim('a', 'text'))]);
		render(<Outline root={container('root', 'col', [container('g', 'grid', [cell])])} />);
		expect(screen.getByText('Cell 1')).toBeVisible();
	});
});

describe('Outline floating layer', () => {
	const floating: Leaf[] = [leaf(prim('fl-1', 'text', { config: { label: 'Floater' } }))];

	it('renders a Floating section with a dock + remove action per floating leaf', () => {
		const onOp = vi.fn();
		const { getByRole, getByText } = render(
			<Outline root={labelledRoot()} floating={floating} onOp={onOp} />
		);
		expect(getByRole('group', { name: 'Floating widgets' })).toBeVisible();
		expect(getByText('Floater')).toBeTruthy(); // the floating leaf's label hint
		const row = within(getByText('Floater').closest('.st-item')!);
		fireEvent.click(row.getByLabelText('More actions'));
		fireEvent.click(row.getByText('Move into main column'));
		expect(onOp).toHaveBeenCalledWith({ op: 'dock', id: 'fl-1' });
		fireEvent.click(row.getByLabelText('More actions'));
		fireEvent.click(row.getByText('Remove'));
		expect(onOp).toHaveBeenCalledWith({ op: 'remove', id: 'fl-1' });
	});

	it('omits the floating group when there are no floating leaves', () => {
		const { queryByRole } = render(<Outline root={labelledRoot()} />);
		expect(queryByRole('group', { name: 'Floating widgets' })).toBeNull();
	});

	it('marks a floating row selected / hovered, drags it, and selects it on click', () => {
		const onOp = vi.fn();
		const onHover = vi.fn();
		const { getByText } = render(
			<Outline
				root={labelledRoot()}
				floating={floating}
				selectedId="fl-1"
				hoverId="fl-1"
				onHover={onHover}
				onOp={onOp}
			/>
		);
		const flRow = getByText('Floater').closest('.st-item') as HTMLElement;
		expect(flRow).toHaveAttribute('aria-selected', 'true');
		expect(flRow).toHaveAttribute('data-on', 'true');
		// Dragging a floating row writes its node id as the drag payload.
		const store: Record<string, string> = {};
		const dt = {
			effectAllowed: '',
			setData: (k: string, v: string) => {
				store[k] = v;
			},
			getData: (k: string) => store[k] ?? ''
		};
		fireEvent.dragStart(flRow, { dataTransfer: dt });
		expect(store['text/x-node-id']).toBe('fl-1');
		// Clicking the floating row's label selects it.
		fireEvent.click(getByText('Floater'));
		expect(onOp).toHaveBeenCalledWith({ op: 'select', id: 'fl-1' });
	});
});

describe('Outline root row', () => {
	it('marks the root row selected / hovered from the props', () => {
		const { getByText } = render(
			<Outline root={labelledRoot()} selectedId="root" hoverId="root" />
		);
		const rootRow = getByText('Main column').closest('.st-item') as HTMLElement;
		expect(rootRow).toHaveAttribute('aria-selected', 'true');
		expect(rootRow).toHaveAttribute('data-on', 'true');
	});
});

// --- keyboard tree: roving tabindex + arrow navigation + collapse/expand -----------------------------
describe('Outline keyboard tree', () => {
	// root(col) > [rowA > [a-text, a-gauge], b-clock] + floating fl-1
	const floating: Leaf[] = [leaf(prim('fl-1', 'text', { config: { label: 'Floater' } }))];
	const items = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[role="treeitem"]')];
	const tabStops = (root: HTMLElement) => items(root).filter((el) => el.tabIndex === 0);

	it('has exactly one tab stop: the selected row (else the root)', () => {
		const { container: c, rerender } = render(
			<Outline root={labelledRoot()} floating={floating} selectedId="a-gauge" />
		);
		let stops = tabStops(c);
		expect(stops.length).toBe(1);
		expect(stops[0].textContent).toContain('Gauge');
		// Inner buttons (label / actions) are not extra stops.
		expect(
			[...c.querySelectorAll<HTMLElement>('.st-item button')].every((b) => b.tabIndex === -1)
		).toBe(true);
		// Selecting another node re-homes the stop onto it.
		rerender(<Outline root={labelledRoot()} floating={floating} selectedId="b-clock" />);
		stops = tabStops(c);
		expect(stops.length).toBe(1);
		expect(stops[0].textContent).toContain('Clock');
		// Deselecting keeps the stop where it was (the last row the user was on) — still just one.
		rerender(<Outline root={labelledRoot()} floating={floating} selectedId={null} />);
		stops = tabStops(c);
		expect(stops.length).toBe(1);
		expect(stops[0].textContent).toContain('Clock');
		// A fresh tree with nothing selected starts at the root.
		const { container: c2 } = render(<Outline root={labelledRoot()} />);
		expect(tabStops(c2).length).toBe(1);
		expect(tabStops(c2)[0].textContent).toContain('Main column');
	});

	it('ArrowDown / ArrowUp / Home / End move focus through floating → root → tree rows', () => {
		const { container: c } = render(<Outline root={labelledRoot()} floating={floating} />);
		const rows = items(c); // [fl-1, root, rowA, a-text, a-gauge, b-clock]
		rows[0].focus();
		fireEvent.keyDown(rows[0], { key: 'ArrowDown' });
		expect(document.activeElement).toBe(rows[1]);
		expect(rows[1].tabIndex).toBe(0);
		expect(rows[0].tabIndex).toBe(-1);
		fireEvent.keyDown(rows[1], { key: 'End' });
		expect(document.activeElement).toBe(rows[5]);
		fireEvent.keyDown(rows[5], { key: 'ArrowDown' }); // already last → stays
		expect(document.activeElement).toBe(rows[5]);
		fireEvent.keyDown(rows[5], { key: 'ArrowUp' });
		expect(document.activeElement).toBe(rows[4]);
		fireEvent.keyDown(rows[4], { key: 'Home' });
		expect(document.activeElement).toBe(rows[0]);
		fireEvent.keyDown(rows[0], { key: 'ArrowUp' }); // already first → stays
		expect(document.activeElement).toBe(rows[0]);
	});

	it('Enter / Space select the focused row; unhandled keys pass through', () => {
		const onOp = vi.fn();
		const { container: c } = render(<Outline root={labelledRoot()} onOp={onOp} />);
		const rows = items(c);
		fireEvent.keyDown(rows[4], { key: 'Enter' });
		expect(onOp).toHaveBeenLastCalledWith({ op: 'select', id: 'b-clock' });
		fireEvent.keyDown(rows[1], { key: ' ' });
		expect(onOp).toHaveBeenLastCalledWith({ op: 'select', id: 'rowA' });
		// An unhandled key is neither prevented nor swallowed (bubbles to the studio bindings).
		expect(fireEvent.keyDown(rows[1], { key: 'x' })).toBe(true);
		// A handled navigation key IS prevented (so it can't also nudge the selected widget).
		expect(fireEvent.keyDown(rows[1], { key: 'ArrowDown' })).toBe(false);
	});

	it('ArrowLeft collapses an expanded container (hiding its children); ArrowRight expands it', () => {
		const { container: c, getByText, queryByText } = render(<Outline root={labelledRoot()} />);
		const rowA = getByText('Row').closest('.st-item') as HTMLElement;
		expect(rowA.getAttribute('aria-expanded')).toBe('true');
		fireEvent.keyDown(rowA, { key: 'ArrowLeft' });
		expect(rowA.getAttribute('aria-expanded')).toBe('false');
		expect(queryByText('Gauge')).toBeNull();
		expect(items(c).length).toBe(3); // root, rowA, b-clock
		// Left again on a collapsed container moves to the parent (root).
		fireEvent.keyDown(rowA, { key: 'ArrowLeft' });
		expect(document.activeElement).toBe(items(c)[0]);
		// Right on the collapsed container expands it; Right again moves into the first child.
		fireEvent.keyDown(rowA, { key: 'ArrowRight' });
		expect(rowA.getAttribute('aria-expanded')).toBe('true');
		expect(getByText('Gauge')).toBeTruthy();
		fireEvent.keyDown(rowA, { key: 'ArrowRight' });
		expect(document.activeElement?.textContent).toContain('Hello'); // a-text
		// Left on a leaf moves to its parent row.
		fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowLeft' });
		expect(document.activeElement).toBe(rowA);
		// Leaves have no aria-expanded and ignore ArrowRight.
		const clock = getByText('Clock').closest('.st-item') as HTMLElement;
		expect(clock.getAttribute('aria-expanded')).toBeNull();
		fireEvent.keyDown(clock, { key: 'ArrowRight' });
		expect(document.activeElement).toBe(rowA);
	});

	it('the + / – toggles collapse with the mouse, and the root ignores ArrowLeft', () => {
		const {
			container: c,
			getByText,
			getByLabelText,
			queryByText
		} = render(<Outline root={labelledRoot()} />);
		fireEvent.click(getByLabelText('Collapse'));
		expect(queryByText('Hello')).toBeNull();
		fireEvent.click(getByLabelText('Expand'));
		expect(getByText('Hello')).toBeTruthy();
		const rootRow = items(c)[0];
		rootRow.focus();
		fireEvent.keyDown(rootRow, { key: 'ArrowLeft' }); // no parent, no collapse of root
		expect(document.activeElement).toBe(rootRow);
		expect(items(c).length).toBe(5);
		// ArrowRight on the root moves into its first child.
		fireEvent.keyDown(rootRow, { key: 'ArrowRight' });
		expect(document.activeElement).toBe(items(c)[1]);
		// A floating row has no parent: ArrowLeft is a no-op there, and Alt+Arrow (tree-only) too.
		const { container: c2 } = render(
			<Outline root={emptyRoot()} mode="flow" floating={floating} />
		);
		const fl = items(c2)[0];
		fl.focus();
		fireEvent.keyDown(fl, { key: 'ArrowLeft' });
		expect(document.activeElement).toBe(fl);
		expect(fireEvent.keyDown(fl, { key: 'ArrowUp', altKey: true })).toBe(true);
		// An empty root has nothing to expand into.
		const emptyRootRow = items(c2)[1];
		fireEvent.keyDown(emptyRootRow, { key: 'ArrowRight' });
		expect(emptyRootRow.getAttribute('aria-expanded')).toBeNull();
	});

	it('Alt+Arrow runs the structural moves (up / down / out / in) for the focused tree row', () => {
		const onOp = vi.fn();
		const { getByText } = render(<Outline root={labelledRoot()} onOp={onOp} />);
		const gauge = getByText('Gauge').closest('.st-item') as HTMLElement; // 2nd child of rowA
		fireEvent.keyDown(gauge, { key: 'ArrowUp', altKey: true });
		expect(onOp).toHaveBeenLastCalledWith({ op: 'moveUp', id: 'a-gauge' });
		fireEvent.keyDown(gauge, { key: 'ArrowLeft', altKey: true });
		expect(onOp).toHaveBeenLastCalledWith({ op: 'outdent', id: 'a-gauge' });
		fireEvent.keyDown(gauge, { key: 'ArrowRight', altKey: true });
		expect(onOp).toHaveBeenLastCalledWith({ op: 'indent', id: 'a-gauge' });
		onOp.mockClear();
		fireEvent.keyDown(gauge, { key: 'ArrowDown', altKey: true }); // last sibling → no-op
		expect(onOp).not.toHaveBeenCalled();
		const text = getByText('Hello').closest('.st-item') as HTMLElement; // 1st child of rowA
		fireEvent.keyDown(text, { key: 'ArrowDown', altKey: true });
		expect(onOp).toHaveBeenLastCalledWith({ op: 'moveDown', id: 'a-text' });
		onOp.mockClear();
		fireEvent.keyDown(text, { key: 'ArrowUp', altKey: true }); // first sibling → no-op
		fireEvent.keyDown(text, { key: 'ArrowRight', altKey: true }); // no previous sibling → no-op
		const rowA = getByText('Row').closest('.st-item') as HTMLElement;
		fireEvent.keyDown(rowA, { key: 'ArrowLeft', altKey: true }); // direct child of root → no-op
		expect(fireEvent.keyDown(rowA, { key: 'x', altKey: true })).toBe(true);
		expect(onOp).not.toHaveBeenCalled();
	});

	it('Delete removes the focused tree / floating row , but not the root', () => {
		const onOp = vi.fn();
		const { container: c, getByText } = render(
			<Outline root={labelledRoot()} floating={floating} onOp={onOp} />
		);
		const gauge = getByText('Gauge').closest('.st-item') as HTMLElement;
		expect(fireEvent.keyDown(gauge, { key: 'Delete' })).toBe(false); // claimed (preventDefault)
		expect(onOp).toHaveBeenLastCalledWith({ op: 'remove', id: 'a-gauge' });
		const fl = getByText('Floater').closest('.st-item') as HTMLElement;
		fireEvent.keyDown(fl, { key: 'Delete' });
		expect(onOp).toHaveBeenLastCalledWith({ op: 'remove', id: 'fl-1' });
		onOp.mockClear();
		// The root can't be removed: Delete passes through to the studio's own bindings.
		expect(fireEvent.keyDown(items(c)[1], { key: 'Delete' })).toBe(true);
		expect(onOp).not.toHaveBeenCalled();
	});

	it('the Menu key / Shift+F10 open the focused tree row’s More actions and focus its first action', () => {
		const onOp = vi.fn();
		const { container: c, getByText } = render(
			<Outline root={labelledRoot()} floating={floating} onOp={onOp} />
		);
		const gauge = getByText('Gauge').closest('.st-item') as HTMLElement; // 2nd child of rowA
		gauge.focus();
		expect(fireEvent.keyDown(gauge, { key: 'ContextMenu' })).toBe(false);
		const menu = within(gauge).getByRole('group', { name: 'Row actions' });
		// Move up is the first item and enabled for a 2nd child — it gets the focus.
		expect(document.activeElement).toBe(within(menu).getByText('Move up'));
		fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' });
		expect(within(gauge).queryByRole('group', { name: 'Row actions' })).toBeNull();
		expect(document.activeElement).toBe(gauge);
		// Shift+F10 is the other conventional binding; a bare F10 is left alone.
		expect(fireEvent.keyDown(gauge, { key: 'F10' })).toBe(true);
		expect(within(gauge).queryByRole('group', { name: 'Row actions' })).toBeNull();
		fireEvent.keyDown(gauge, { key: 'F10', shiftKey: true });
		expect(within(gauge).getByRole('group', { name: 'Row actions' })).toBeTruthy();
		// A first child's first enabled action is Move down (Move up is disabled).
		const text = getByText('Hello').closest('.st-item') as HTMLElement;
		fireEvent.keyDown(text, { key: 'ContextMenu' });
		expect(document.activeElement).toBe(within(text).getByText('Move down'));
		// Root and floating rows have no More actions: the key passes through (native contextmenu path).
		expect(fireEvent.keyDown(items(c)[1], { key: 'ContextMenu' })).toBe(true);
		const fl = getByText('Floater').closest('.st-item') as HTMLElement;
		expect(fireEvent.keyDown(fl, { key: 'F10', shiftKey: true })).toBe(true);
		expect(onOp).not.toHaveBeenCalled();
	});

	it('opens the containers around a widget selected on the stage', () => {
		const { getByLabelText, queryByText, rerender } = render(<Outline root={labelledRoot()} />);
		fireEvent.click(getByLabelText('Collapse'));
		rerender(<Outline root={labelledRoot()} selectedId="b-clock" />);
		expect(queryByText('Hello')).toBeNull(); // not inside it: stays closed
		rerender(<Outline root={labelledRoot()} selectedId="a-text" />);
		expect(queryByText('Hello')).toBeVisible();
	});

	it('falls back to the root tab stop when the focused row gets hidden by a collapse', () => {
		const { container: c, getByText } = render(<Outline root={labelledRoot()} />);
		const gauge = getByText('Gauge').closest('.st-item') as HTMLElement;
		gauge.focus();
		fireEvent.keyDown(gauge, { key: 'ArrowUp' }); // focus a-text (roving stop moves with it)
		expect(tabStops(c)[0].textContent).toContain('Hello');
		fireEvent.click(within(getByText('Row').closest('.st-item')!).getByLabelText('Collapse'));
		expect(tabStops(c).length).toBe(1);
		expect(tabStops(c)[0].textContent).toContain('Main column');
	});

	it('labels a row by the widget type label, falling back to the raw type when unregistered', () => {
		const root = container('root', 'col', [leaf(prim('m', 'mystery.type'))]);
		const { getByText } = render(<Outline root={root} />);
		expect(getByText('mystery.type')).toBeTruthy();
	});

	it('Escape inside the More actions closes it and returns focus to the row', () => {
		const { getByText, queryByRole } = render(<Outline root={labelledRoot()} />);
		const rowA = getByText('Row').closest('.st-item') as HTMLElement;
		fireEvent.click(within(rowA).getByLabelText('More actions'));
		const menuBtn = within(rowA).getByText('Move up');
		menuBtn.focus();
		expect(fireEvent.keyDown(menuBtn, { key: 'ArrowDown' })).toBe(true); // menu keys pass through
		fireEvent.keyDown(menuBtn, { key: 'Escape' });
		expect(queryByRole('group', { name: 'Row actions' })).toBeNull();
		expect(document.activeElement).toBe(rowA);
	});
});

it('moves on to the next row when the focused one is removed', () => {
	const removed = vi.fn();
	const root = tree();
	const view = render(<Outline root={root} mode="flow" onOp={removed} />);
	const rows = () => view.getAllByRole('treeitem');
	fireEvent.keyDown(rows()[1], { key: 'Backspace' });
	expect(removed).toHaveBeenLastCalledWith({ op: 'remove', id: 'r1' });
	view.rerender(
		<Outline root={{ ...root, children: root.children.slice(1) }} mode="flow" onOp={removed} />
	);
	expect(rows()[1]).toHaveFocus();
	fireEvent.keyDown(rows()[1], { key: 'Delete' });
	view.rerender(<Outline root={{ ...root, children: [] }} mode="flow" onOp={removed} />);
	expect(rows()[0]).toHaveFocus();
});

it.each(['free', 'grid'] as const)('has no main column in %s mode until it is used', (mode) => {
	const root = tree();
	const view = render(<Outline root={root} mode={mode} />);
	expect(screen.getByText('Main column')).toBeVisible();
	expect(screen.getByText('Rows and columns')).toBeVisible();
	view.rerender(<Outline root={{ ...root, children: [] }} mode={mode} />);
	expect(screen.queryByText('Main column')).toBeNull();
	expect(screen.queryByText('Rows and columns')).toBeNull();
});
