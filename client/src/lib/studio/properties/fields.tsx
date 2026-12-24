// The position and size fields that widgets, groups and containers share.
import type { ComponentProps } from 'react';
import type { AlignH, AlignV, Leaf, LayoutNode, Length } from '../../core/layoutTree';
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
export function typedNumber({ value }: HTMLInputElement, min = -Infinity): number | null {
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
