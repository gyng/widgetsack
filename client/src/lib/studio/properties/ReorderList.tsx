// A compact list whose items open in place, one at a time. An open item can be moved and removed; any
// item can be dragged to another place.
import { useRef, useState, type ReactNode } from 'react';
import { Action, Actions, Item } from '../kit';

export type ReorderItem = { id: string; name: string; meta?: ReactNode };

export default function ReorderList({
	label,
	noun,
	items,
	open,
	onOpen,
	onMove,
	onRemove,
	children
}: {
	label: string;
	/** What one item is called in its actions. */
	noun: string;
	items: ReorderItem[];
	open: string | null;
	onOpen: (id: string | null) => void;
	onMove: (id: string, index: number) => void;
	onRemove: (id: string) => void;
	/** The settings of the open item. */
	children: (id: string) => ReactNode;
}) {
	const [over, setOver] = useState<string | null>(null);
	const dragged = useRef<string | null>(null);
	const endDrag = () => {
		dragged.current = null;
		setOver(null);
	};
	const from = items.findIndex(({ id }) => id === dragged.current);

	return (
		<ul className="st-readings" aria-label={label}>
			{items.map(({ id, name, meta }, i) => (
				<li
					key={id}
					data-drop={over === id && from !== i ? (from < i ? 'after' : 'before') : undefined}
					onDragOver={(e) => {
						if (dragged.current === null) return;
						e.preventDefault();
						setOver(id);
					}}
					onDrop={(e) => {
						if (dragged.current === null) return;
						e.preventDefault();
						if (from !== i) onMove(dragged.current, i);
						endDrag();
					}}
				>
					<Item
						name={name}
						meta={meta}
						on={open === id}
						aria-expanded={open === id}
						draggable
						onDragStart={() => {
							dragged.current = id;
						}}
						onDragEnd={endDrag}
						onClick={() => onOpen(open === id ? null : id)}
					/>
					{open === id && (
						<div className="st-sub" role="group" aria-label={name}>
							{children(id)}
							<Actions>
								<Action
									tone="quiet"
									aria-label={`Move ${noun} up`}
									disabled={i === 0}
									onClick={() => onMove(id, i - 1)}
								>
									Up
								</Action>
								<Action
									tone="quiet"
									aria-label={`Move ${noun} down`}
									disabled={i === items.length - 1}
									onClick={() => onMove(id, i + 1)}
								>
									Down
								</Action>
								<Action tone="quiet" aria-label={`Remove ${noun}`} onClick={() => onRemove(id)}>
									Remove
								</Action>
							</Actions>
						</div>
					)}
				</li>
			))}
		</ul>
	);
}
