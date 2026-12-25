// The position and size fields that widgets, groups and containers share.
import { useCallback, useEffect, useRef, type ComponentProps, type FormEvent } from 'react';
import { insideCells, MAX_CELL_GAP, MAX_COLS, rectOf, spanOf, type Cells } from '../../core/cells';
import type { Rect } from '../../core/layout';
import type { AlignH, AlignV, GridSpec, Leaf, LayoutNode, Length } from '../../core/layoutTree';
import BoxField from '../../widgets/BoxField';
import { LEAF_H_OPTIONS, LEAF_V_OPTIONS } from '../../widgets/canvas/alignControls';
import type { LayoutOp } from '../../widgets/ops';
import Select from '../../widgets/Select';
import { Field, Input, InsetInput, Pair } from '../kit';
import { sentence } from './text';

export type OnOp = (op: LayoutOp) => void;
type RectKey = 'x' | 'y' | 'w' | 'h';
export type Sizing = 'fit' | 'grow' | 'fixed';

const isFr = (basis?: Length): boolean => typeof basis === 'object' && 'fr' in basis;

/** The number in a field, no less than `min`. Null while it is empty or half typed. */
export function typedNumber({ value }: { value: string }, min = -Infinity): number | null {
	return value.trim() === '' || !Number.isFinite(Number(value))
		? null
		: Math.max(min, Number(value));
}

export function NumberField({
	label,
	dirty,
	onInput,
	...rest
}: Omit<ComponentProps<'input'>, 'onInput'> & {
	label: string;
	dirty?: boolean;
	onInput: (input: HTMLInputElement) => void;
}) {
	return (
		<Field label={label} dirty={dirty}>
			<Input type="number" min="0" {...rest} onInput={(e) => onInput(e.currentTarget)} />
		</Field>
	);
}

/** Handlers for a number that moves other widgets: one being typed counts when it is finished, as the 1 of
 * 12 would already squeeze everything into one column. Arrows and dragging the label count at once. */
function useFinished(commit: (typed: { value: string }) => void) {
	const typed = useRef<string | null>(null);
	const latest = useRef(commit);
	useEffect(() => {
		latest.current = commit;
	});
	const finish = useCallback(() => {
		const value = typed.current;
		typed.current = null;
		if (value !== null) latest.current({ value });
	}, []);
	// Selecting something else can take the field away before it loses focus.
	useEffect(() => finish, [finish]);
	return {
		onInput: (e: FormEvent<HTMLInputElement>) => {
			typed.current = e.currentTarget.value;
			if (!(e.nativeEvent as InputEvent).inputType) finish();
		},
		onBlur: finish,
		onKeyDown: (e: { key: string; metaKey: boolean; ctrlKey: boolean }) => {
			// Saving with the keyboard takes the number as it is.
			if (e.key === 'Enter' || (e.key === 's' && (e.metaKey || e.ctrlKey))) finish();
		}
	};
}

type FinishedProps = {
	label: string;
	min: number;
	max?: number;
	value: number;
	onChange: (value: number) => void;
};
function useFinishedNumber({ min, max = Infinity, value, onChange }: FinishedProps) {
	return useFinished((typed) => {
		const next = typedNumber(typed, min);
		const whole = next === null ? value : Math.min(max, Math.round(next));
		if (whole !== value) onChange(whole);
	});
}

function CellField(props: FinishedProps) {
	const { label, min, value } = props;
	return (
		<InsetInput label={label} type="number" min={min} value={value} {...useFinishedNumber(props)} />
	);
}

function GridField(props: FinishedProps) {
	const { label, min, max, value } = props;
	return (
		<Field label={label}>
			<Input type="number" min={min} max={max} value={value} {...useFinishedNumber(props)} />
		</Field>
	);
}

const CELL_KEYS = [
	['column', 'col', 1],
	['row', 'row', 1],
	['wide', 'w', 0],
	['high', 'h', 0]
] as const;

/** In grid mode: the cells a floating widget takes, counted from 1. */
export function CellFields({
	rect,
	cells,
	onChange
}: {
	rect: Rect;
	cells: Cells;
	onChange: (rect: Rect) => void;
}) {
	const span = spanOf(rect, cells);
	return (
		<Pair>
			{CELL_KEYS.map(([label, key, first]) => (
				<CellField
					key={key}
					label={label}
					min={1}
					value={span[key] + first}
					onChange={(next) =>
						onChange(rectOf(insideCells({ ...span, [key]: next - first }, cells), cells))
					}
				/>
			))}
		</Pair>
	);
}

