import type { ReactNode } from 'react';
import { Section } from '../kit';
import { isOpen, rememberOpen } from './remembered';

/** A `Section` that stays open or closed from one selection, and one session, to the next. */
export default function Part({
	title,
	meta,
	startOpen,
	children
}: {
	title: string;
	meta?: ReactNode;
	startOpen?: boolean;
	children: ReactNode;
}) {
	return (
		<Section
			title={title}
			meta={meta}
			defaultOpen={isOpen(title, startOpen)}
			onToggle={(open) => rememberOpen(title, open)}
		>
			{children}
		</Section>
	);
}
