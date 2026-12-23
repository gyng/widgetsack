// GroupFrame — the single interactive surface for a placed group ("grouped"/custom widget) on the
// floating layer. The group already renders as one absolute CSS box (its composed children, a
// FlowNode, passed as `children`); this frame makes it behave like ONE widget: select, move, resize and
// drop into the layout as a unit. It carries no WidgetInstance — its `id` IS the group leaf id, so
// selection + the multi-select group-drag wiring treat it as one.
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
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
	suppressContextMenu?: () => boolean;
} & Pick<
	DragCallbacks,
	'onChange' | 'onCommit' | 'onCancel' | 'onSelect' | 'onSuppressContextMenu'
>;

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
	onSuppressContextMenu,
	suppressContextMenu
}: Props) {
	const { action, bind } = useWidgetDrag({
		id,
		rect,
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
		onContextMenu?.({ id, x: e.clientX, y: e.clientY });
	};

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
						{...bind('move')}
					/>
					{HANDLES.map((handle) => (
						<button
							key={handle}
							type="button"
							className={`handle ${handle}`}
							aria-label={`Resize ${handle}`}
							{...bind(handle)}
						/>
					))}
				</>
			)}
		</div>
	);
}
