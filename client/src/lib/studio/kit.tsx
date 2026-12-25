// The Studio kit: the few components every column and page is built from. Presentational only — props
// in, callbacks out. Styling lives in studio.css; a panel that needs a new look adds it there.
import {
	useId,
	useRef,
	useState,
	type ComponentProps,
	type CSSProperties,
	type PointerEvent as ReactPointerEvent,
	type ReactNode
} from 'react';
import { flushSync } from 'react-dom';
import type { Rect } from '../core/layout';
import { useMenuFocus } from '../widgets/canvas/useMenuFocus';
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

type ChoiceOption<T extends string> = {
	value: T;
	name: string;
	title: string;
	/** A 14 px picture of it, as squares: x, y, width, height. */
	picture: readonly (readonly [number, number, number, number])[];
};

/** One of a few that changes how the whole canvas works: a solid pill. The filled part springs over
 * to the chosen one, its front edge ahead of its back. */
export function Choice<T extends string>({
	label,
	options,
	value,
	onChange
}: {
	label: string;
	options: readonly ChoiceOption<T>[];
	value: T;
	onChange: (value: T) => void;
}) {
	const at = options.findIndex((option) => option.value === value);
	const [last, setLast] = useState({ at, toRight: true });
	if (last.at !== at) setLast({ at, toRight: at > last.at });
	return (
		<div
			className="st-choice"
			role="group"
			aria-label={label}
			data-to={last.toRight ? 'right' : 'left'}
			style={{ '--at': at, '--of': options.length } as CSSProperties}
		>
			{options.map((option) => (
				<button
					key={option.value}
					type="button"
					aria-pressed={option.value === value}
					title={option.title}
					onClick={() => option.value === value || onChange(option.value)}
				>
					<svg viewBox="0 0 14 14" aria-hidden="true">
						{option.picture.map(([x, y, width, height]) => (
							<rect key={`${x} ${y}`} x={x} y={y} width={width} height={height} rx="1" />
						))}
					</svg>
					{option.name}
				</button>
			))}
		</div>
	);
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

/** Two views of one page, as words under its title. The page draws the one that is chosen. */
export function Views<T extends string>({
	label,
	options,
	value,
	onChange
}: {
	label: string;
	options: readonly { value: T; name: string }[];
	value: T;
	onChange: (value: T) => void;
}) {
	return (
		<div className="st-views" role="group" aria-label={label}>
			{options.map((option) => (
				<button
					key={option.value}
					type="button"
					aria-pressed={option.value === value}
					onClick={() => onChange(option.value)}
				>
					{option.name}
				</button>
			))}
		</div>
	);
}

/** Bold name above a run of rows. `large` when the rows are sections with names of their own. */
export function Label({ size, children }: { size?: 'large'; children: ReactNode }) {
	return (
		<h2 className="st-label" data-size={size}>
			{children}
		</h2>
	);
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

/** Something is under way: pixels that light up in turn beside what it is. */
export function Busy({ children }: { children: ReactNode }) {
	return (
		<p className="st-note st-busy" role="status">
			<span className="st-pixels" aria-hidden>
				{Array.from({ length: 9 }, (_, i) => (
					<i key={i} style={{ animationDelay: `${((i % 3) + Math.floor(i / 3)) * 0.1}s` }} />
				))}
			</span>
			<span>{children}</span>
		</p>
	);
}

/** Loads something, and names it. Shows only after a moment, so that a quick load does not flash. */
export function Loading({ children }: { children: string }) {
	return (
		<div className="st-loading">
			<Busy>Loading {children}…</Busy>
		</div>
	);
}

/** Shows text in full on hover, but only where it is cut off. */
export function showIfCut({ currentTarget: el }: { currentTarget: HTMLElement }) {
	if (el.scrollWidth > el.clientWidth) el.title = el.textContent!;
	else el.removeAttribute('title');
}

/** One full-width list row: a main button, an optional quiet value, and actions shown on hover. */
export function Item({
	name,
	meta,
	on,
	quiet,
	indent,
	actions,
	thumb,
	picture,
	help,
	...rest
}: Omit<ComponentProps<'button'>, 'name'> & {
	name: ReactNode;
	meta?: ReactNode;
	on?: boolean;
	quiet?: boolean;
	indent?: number;
	actions?: ReactNode;
	/** A small picture at the right edge. */
	thumb?: ReactNode;
	/** A small picture before the name. */
	picture?: ReactNode;
	/** What it is, in a line under the name. */
	help?: string;
}) {
	const id = useId();
	return (
		<div
			className="st-item"
			data-on={on}
			data-quiet={quiet}
			data-indent={indent || undefined}
			data-picture={picture ? true : undefined}
		>
			<button
				type="button"
				className="st-item-main"
				{...(help && { 'aria-labelledby': `${id}n`, 'aria-describedby': `${id}h` })}
				{...rest}
			>
				{picture}
				<span className="st-item-name" onMouseEnter={showIfCut}>
					{help ? <span id={`${id}n`}>{name}</span> : name}
					{help && (
						<span id={`${id}h`} className="st-item-help">
							{help}
						</span>
					)}
				</span>
				{meta !== undefined && (
					<span className="st-item-meta" onMouseEnter={showIfCut}>
						{meta}
					</span>
				)}
			</button>
			{actions && <span className="st-item-actions">{actions}</span>}
			{thumb}
		</div>
	);
}

/** One setting: name on the left, control on the right. `stack` puts a wide control underneath. */
export type MenuItem = {
	label: string;
	title?: string;
	danger?: boolean;
	disabled?: boolean;
	onSelect: () => void;
};

/** The less common actions of a column, behind one word on the right of its title. */
export function MoreMenu({ name, items }: { name: string; items: (MenuItem | false)[] }) {
	const [at, setAt] = useState<{ top: number; right: number } | null>(null);
	const ref = useRef<HTMLDivElement>(null);
	const close = () => setAt(null);
	const { onKeyDown } = useMenuFocus(ref, at !== null, close);
	return (
		<>
			<Action
				tone="quiet"
				aria-haspopup="menu"
				aria-expanded={at !== null}
				onClick={(e) => {
					const box = e.currentTarget.getBoundingClientRect();
					setAt({ top: box.bottom + 4, right: window.innerWidth - box.right });
				}}
			>
				More
			</Action>
			{at && (
				<>
					<div className="st-backdrop" onClick={close} />
					<div
						ref={ref}
						className="st-menu"
						role="menu"
						aria-label={name}
						tabIndex={-1}
						style={at}
						onKeyDown={(e) => {
							onKeyDown(e);
							// Escape closes the menu, not the selection behind it.
							e.stopPropagation();
							e.nativeEvent.stopImmediatePropagation();
						}}
					>
						{items.map(
							(item) =>
								item && (
									<button
										key={item.label}
										type="button"
										role="menuitem"
										title={item.title}
										disabled={item.disabled}
										className={item.danger ? 'rm' : undefined}
										onClick={() => {
											// Closed first, so that a dialog returns focus to the button.
											flushSync(close);
											item.onSelect();
										}}
									>
										{item.label}
									</button>
								)
						)}
					</div>
				</>
			)}
		</>
	);
}

const SCRUB_PX = 4;
/** Lets a drag across a number's name change the number: one step per few px, ten with Shift. */
function useScrub() {
	const drag = useRef<{ input: HTMLInputElement; x: number; from: number; moved: boolean } | null>(
		null
	);
	return {
		onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
			const input = e.currentTarget
				.closest('label')
				?.querySelector<HTMLInputElement>('input[type="number"]');
			if (!input || input.disabled || e.button !== 0) return;
			drag.current = {
				input,
				x: e.clientX,
				from: Number(input.value || input.placeholder) || 0,
				moved: false
			};
			e.currentTarget.setPointerCapture(e.pointerId);
		},
		onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
			const d = drag.current;
			if (!d) return;
			const steps = Math.trunc((e.clientX - d.x) / SCRUB_PX);
			if (!steps && !d.moved) return;
			d.moved = true;
			const step = Number(d.input.step) || 1;
			const { min, max } = d.input;
			let next = d.from + steps * step * (e.shiftKey ? 10 : 1);
			if (min !== '') next = Math.max(Number(min), next);
			if (max !== '') next = Math.min(Number(max), next);
			// Through the element, so the field's own handler sees it as typing.
			const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
			set.call(d.input, `${Number(next.toFixed(4))}`);
			d.input.dispatchEvent(new Event('input', { bubbles: true }));
		},
		onPointerUp: () => {
			if (!drag.current?.moved) drag.current = null;
		},
		onPointerCancel: () => {
			drag.current = null;
		},
		// The click after a drag would move focus into the field.
		onClick: (e: { preventDefault: () => void }) => {
			if (drag.current?.moved) e.preventDefault();
			drag.current = null;
		}
	};
}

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
	const scrub = useScrub();
	return (
		<label className="st-field" data-dirty={dirty} data-stack={stack}>
			<span {...scrub}>{label}</span>
			{children}
			{help && <span className="st-help">{help}</span>}
		</label>
	);
}

