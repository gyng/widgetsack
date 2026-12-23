// The Studio kit: the few components every column and page is built from. Presentational only — props
// in, callbacks out. Styling lives in studio.css; a panel that needs a new look adds it there.
import { useId, useState, type ComponentProps, type ReactNode } from 'react';
import './studio.css';

/** A text button. `primary` is filled: at most one per view. */
export function Action({
	tone = 'normal',
	...rest
}: ComponentProps<'button'> & { tone?: 'normal' | 'quiet' | 'danger' | 'primary' }) {
	return <button type="button" className="st-action" data-tone={tone} {...rest} />;
}

/** A link inside a sentence, to another part of Studio. */
export function Link(props: ComponentProps<'button'>) {
	return <button type="button" className="st-link" {...props} />;
}

export function Actions({ children }: { children: ReactNode }) {
	return <div className="st-actions">{children}</div>;
}

/** The title of a column or page, with at most one or two actions on its right. */
export function Head({ title, children }: { title: ReactNode; children?: ReactNode }) {
	return (
		<div className="st-head">
			<h1 className="st-title">{title}</h1>
			{children}
		</div>
	);
}

/** Muted name above a run of rows. */
export function Label({ children }: { children: ReactNode }) {
	return <h2 className="st-label">{children}</h2>;
}

/** Quiet text. Errors interrupt a screen reader; `live` results are announced politely. */
export function Note({
	tone,
	live,
	children
}: {
	tone?: 'error' | 'ok';
	live?: boolean;
	children: ReactNode;
}) {
	return (
		<p
			className="st-note"
			data-tone={tone}
			role={tone === 'error' ? 'alert' : live ? 'status' : undefined}
		>
			{children}
		</p>
	);
}

/** One full-width list row: a main button, an optional quiet value, and actions shown on hover. */
export function Item({
	name,
	meta,
	on,
	quiet,
	indent,
	actions,
	...rest
}: Omit<ComponentProps<'button'>, 'name'> & {
	name: ReactNode;
	meta?: ReactNode;
	on?: boolean;
	quiet?: boolean;
	indent?: number;
	actions?: ReactNode;
}) {
	return (
		<div className="st-item" data-on={on} data-quiet={quiet} data-indent={indent || undefined}>
			<button type="button" className="st-item-main" {...rest}>
				<span className="st-item-name" title={typeof name === 'string' ? name : undefined}>
					{name}
				</span>
				{meta !== undefined && (
					<span className="st-item-meta" title={typeof meta === 'string' ? meta : undefined}>
						{meta}
					</span>
				)}
			</button>
			{actions && <span className="st-item-actions">{actions}</span>}
		</div>
	);
}

/** One setting: name on the left, control on the right. `stack` puts a wide control underneath. */
export function Field({
	label,
	help,
	dirty,
	stack,
	children
}: {
	label: ReactNode;
	help?: ReactNode;
	dirty?: boolean;
	stack?: boolean;
	children: ReactNode;
}) {
	return (
		<label className="st-field" data-dirty={dirty} data-stack={stack}>
			<span>{label}</span>
			{children}
			{help && <span className="st-help">{help}</span>}
		</label>
	);
}

export function Input({ code, ...rest }: ComponentProps<'input'> & { code?: boolean }) {
	return <input type="text" className="st-input" data-code={code} spellCheck={false} {...rest} />;
}

export function TextArea({ code, ...rest }: ComponentProps<'textarea'> & { code?: boolean }) {
	return <textarea className="st-input" data-code={code} spellCheck={false} {...rest} />;
}

/** A short field with its name inside it (x, y, w, h). Put two in a `Pair`. */
export function InsetInput({ label, ...rest }: ComponentProps<'input'> & { label: string }) {
	return (
		<label className="st-inset">
			<span>{label}</span>
			<Input {...rest} />
		</label>
	);
}

export function Pair({ children }: { children: ReactNode }) {
	return <div className="st-pair">{children}</div>;
}

export function Switch(props: Omit<ComponentProps<'input'>, 'type'>) {
	return <input {...props} type="checkbox" className="st-switch" />;
}

/** A slider with its value beside it. */
export function Range({ readout, ...rest }: ComponentProps<'input'> & { readout: ReactNode }) {
	return (
		<span className="st-range">
			<input type="range" {...rest} />
			<output>{readout}</output>
		</span>
	);
}

/** Text for screen readers only. */
export function Hidden({ children }: { children: ReactNode }) {
	return <span className="st-hidden">{children}</span>;
}

/** A named part that opens in place. Uncontrolled unless `open` and `onToggle` are given. */
export function Section({
	title,
	meta,
	open,
	defaultOpen = false,
	onToggle,
	children
}: {
	title: ReactNode;
	meta?: ReactNode;
	open?: boolean;
	defaultOpen?: boolean;
	onToggle?: (open: boolean) => void;
	children: ReactNode;
}) {
	const id = useId();
	const [own, setOwn] = useState(defaultOpen);
	const shown = open ?? own;
	return (
		<section className="st-section">
			<h2>
				<button
					type="button"
					aria-expanded={shown}
					aria-controls={id}
					onClick={() => {
						setOwn(!shown);
						onToggle?.(!shown);
					}}
				>
					<span>
						{title} {meta !== undefined && <span className="st-mute st-section-meta">{meta}</span>}
					</span>
				</button>
			</h2>
			<div id={id} className="st-section-body" hidden={!shown}>
				{shown && children}
			</div>
		</section>
	);
}
