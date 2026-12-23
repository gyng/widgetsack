import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Head } from './kit';
import { useFocusTrap } from '../widgets/canvas/useFocusTrap';

/** A small modal: focus moves in, stays in, and returns to where it came from. Escape closes it. */
export default function Dialog({
	title,
	focus = 'button',
	returnTo,
	onClose,
	children
}: {
	title: string;
	/** Selector of the control that takes focus first. */
	focus?: string;
	/** The control that opened this, for browsers that do not focus a clicked button. */
	returnTo?: RefObject<HTMLElement | null>;
	onClose: () => void;
	children: ReactNode;
}) {
	const dialog = useRef<HTMLDivElement>(null);
	const titleId = useId();
	const { onKeyDown } = useFocusTrap(dialog, true);
	useEffect(() => {
		const opener = returnTo?.current ?? (document.activeElement as HTMLElement);
		dialog.current!.querySelector<HTMLElement>(focus)!.focus();
		return () => opener.focus();
	}, [focus, returnTo]);
	return createPortal(
		<div className="st st-dialog-back">
			<div
				ref={dialog}
				className="st-dialog"
				role="dialog"
				aria-modal="true"
				aria-labelledby={titleId}
				onKeyDown={(event) => {
					if (event.key === 'Escape' && !event.defaultPrevented) {
						event.preventDefault();
						event.stopPropagation();
						onClose();
					} else onKeyDown(event);
				}}
			>
				<Head title={<span id={titleId}>{title}</span>} />
				{children}
			</div>
		</div>,
		document.body
	);
}
