import type { ReactNode } from 'react';
import {
	MAX_GRID_TRACKS,
	normalizeGridTrackCount,
	validGridTrackCount
} from '../../core/gridDimensions';
import type { Align, Container, Justify, Rect } from '../../core/layoutTree';
import BoxField from '../../widgets/BoxField';
import { containerAlignControls } from '../../widgets/canvas/alignControls';
import { clampSpacing, maxGap, maxPad } from '../../widgets/canvas/spacingGuard';
import ConditionEditor from '../../widgets/ConditionEditor';
import Select from '../../widgets/Select';
import { Action, Actions, Field, Switch } from '../kit';
import CodeSection, { type Code } from './CodeSection';
import { NumberField, SizeFields, type OnOp } from './fields';
import Part from './Part';
import { sentence } from './text';

export default function ContainerProperties({
	container,
	dirty,
	box,
	isGridCell,
	sensors,
	code,
	arrange,
	onAddInside,
	onOp
}: {
	container: Container;
	dirty: Set<string>;
	/** The solved box: spacing larger than it would squeeze the content out of existence. */
	box: Rect | null;
	isGridCell: boolean;
	sensors: string[];
	code: Code;
	arrange: ReactNode;
	onAddInside: () => void;
	onOp: OnOp;
}) {
	const { id } = container;
	const patch = (change: Partial<Container>) => onOp({ op: 'patchContainer', id, patch: change });
	const gapMax = maxGap(box);

	const track = (label: string, key: 'cols' | 'rows') => (
		<NumberField
			label={label}
			dirty={dirty.has(key)}
			min="1"
			max={MAX_GRID_TRACKS}
			step="1"
			value={normalizeGridTrackCount(container[key])}
			onInput={({ valueAsNumber }) => {
				if (validGridTrackCount(valueAsNumber)) patch({ [key]: valueAsNumber });
			}}
		/>
	);
	const cell = (label: string, key: 'cellW' | 'cellH' | 'aspect', placeholder: string) => (
		<NumberField
			label={label}
			dirty={dirty.has(key)}
			step={key === 'aspect' ? '0.01' : undefined}
			value={container[key] ?? ''}
			placeholder={placeholder}
			onInput={(input) => patch({ [key]: Number(input.value) || undefined })}
		/>
	);

	return (
		<>
			<Field label="Kind" dirty={dirty.has('kind')}>
				<Select
					value={container.kind}
					options={[
						{ value: 'row', label: 'Row' },
						{ value: 'col', label: 'Column' },
						{ value: 'grid', label: 'Grid' }
					]}
					onChange={(kind) => patch({ kind: kind as Container['kind'] })}
					aria-label="kind"
				/>
			</Field>
			{container.kind === 'grid' && (
				<>
					{track('Columns', 'cols')}
					{track('Rows', 'rows')}
				</>
			)}
			{/* A step of 2 follows the canvas spacing scale; any typed value still works. */}
			<NumberField
				label="Gap"
				dirty={dirty.has('gap')}
				max={gapMax}
				step="2"
				value={container.gap ?? 0}
				onInput={(input) => patch({ gap: clampSpacing(Number(input.value), gapMax) })}
			/>
			<BoxField
				label="Padding"
				value={container.pad}
				max={maxPad(box)}
				dirty={dirty.has('pad')}
				onChange={(pad) => patch({ pad })}
			/>
			{containerAlignControls(container).map((control) => (
				<Field
					key={control.axis}
					label={control.axis === 'cell' ? 'Align cells' : control.label}
					dirty={dirty.has(control.field)}
				>
					<Select
						value={control.value}
						options={control.options.map((o) => ({ value: o.value, label: sentence(o.label) }))}
						onChange={(v) =>
							patch(control.field === 'align' ? { align: v as Align } : { justify: v as Justify })
						}
						aria-label={control.label}
					/>
				</Field>
			))}
			<Field label="Overlap" dirty={dirty.has('overlap')}>
				<Switch
					aria-label="Overlap children"
					title="Stack all children in the same place"
					checked={!!container.overlap}
					onChange={(e) => patch({ overlap: e.currentTarget.checked || undefined })}
				/>
			</Field>
			<Part title="Position" startOpen>
				<SizeFields
					label="container size in parent"
					basis={container.basis}
					dirty={dirty.has('basis')}
					onMode={(mode) =>
						patch({ basis: mode === 'grow' ? { fr: 1 } : mode === 'fixed' ? 100 : undefined })
					}
					onLength={(basis) => patch({ basis })}
				/>
				<BoxField
					label="Margin"
					value={container.margin}
					dirty={dirty.has('margin')}
					onChange={(margin) => patch({ margin })}
				/>
				{isGridCell && (
					<>
						{cell('Cell width', 'cellW', 'Flexible')}
						{cell('Cell height', 'cellH', 'Flexible')}
						{cell('Cell ratio', 'aspect', 'Width / height')}
					</>
				)}
			</Part>
			<Part title="Visibility" meta={container.condition ? 'conditional' : undefined}>
				<ConditionEditor
					value={container.condition}
					sensors={sensors}
					dirty={dirty.has('condition')}
					onChange={(condition) => patch({ condition })}
				/>
			</Part>
			<CodeSection code={code} />
			<Actions>
				<Action onClick={onAddInside}>Add inside</Action>
				{!!(container.colFr?.length || container.rowFr?.length) && (
					<Action
						tone="quiet"
						title="Undo dragged column and row sizes"
						onClick={() => onOp({ op: 'distributeEvenly', containerId: id })}
					>
						Even out cells
					</Action>
				)}
				<Action tone="quiet" onClick={() => onOp({ op: 'makeWidget', id })}>
					Save to My widgets
				</Action>
				{arrange}
				<Action tone="danger" onClick={() => onOp({ op: 'remove', id })}>
					Remove
				</Action>
			</Actions>
		</>
	);
}
