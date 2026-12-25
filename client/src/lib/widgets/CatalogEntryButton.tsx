import { useId, useState, type DragEventHandler, type ReactNode, type Ref } from 'react';
import { Action, Item } from '../studio/kit';
import { keepInView } from './keepInView';
import PaletteThumb from './PaletteThumb';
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
	styles = [],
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
	/** Rows for its other styles, opened under it. */
	styles?: ReactNode[];
	buttonRef?: Ref<HTMLButtonElement>;
	hasPopup?: 'dialog';
	onActivate: () => void;
	onDragStart?: DragEventHandler<HTMLButtonElement>;
	showPreview: (spec: PalettePreviewSpec, el: HTMLElement) => void;
	hidePreview: () => void;
}) {
	const [open, setOpen] = useState(false);
	const moreId = useId();
	const expands = !!more || styles.length > 0;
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
				// With a sample under the row, a second one beside its name says nothing new.
				thumb={!sample && <PaletteThumb type={spec.type} node={spec.node} size={spec.size} />}
				actions={
					expands ? (
						<>
							{!more && action}
							<Action
								tone="quiet"
								// Stays in view: it says there is more than the row shows.
								data-keep={styles.length > 0 || undefined}
								aria-label={
									styles.length
										? `${styles.length} more like ${spec.label}`
										: `More actions for ${spec.label}`
								}
								aria-expanded={open}
								aria-controls={open ? moreId : undefined}
								onClick={() => setOpen(!open)}
							>
								{styles.length ? `${styles.length} more` : 'More'}
							</Action>
						</>
					) : (
						action
					)
				}
			/>
			{sample}
			{expands && open && (
				<div
					ref={keepInView}
					id={moreId}
					role="group"
					aria-label={styles.length ? `More like ${spec.label}` : `${spec.label} actions`}
				>
					{more && <div className="st-more">{more}</div>}
					{styles.length > 0 && <div className="st-styles">{styles}</div>}
				</div>
			)}
		</>
	);
	return sample ? <div className="st-tile">{row}</div> : row;
}
