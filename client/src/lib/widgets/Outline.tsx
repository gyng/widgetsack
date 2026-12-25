// The Layout column: what is on this monitor, as an indented tree of the flow `root` plus the floating
// layer. Structural editing only — select, reorder, reparent, snap / float, remove, and add
// containers. All changes go up as a single `op` event; the editor applies them via core/layoutEdit.
// It returns content only: the parent draws the column (Studio) or the floating panel (desktop).
//
// Keyboard: a WAI-ARIA tree with a roving tabindex — ONE tab stop (the focused row), then
// ArrowUp/Down move between rows, Home/End jump, ArrowLeft/Right collapse/expand a container (or
// move to its parent / first child), Enter or Space selects. Alt+Arrow runs the structural moves
// (up/down/out/in) so they stay keyboard-reachable while the row's own buttons are mouse-only;
// Delete removes the focused row and the Menu key / Shift+F10 opens its More actions.
import type { LayoutMode } from '../core/layoutTree';
import { sensorName } from '../core/sensorNames';
import {
	memo,
	useEffect,
	useMemo,
	useRef,
	useState,
	type DragEvent as ReactDragEvent,
	type KeyboardEvent as ReactKeyboardEvent,
	type MouseEvent as ReactMouseEvent,
	type ReactNode
} from 'react';
import {
	isContainer,
	isGroup,
	type Container,
	type LayoutNode,
	type Leaf
} from '../core/layoutTree';
import { findNode, findParent, outlineRows, type OutlineRow } from '../core/layoutEdit';
import { KIND_NAME, nodeName } from '../core/nodeName';
import type { LayoutOp } from './ops';
import { showIfCut, Action, Head, Note, Section } from '../studio/kit';
import './leftColumn.css';
import { keepInView } from './keepInView';
import { catalogDrag } from './canvas/catalogDrag';
import { contextMenuAnchor } from './canvas/menuPosition';

type Props = {
	root: Container;
	/** The title area. Without one the column is titled after the scope, or "Layout". */
	header?: ReactNode;
	floating?: Leaf[];
	selectedId?: string | null;
	/** Every selected id, when there are several. */
	selected?: ReadonlySet<string>;
	// Cross-highlight (studio): the id hovered on the stage glows its row here; hovering a row here
	// reports back via onHover so the editor glows the matching widget/container.
	hoverId?: string | null;
	onHover?: (id: string | null) => void;
	showIds?: boolean;
	// The custom widget being designed, when the tree is scoped to it and not to the monitor layout.
	mode?: LayoutMode;
	scopeLabel?: string;
	onOp?: (op: LayoutOp) => void;
	// Right-click on a ROW opens the same node context menu as right-clicking the widget on the
	// stage (the editor supplies the handler and owns the menu). Only rows claim the event — the
	// rest of the panel keeps the native menu (text fields keep copy/paste). Absent (overlay /
	// preview) → rows stay native too.
	onNodeContextMenu?: (e: { id: string; x: number; y: number }) => void;
};

// Which rows a collapsed set hides: a row is hidden when its parent is collapsed OR hidden itself.
// Rows arrive in DFS order (parents before children), so one pass suffices. Pure (exported for tests).
export function visibleRows(rows: OutlineRow[], collapsed: ReadonlySet<string>): OutlineRow[] {
	const hidden = new Set<string>();
	const out: OutlineRow[] = [];
	for (const r of rows) {
		if (collapsed.has(r.parentId) || hidden.has(r.parentId)) hidden.add(r.node.id);
		else out.push(r);
	}
	return out;
}

type RowDrop = 'before' | 'after' | 'inside';

/** The slot a drop on `node`'s row means. The index leaves out the row being moved. */
export function rowSlot(
	root: Container,
	node: LayoutNode,
	at: RowDrop,
	moving: string | null
): { containerId: string; index: number } {
	const parent = at === 'inside' ? null : findParent(root, node.id);
	const into = parent ?? (node as Container);
	const siblings = into.children.filter((child) => child.id !== moving);
	if (!parent) return { containerId: into.id, index: siblings.length };
	const index = siblings.findIndex((child) => child.id === node.id);
	return { containerId: into.id, index: at === 'before' ? index : index + 1 };
}