export function Input({ code, ...rest }: ComponentProps<'input'> & { code?: boolean }) {
	const props = { className: 'st-input', 'data-code': code, spellCheck: false, ...rest };
	return rest.type === 'number' ? <NumberInput {...props} /> : <input type="text" {...props} />;
}

/** Keeps what is being typed until focus leaves: an empty field or a lone minus is not a number yet. */
function NumberInput({ value, onInput, onBlur, ...rest }: ComponentProps<'input'>) {
	const [draft, setDraft] = useState<{ text: string; over: unknown } | null>(null);
	const typing =
		draft && (value === draft.over || (draft.text !== '' && Number(draft.text) === Number(value)));
	return (
		<input
			{...rest}
			value={typing ? draft.text : value}
			onInput={(e) => {
				if (value !== undefined && document.activeElement === e.currentTarget)
					setDraft({ text: e.currentTarget.value, over: value });
				onInput?.(e);
			}}
			onBlur={(e) => {
				setDraft(null);
				onBlur?.(e);
			}}
		/>
	);
}

export function TextArea({ code, ...rest }: ComponentProps<'textarea'> & { code?: boolean }) {
	return <textarea className="st-input" data-code={code} spellCheck={false} {...rest} />;
}

/** A short field with its name inside it (x, y, w, h). Put two in a `Pair`. */
export function InsetInput({ label, ...rest }: ComponentProps<'input'> & { label: string }) {
	const scrub = useScrub();
	return (
		<label className="st-inset" data-word={label.length > 2 || undefined}>
			<span {...scrub}>{label}</span>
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

/** A small monitor, for the picture of a choice. Draw on 64 by 40. */
export function ScreenPicture({ children }: { children?: ReactNode }) {
	const clip = useId();
	return (
		<svg viewBox="0 0 64 40" fill="currentColor">
			<clipPath id={clip}>
				<rect width="64" height="40" rx="4" />
			</clipPath>
			<g clipPath={`url(#${clip})`}>{children}</g>
			<rect x="0.5" y="0.5" width="63" height="39" rx="3.5" fill="none" stroke="currentColor" />
		</svg>
	);
}

/** Where the widgets of a layout are (core/layoutPicture.ts). */
export const LayoutPicture = ({ rects }: { rects: readonly Rect[] }) => (
	<span className="st-layout-picture" aria-hidden="true">
		<ScreenPicture>
			{rects.map(({ x, y, w, h }, i) => (
				<rect key={i} x={x} y={y} width={w} height={h} rx="1" />
			))}
		</ScreenPicture>
	</span>
);

/** One of a few that each need a picture and a line of explanation. */
export function Radios<T extends string>({
	label,
	options,
	value,
	onChange
}: {
	label: string;
	options: readonly { value: T; label: string; help: string; picture: ReactNode }[];
	value: T;
	onChange: (value: T) => void;
}) {
	const name = useId();
	return (
		<fieldset className="st-radios">
			<legend>{label}</legend>
			{options.map((option) => (
				<label key={option.value}>
					<input
						type="radio"
						name={name}
						aria-label={option.label}
						aria-describedby={`${name}-${option.value}`}
						checked={option.value === value}
						onChange={() => onChange(option.value)}
					/>
					<span className="st-radio-picture" aria-hidden="true">
						{option.picture}
					</span>
					<span>{option.label}</span>
					<span className="st-help" id={`${name}-${option.value}`}>
						{option.help}
					</span>
				</label>
			))}
		</fieldset>
	);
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
