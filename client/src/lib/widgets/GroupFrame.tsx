// GroupFrame — the single interactive surface for a placed group ("grouped"/custom widget) on the
// floating layer. The group already renders as one absolute CSS box (its composed children, a
// FlowNode, passed as `children`); this frame makes it behave like ONE widget: select, move, resize and
// drop into the layout as a unit. It carries no WidgetInstance — its `id` IS the group leaf id, so
// selection + the multi-select group-drag wiring treat it as one.
import type {
	KeyboardEvent as ReactKeyboardEvent,
	MouseEvent as ReactMouseEvent,
	ReactNode
} from 'react';
import { contextMenuAnchor } from './canvas/menuPosition';
import { selectionRequest } from './canvas/selectionRequest';
import type { Rect } from '../core/layout';
import { HANDLES, useWidgetDrag, type DragCallbacks } from './canvas/useWidgetDrag';

type Props = {
	id: string; // the group leaf id (== selectId)
	rect: Rect; // absolute box (floatingGroupBox)
	name?: string;
	defId?: string;
	editMode?: boolean;
	selected?: boolean;
	multi?: boolean; // part of a multi-selection → focal dashed outline (see WidgetHost)
	highlighted?: boolean;
	grid?: number;
	scale?: number;
	children?: ReactNode; // the group's composed FlowNode
	onContextMenu?: (e: { id: string; x: number; y: number }) => void;
	onHover?: (id: string | null) => void;
	onOpen?: (id: string, part?: string) => void;
	suppressContextMenu?: () => boolean;
} & Pick<
	DragCallbacks,
	'onChange' | 'onCommit' | 'onCancel' | 'onSelect' | 'onSuppressContextMenu'
>;

/** The part of group `id` that is among `elements`, topmost first: its own id, without the group's. */
export function partAt(elements: readonly Element[], id: string): string | undefined {
	for (const el of elements) {
		const at = el.closest<HTMLElement>('[data-id]')?.dataset.id;
		if (at?.startsWith(`${id}/`)) return at.slice(id.length + 1).split('/')[0];
	}
	return undefined;
}

export default function GroupFrame({
	id,
	rect,
	name,
	defId,
	editMode = false,
	selected = false,
	multi = false,
	highlighted = false,
	grid = 8,
	scale = 1,
	children,
	onChange,
	onCommit,
	onCancel,
	onSelect,
	onContextMenu,
	onHover,
	onOpen,
	onSuppressContextMenu,
	suppressContextMenu
}: Props) {
	const { action, bind } = useWidgetDrag({
		id,
		rect,
		editMode,
		selected,
		grid,
		scale,
		onChange,
		onCommit,
		onCancel,
		onSelect,
		onSuppressContextMenu
	});

	const handleContextMenu = (e: ReactMouseEvent) => {
		if (!editMode) return;
		e.preventDefault();
		e.stopPropagation();
		if (suppressContextMenu?.()) return;
		onSelect?.({ id });
		const at = contextMenuAnchor(e, e.currentTarget.getBoundingClientRect());
		onContextMenu?.({ id, x: at.x, y: at.y });
	};
	// One tab stop per group, as for a widget: Enter or Space selects it, and Enter then opens it.
	const handleOverlayKey = (e: ReactKeyboardEvent) => {
		if (e.key !== 'Enter' && e.key !== ' ') return;
		e.preventDefault();
		if (e.key === 'Enter' && selected && !multi && onOpen) onOpen(id);
		else onSelect?.(selectionRequest(id, e));
	};
	const open = (e: ReactMouseEvent) =>
		onOpen?.(id, partAt(document.elementsFromPoint(e.clientX, e.clientY), id));

	const cls = ['widget', 'floating-group'];
	if (editMode) cls.push('editable');
	if (selected) cls.push('selected');
	if (multi) cls.push('multi-member');
	if (highlighted) cls.push('hl');
	if (action !== null) cls.push('active');

	return (
		<div
			data-id={id}
			data-group=""
			data-def={defId}
			className={cls.join(' ')}
			style={{
				position: 'absolute',
				left: `${rect.x}px`,
				top: `${rect.y}px`,
				width: `${rect.w}px`,
				height: `${rect.h}px`,
				boxSizing: 'border-box'
			}}
			onContextMenu={handleContextMenu}
			onMouseEnter={onHover ? () => onHover(id) : undefined}
			onMouseLeave={onHover ? () => onHover(null) : undefined}
		>
			{children}
			{editMode && (
				<>
					<button
						type="button"
						className="drag-overlay"
						aria-label={`Move ${name ?? 'group'} widget`}
						title={onOpen && 'Double-click to edit its parts'}
						{...bind('move')}
						onDoubleClick={open}
						onKeyDown={handleOverlayKey}
					/>
					{HANDLES.map((handle) => (
						<button
							key={handle}
							type="button"
							className={`handle ${handle}`}
							aria-label={`Resize ${handle}`}
							tabIndex={selected ? 0 : -1}
							{...bind(handle)}
						/>
					))}
				</>
			)}
		</div>
	);
}