function Outline({
	root,
	header,
	floating = [],
	selectedId = null,
	selected,
	hoverId = null,
	onHover,
	showIds = false,
	scopeLabel,
	mode = 'free',
	onOp,
	onNodeContextMenu
}: Props) {
	const op = (o: LayoutOp) => onOp?.(o);
	// In a grid there is no main column, unless something is still in it.
	// Rows and columns only show once they are in use, or are how the layout works.
	const hasFlow = mode === 'flow' || root.children.length > 0;
	const hoverProps = (id: string) =>
		onHover ? { onMouseEnter: () => onHover(id), onMouseLeave: () => onHover(null) } : undefined;
	const ctxProps = (id: string) =>
		onNodeContextMenu
			? {
					onContextMenu: (e: ReactMouseEvent) => {
						e.preventDefault();
						// A keyboard-initiated contextmenu (Menu key / Shift+F10 on the focused row) has no
						// pointer position — anchor the menu at the row instead of the window corner.
						const at = contextMenuAnchor(e, e.currentTarget.getBoundingClientRect());
						onNodeContextMenu({ id, x: at.x, y: at.y });
					}
				}
			: undefined;

	const rows = useMemo(() => outlineRows(root), [root]);

	// Collapsed containers (their descendants are hidden). Toggled by the row's + / – or ←/→.
	const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
	const toggleCollapsed = (id: string, next?: boolean) =>
		setCollapsed((prev) => {
			const c = new Set(prev);
			const want = next ?? !c.has(id);
			if (want) c.add(id);
			else c.delete(id);
			return c;
		});
	const shown = useMemo(() => visibleRows(rows, collapsed), [rows, collapsed]);
	// Every focusable row id in visual order: the floating widgets, the root, then its visible rows.
	const order = useMemo(
		() => [...floating.map((f) => f.id), root.id, ...shown.map((r) => r.node.id)],
		[root.id, shown, floating]
	);
	const byId = useMemo(() => {
		const m = new Map<string, OutlineRow>();
		for (const r of rows) m.set(r.node.id, r);
		return m;
	}, [rows]);

	// Roving tabindex: exactly one row is a tab stop — the selected row when it is visible, else the
	// last row the user moved to, else the root. Selection changes re-home it (store-previous idiom).
	const [focusId, setFocusId] = useState<string>(selectedId ?? root.id);
	const [prevSelected, setPrevSelected] = useState(selectedId);
	if (selectedId !== prevSelected) {
		setPrevSelected(selectedId);
		if (selectedId) {
			setFocusId(selectedId);
			// A selection made on the stage must be visible here: open whatever it sits in.
			const above: string[] = [];
			for (let r = byId.get(selectedId); r; r = byId.get(r.parentId)) above.push(r.parentId);
			if (above.some((id) => collapsed.has(id)))
				setCollapsed(new Set([...collapsed].filter((id) => !above.includes(id))));
		}
	}
	const tabStop = order.includes(focusId) ? focusId : root.id;
	const rowEls = useRef(new Map<string, HTMLElement>());
	const rowRef = (id: string) => (el: HTMLElement | null) => {
		if (el) rowEls.current.set(id, el);
		else rowEls.current.delete(id);
	};
	// Selected on the canvas: bring its row into view, and close the actions of the one before.
	useEffect(() => {
		setMenuFor((open) => (open === selectedId ? open : null));
		if (selectedId) rowEls.current.get(selectedId)?.scrollIntoView({ block: 'nearest' });
	}, [selectedId]);
	const moveFocus = (id: string) => {
		setFocusId(id);
		rowEls.current.get(id)?.focus();
	};

	// Removing the focused row moves on to the one that takes its place.
	const refocus = useRef<number | null>(null);
	useEffect(() => {
		if (refocus.current === null) return;
		moveFocus(order[Math.min(refocus.current, order.length - 1)]);
		refocus.current = null;
	}, [order]);

	// The one row whose More actions (up / down / out / in / float / snap / remove) are open under it.
	const [menuFor, setMenuFor] = useState<string | null>(null);
	const closeMenu = () => setMenuFor(null);
	// More opened from the keyboard moves focus onto its first enabled action once it has rendered (the
	// row's buttons are tabIndex -1, so nothing else would put the keyboard inside it).
	const focusMenuFor = useRef<string | null>(null);
	useEffect(() => {
		if (!menuFor || focusMenuFor.current !== menuFor) return;
		focusMenuFor.current = null;
		rowEls.current
			.get(menuFor)
			?.querySelector<HTMLButtonElement>('[data-row-actions] button:not(:disabled)')
			?.focus();
	}, [menuFor]);

	function onRowKeyDown(e: ReactKeyboardEvent, id: string) {
		// Keys typed inside the open actions belong to them (Escape closes; the rest is native button handling).
		if ((e.target as HTMLElement).closest('[data-row-actions]')) {
			if (e.key === 'Escape') {
				e.preventDefault();
				e.stopPropagation();
				closeMenu();
				rowEls.current.get(id)?.focus();
			}
			return;
		}
		const i = order.indexOf(id);
		const row = byId.get(id);
		const node: LayoutNode =
			id === root.id ? root : (row?.node ?? floating.find((f) => f.id === id)!);
		const container = isContainer(node) ? node : null;
		let handled = true;
		if (e.altKey) {
			// Alt+Arrow = the structural moves (the More actions, keyboard-reachable).
			if (!row) return;
			if (e.key === 'ArrowUp' && row.index > 0) op({ op: 'moveUp', id });
			else if (e.key === 'ArrowDown' && row.index < row.siblingCount - 1)
				op({ op: 'moveDown', id });
			else if (e.key === 'ArrowLeft' && row.parentId !== root.id) op({ op: 'outdent', id });
			else if (e.key === 'ArrowRight' && row.index > 0) op({ op: 'indent', id });
			else handled = false;
		} else
			switch (e.key) {
				case 'ArrowDown':
					if (i < order.length - 1) moveFocus(order[i + 1]);
					break;
				case 'ArrowUp':
					if (i > 0) moveFocus(order[i - 1]);
					break;
				case 'Home':
					moveFocus(order[0]);
					break;
				case 'End':
					moveFocus(order[order.length - 1]);
					break;
				case 'ArrowRight':
					// Expand a collapsed container; an expanded one moves into its first child.
					if (container && container.children.length) {
						if (collapsed.has(id)) toggleCollapsed(id, false);
						else moveFocus(container.children[0].id);
					}
					break;
				case 'ArrowLeft':
					// Collapse an expanded container; otherwise move to the parent. The root (always
					// expanded) and floating rows have no parent: a no-op there.
					if (row && container && container.children.length && !collapsed.has(id))
						toggleCollapsed(id, true);
					else if (row) moveFocus(row.parentId);
					break;
				case 'Enter':
				case ' ':
					op({ op: 'select', id });
					break;
				case 'Delete':
				case 'Backspace':
					// The root can't be removed: leave the key to the studio's own bindings there.
					if (id === root.id) handled = false;
					else {
						refocus.current = i;
						op({ op: 'remove', id });
					}
					break;
				case 'ContextMenu':
				case 'F10':
					// Open the row's More actions (tree rows only: on the root and floating rows the native
					// contextmenu event, and the editor menu it opens, still gets through).
					if (row && (e.key === 'ContextMenu' || e.shiftKey)) {
						focusMenuFor.current = id;
						setMenuFor(id);
					} else handled = false;
					break;
				default:
					handled = false;
			}
		if (handled) {
			e.preventDefault();
			// Keep the arrows from ALSO reaching the studio's global nudge / navigation bindings.
			e.stopPropagation();
		}
	}

	// A container that fills a grid's cell is that cell.
	const gridIds = useMemo(() => {
		const nodes = [root as LayoutNode, ...rows.map((r) => r.node)];
		return new Set(nodes.filter((n) => isContainer(n) && n.kind === 'grid').map((n) => n.id));
	}, [root, rows]);

	// How many rows share a name: only those need their sensor beside it to be told apart.
	const nameCount = useMemo(() => {
		const counts = new Map<string, number>();
		for (const node of [...rows.map((r) => r.node), ...floating]) {
			const name = nodeName(node);
			counts.set(name, (counts.get(name) ?? 0) + 1);
		}
		return counts;
	}, [rows, floating]);
	const hintOf = (node: LayoutNode): string | undefined => {
		if (showIds) return node.id;
		if (isContainer(node) || isGroup(node.unit)) return undefined;
		const { sensor } = node.unit;
		if (!sensor || nameCount.get(nodeName(node))! < 2) return undefined;
		return sensorName(sensor) ?? sensor;
	};

	// Drag a row, or something from the catalog, to where it should go: the top or bottom of a row puts it
	// before or after, the middle of a container puts it inside. The same rules as on the canvas.
	const [dropMark, setDropMark] = useState<{ id: string; at: RowDrop } | null>(null);
	const draggedRow = useRef<string | null>(null);

	function onRowDragStart(e: ReactDragEvent, id: string) {
		draggedRow.current = id;
		e.dataTransfer.setData('text/x-node-id', id);
		e.dataTransfer.effectAllowed = 'move';
	}
	const rowDrop = (e: ReactDragEvent, node: LayoutNode): RowDrop | null => {
		const dragged = catalogDrag(e) ? null : draggedRow.current;
		if (!dragged && !catalogDrag(e)) return null;
		if (dragged === node.id) return null;
		const moving = dragged && findNode(root, dragged);
		// A container cannot go inside itself.
		if (moving && isContainer(moving) && findNode(moving, node.id)) return null;
		const box = e.currentTarget.getBoundingClientRect();
		const part = (e.clientY - box.top) / box.height;
		if (node.id === root.id) return 'inside';
		if (isContainer(node)) return part < 0.25 ? 'before' : part > 0.75 ? 'after' : 'inside';
		return part < 0.5 ? 'before' : 'after';
	};
	function onRowDragOver(e: ReactDragEvent, node: LayoutNode) {
		const at = rowDrop(e, node);
		if (!at) {
			setDropMark(null);
			return;
		}
		e.preventDefault();
		e.dataTransfer.dropEffect = catalogDrag(e) ? 'copy' : 'move';
		if (dropMark?.id !== node.id || dropMark.at !== at) setDropMark({ id: node.id, at });
	}
	function onRowDrop(e: ReactDragEvent, node: LayoutNode) {
		const at = rowDrop(e, node);
		const item = catalogDrag(e)?.item;
		const id = draggedRow.current;
		setDropMark(null);
		if (!at) return;
		e.preventDefault();
		const slot = rowSlot(root, node, at, item ? null : id);
		if (item) op({ op: 'placeNew', item, to: { parentId: slot.containerId, index: slot.index } });
		// Without an item, only a dragged row has somewhere to go.
		else op({ op: 'reparent', id: id!, ...slot });
	}

	// A row action. Mouse-only (tabIndex -1): the row itself is the tab stop and the keyboard path is
	// Alt+Arrow / Enter / Delete / the Menu key, so the tree costs one stop, not one per button.
	const act = (label: string, o: LayoutOp, opts: { danger?: boolean; disabled?: boolean } = {}) => (
		<Action
			tone={opts.danger ? 'danger' : 'quiet'}
			disabled={opts.disabled}
			tabIndex={-1}
			onClick={() => {
				closeMenu();
				op(o);
			}}
		>
			{label}
		</Action>
	);

	// One row: the root (muted, like a group label), a tree row (`r`), or a floating widget.
	const renderRow = (node: LayoutNode, r?: OutlineRow) => {
		const { id } = node;
		const isRoot = id === root.id;
		const inGrid = r && isContainer(node) && gridIds.has(r.parentId);
		const name = isRoot
			? `Main ${KIND_NAME[root.kind].toLowerCase()}`
			: inGrid
				? `Cell ${r.index + 1}`
				: nodeName(node);
		const hint = hintOf(node);
		const branch = isContainer(node) && node.children.length > 0;
		const isCollapsed = collapsed.has(id);
		const menuOpen = menuFor === id;
		return (
			<div
				key={id}
				ref={rowRef(id)}
				className="st-item"
				data-on={selectedId === id || !!selected?.has(id)}
				data-hover={hoverId === id}
				data-quiet={isRoot}
				data-drop={dropMark?.id === id ? dropMark.at : undefined}
				role="treeitem"
				aria-level={r ? r.depth + 2 : 1}
				aria-posinset={r && r.index + 1}
				aria-setsize={r?.siblingCount}
				aria-selected={selectedId === id || !!selected?.has(id)}
				aria-expanded={branch ? !isCollapsed : undefined}
				tabIndex={tabStop === id ? 0 : -1}
				onKeyDown={(e) => onRowKeyDown(e, id)}
				{...(isRoot
					? undefined
					: {
							draggable: true,
							onDragStart: (e: ReactDragEvent) => onRowDragStart(e, id),
							onDragEnd: () => {
								draggedRow.current = null;
								setDropMark(null);
							}
						})}
				{...(isRoot || r
					? {
							onDragOver: (e: ReactDragEvent) => onRowDragOver(e, node),
							onDrop: (e: ReactDragEvent) => onRowDrop(e, node),
							onDragLeave: () => setDropMark(null)
						}
					: undefined)}
				{...hoverProps(id)}
				{...ctxProps(id)}
			>
				<button
					type="button"
					className="st-item-main"
					style={r?.depth ? { paddingLeft: 8 + 16 * Math.min(r.depth, 6) } : undefined}
					tabIndex={-1}
					onClick={() => op({ op: 'select', id })}
				>
					<span className="st-item-name" onMouseEnter={showIfCut}>
						{name}
					</span>
					{hint && (
						<span className="st-item-meta" onMouseEnter={showIfCut}>
							{hint}
						</span>
					)}
				</button>
				{r && branch && (
					<button
						type="button"
						className={`st-twist ${isCollapsed ? 'st-item-meta' : 'st-item-actions'}`}
						aria-label={isCollapsed ? 'Expand' : 'Collapse'}
						tabIndex={-1}
						onClick={() => toggleCollapsed(id)}
					>
						{isCollapsed ? '+' : '–'}
					</button>
				)}
				{!isRoot && (
					<span className="st-item-actions">
						<Action
							tone="quiet"
							aria-label="More actions"
							aria-expanded={menuOpen}
							tabIndex={-1}
							onClick={() => setMenuFor(menuOpen ? null : id)}
						>
							More
						</Action>
					</span>
				)}
				{menuOpen && (
					<div
						ref={keepInView}
						className="st-more"
						data-row-actions
						role="group"
						aria-label="Row actions"
					>
						{r ? (
							<>
								{act('Move up', { op: 'moveUp', id }, { disabled: r.index === 0 })}
								{act(
									'Move down',
									{ op: 'moveDown', id },
									{ disabled: r.index === r.siblingCount - 1 }
								)}
								{act('Move out', { op: 'outdent', id }, { disabled: r.parentId === root.id })}
								{act('Move in', { op: 'indent', id }, { disabled: r.index === 0 })}
								{mode === 'free' && !isContainer(node) && act('Place freely', { op: 'float', id })}
							</>
						) : (
							mode === 'free' && act('Move into main column', { op: 'dock', id })
						)}
						{act('Remove', { op: 'remove', id }, { danger: true })}
					</div>
				)}
			</div>
		);
	};

	return (
		<>
			{header || <Head title={scopeLabel ?? 'Widgets'} />}
			<div className="st-scroll">
				<div className="st-tree" role="tree" aria-label="Layout outline">
					{floating.length > 0 && (
						<div className="st-outdent" role="group" aria-label="Floating widgets">
							{floating.map((leaf) => renderRow(leaf))}
						</div>
					)}
					{hasFlow && renderRow(root)}
					{shown.map((r) => renderRow(r.node, r))}
				</div>
				{!rows.length && !floating.length && <Note>Nothing here yet. Add a widget to start.</Note>}
				{hasFlow && (
					<Section title="Rows and columns">
						<Note>
							Widgets in the main column line up by themselves. Rows, columns and grids divide it.
						</Note>
						<div className="st-spread">
							<Action onClick={() => op({ op: 'addContainer', kind: 'row' })}>Add row</Action>
							<Action onClick={() => op({ op: 'addContainer', kind: 'col' })}>Add column</Action>
							<Action onClick={() => op({ op: 'addContainer', kind: 'grid' })}>Add grid</Action>
						</div>
					</Section>
				)}
			</div>
		</>
	);
}

// Memoized: the Outline re-renders on every editor render (hover, selection, drag) even though its
// props rarely change. Memo so a pointer move on the stage only repaints the two affected rows via
// the hoverId prop diff, not the whole tree. Props are stable (root memo + editor useCallback'd).
export default memo(Outline);