/** The cells themselves, while nothing is selected. */
export function GridFields({
	grid,
	onChange
}: {
	grid: GridSpec;
	onChange: (grid: GridSpec) => void;
}) {
	const field = (label: string, key: keyof GridSpec, min: number, max: number) => (
		<GridField
			label={label}
			min={min}
			max={max}
			value={grid[key]}
			onChange={(next) => onChange({ ...grid, [key]: next })}
		/>
	);
	return (
		<>
			{field('Columns', 'cols', 1, MAX_COLS)}
			{field('Gap', 'gap', 0, MAX_CELL_GAP)}
		</>
	);
}

/** x/y/w/h, or only w/h for a widget that its container places. */
export function RectFields({
	free,
	value,
	dirty,
	onChange
}: {
	free: boolean;
	value: (key: RectKey) => number;
	dirty?: Set<string>;
	onChange: (key: RectKey, value: number) => void;
}) {
	const keys: RectKey[] = free ? ['x', 'y', 'w', 'h'] : ['w', 'h'];
	return (
		<Pair>
			{keys.map((key) => (
				<InsetInput
					key={key}
					label={key}
					type="number"
					data-dirty={dirty?.has('rect.' + key)}
					value={value(key)}
					onInput={(e) => {
						const next = typedNumber(e.currentTarget, key === 'w' || key === 'h' ? 1 : undefined);
						if (next !== null) onChange(key, next);
					}}
				/>
			))}
		</Pair>
	);
}

/** How a node takes space along its row or column. A number is a fixed length. */
export function SizeFields({
	label,
	basis,
	dirty,
	onMode,
	onLength
}: {
	label: string;
	basis?: Length;
	dirty?: boolean;
	onMode: (mode: Sizing) => void;
	onLength: (px: number) => void;
}) {
	return (
		<>
			<Field label="Size" dirty={dirty}>
				<Select
					value={isFr(basis) ? 'grow' : typeof basis === 'number' ? 'fixed' : 'fit'}
					options={[
						{ value: 'fit', label: 'Fit content' },
						{ value: 'grow', label: 'Fill' },
						{ value: 'fixed', label: 'Fixed' }
					]}
					onChange={(mode) => onMode(mode as Sizing)}
					aria-label={label}
				/>
			</Field>
			{typeof basis === 'number' && (
				<NumberField
					label="Length (px)"
					value={basis}
					onInput={(input) => {
						const px = typedNumber(input, 0);
						if (px !== null) onLength(px);
					}}
				/>
			)}
		</>
	);
}

/** A widget's size along its row or column. Unlike a group, it keeps its own w/h when nothing is set. */
export function WidgetSizeField({ id, basis, onOp }: { id: string; basis?: Length; onOp: OnOp }) {
	return (
		<Field label="Size">
			<Select
				value={isFr(basis) ? 'grow' : basis === 'content' ? 'content' : 'fixed'}
				options={[
					{ value: 'fixed', label: 'Fixed' },
					{ value: 'content', label: 'Fit content' },
					{ value: 'grow', label: 'Fill' }
				]}
				onChange={(mode) =>
					onOp({
						op: 'setBasis',
						id,
						basis: mode === 'grow' ? { fr: 1 } : mode === 'content' ? 'content' : undefined
					})
				}
				aria-label="size along the row / column"
			/>
		</Field>
	);
}

/** Where a widget or group sits inside the space its container gives it. */
export function LeafAlignFields({
	id,
	halign = 'fill',
	valign = 'fill',
	onOp
}: {
	id: string;
	halign?: AlignH;
	valign?: AlignV;
	onOp: OnOp;
}) {
	const options = (list: { value: string; label: string }[]) =>
		list.map((o) => ({ value: o.value, label: sentence(o.label) }));
	return (
		<>
			<Field label="Horizontal">
				<Select
					value={halign}
					options={options(LEAF_H_OPTIONS)}
					onChange={(v) => onOp({ op: 'setLeafAlign', id, halign: v as AlignH, valign })}
					aria-label="horizontal align"
				/>
			</Field>
			<Field label="Vertical">
				<Select
					value={valign}
					options={options(LEAF_V_OPTIONS)}
					onChange={(v) => onOp({ op: 'setLeafAlign', id, halign, valign: v as AlignV })}
					aria-label="vertical align"
				/>
			</Field>
		</>
	);
}

/** Space around and inside a placed widget or group. Both live on its leaf, not on the widget. */
export function LeafBoxFields({
	id,
	node,
	onOp
}: {
	id: string;
	node: LayoutNode | null;
	onOp: OnOp;
}) {
	const leaf = node as Leaf | null;
	return (
		<>
			<BoxField
				label="Margin"
				value={leaf?.margin}
				onChange={(value) => onOp({ op: 'setLeafBox', id, field: 'margin', value })}
			/>
			<BoxField
				label="Padding"
				value={leaf?.pad}
				onChange={(value) => onOp({ op: 'setLeafBox', id, field: 'pad', value })}
			/>
		</>
	);
}
