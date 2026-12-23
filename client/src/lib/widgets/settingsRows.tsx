// Rows shared by the Settings and Plugins pages, on top of the Studio kit: a fact, a list line with
// its actions, a sensor id that copies on click, a nested section, and one-at-a-time page sections.
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { copyToClipboard } from '../overlay';
import { Item, Section } from '../studio/kit';
import './settingsRows.css';

/** A setting-shaped row that shows something instead of asking for it. */
export function Fact({
	label,
	help,
	children
}: {
	label: ReactNode;
	help?: ReactNode;
	children: ReactNode;
}) {
	return (
		<div className="st-field st-fact">
			<span>{label}</span>
			<span>{children}</span>
			{help && <span className="st-help">{help}</span>}
		</div>
	);
}

export function Lines({ scroll, ...rest }: ComponentProps<'ul'> & { scroll?: boolean }) {
	return <ul className="st-lines" data-scroll={scroll} {...rest} />;
}

/** One list line that is not itself a button. `controlId` makes its name the label of that control. */
export function Line({
	name,
	meta,
	actions,
	end,
	controlId,
	...rest
}: ComponentProps<'li'> & {
	name: ReactNode;
	meta?: ReactNode;
	actions?: ReactNode;
	end?: ReactNode;
	controlId?: string;
}) {
	const text = <span className="st-item-name">{name}</span>;
	return (
		<li className="st-item" {...rest}>
			{controlId ? (
				<label className="st-item-main" htmlFor={controlId}>
					{text}
				</label>
			) : (
				<div className="st-item-main">{text}</div>
			)}
			{actions && <span className="st-item-actions">{actions}</span>}
			{(meta || end) && (
				<span className="st-line-end">
					{meta && <span className="st-item-meta">{meta}</span>}
					{end}
				</span>
			)}
		</li>
	);
}

/** A bindable sensor id: click the line to copy it. */
export function CopyLine({ id, name, meta }: { id: string; name: ReactNode; meta?: ReactNode }) {
	const [copied, setCopied] = useState(false);
	useEffect(() => {
		if (!copied) return;
		const timer = setTimeout(() => setCopied(false), 1500);
		return () => clearTimeout(timer);
	}, [copied]);
	return (
		<li>
			<Item
				name={name}
				meta={copied ? 'Copied' : meta}
				title={`Copy ${id}`}
				aria-label={`Copy sensor id ${id}`}
				onClick={() => void copyToClipboard(id).then(setCopied)}
			/>
		</li>
	);
}

/** A section inside a page section. Muted, so it does not read as the next page section. */
export function SubSection({ title, ...rest }: ComponentProps<typeof Section>) {
	return <Section title={<span className="st-mute">{title}</span>} {...rest} />;
}

/** A page section whose owner decides which one is open. */
export function PageSection({ id, ...rest }: ComponentProps<typeof Section> & { id: string }) {
	return (
		<div data-section={id}>
			<Section {...rest} />
		</div>
	);
}

/** Keeps the open section in view. Opened from elsewhere, it moves to the top of the page; opened by a
 *  click, only its heading is kept visible, because another section may have closed above it. */
export function useOpenSection(open: string) {
	const root = useRef<HTMLDivElement>(null);
	const clicked = useRef<string | null>(null);
	useEffect(() => {
		const byClick = clicked.current === open;
		clicked.current = null;
		const section = root.current?.querySelector(`[data-section="${CSS.escape(open)}"]`);
		if (byClick) section?.querySelector('button')?.scrollIntoView({ block: 'nearest' });
		else section?.scrollIntoView({ block: 'start' });
	}, [open]);
	const markClicked = (id: string) => {
		clicked.current = id;
	};
	return { root, markClicked };
}
