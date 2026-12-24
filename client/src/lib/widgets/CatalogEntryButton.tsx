import { useId, useState, type DragEventHandler, type ReactNode, type Ref } from 'react';
import { Action, Item } from '../studio/kit';
import { keepInView } from './keepInView';
import type { PalettePreviewSpec } from './usePalettePreview';
import './leftColumn.css';

/** One catalog row: click to use it, hover or focus to see a sample, `more` opens under it. */
export default function CatalogEntryButton({
	spec,
	meta,
	ariaLabel,
	defId,
	on,
	sample,
	action,
	more,
	buttonRef,
	hasPopup,
	onActivate,
	onDragStart,
	showPreview,
	hidePreview
}: {
	spec: PalettePreviewSpec;
	/** A quiet word after the name. */
	meta?: string;
	ariaLabel: string;
	/** The saved widget this row stands for. */
	defId?: string;
	on?: boolean;
	/** A live sample shown under the row. */
	sample?: ReactNode;
	action?: ReactNode;
	more?: ReactNode;
	buttonRef?: Ref<HTMLButtonElement>;
	hasPopup?: 'dialog';
	onActivate: () => void;
	onDragStart?: DragEventHandler<HTMLButtonElement>;
	showPreview: (spec: PalettePreviewSpec, el: HTMLElement) => void;
	hidePreview: () => void;
}) {
	const [open, setOpen] = useState(false);
	const moreId = useId();
	const row = (
		<>
			<Item
				ref={buttonRef}
				data-row-def={defId}
				name={spec.label}
				meta={meta}
				on={on}
				aria-current={on || undefined}
				aria-haspopup={hasPopup}
				aria-label={ariaLabel}
				aria-description={[spec.desc, spec.hint].filter(Boolean).join(' — ')}
				draggable={onDragStart ? true : undefined}
				onDragStart={onDragStart}
				onClick={() => {
					hidePreview();
					onActivate();
				}}
				onMouseEnter={(e) => showPreview(spec, e.currentTarget.parentElement!)}
				onMouseLeave={hidePreview}
				onFocus={(e) => showPreview(spec, e.currentTarget.parentElement!)}
				onBlur={hidePreview}
				onKeyDown={(e) => {
					if (e.key === 'Escape') {
						e.preventDefault();
						hidePreview();
					}
				}}
				actions={
					more ? (
						<Action
							tone="quiet"
							aria-label={`More actions for ${spec.label}`}
							aria-expanded={open}
							aria-controls={open ? moreId : undefined}
							onClick={() => setOpen(!open)}
						>
							More
						</Action>
					) : (
						action
					)
				}
			/>
			{sample}
			{more && open && (
				<div
					ref={keepInView}
					id={moreId}
					className="st-more"
					role="group"
					aria-label={`${spec.label} actions`}
				>
					{more}
				</div>
			)}
		</>
	);
	return sample ? <div className="st-tile">{row}</div> : row;
}
