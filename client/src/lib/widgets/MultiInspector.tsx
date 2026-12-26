// The properties column for two or more selected widgets: the settings they share (written to all of
// them at once), alignment, sizing and bulk actions. Presentational: canvas/multiSelect.ts merges the
// fields, and PropertiesPanel applies each change as one undo step.
import type { AlignEdge, DistributeAxis } from '../core/align';
import { Action, Field, Head, Input, Item, MoreMenu, Note, Switch } from '../studio/kit';
import Part from '../studio/properties/Part';
import { typedNumber } from '../studio/properties/fields';
import { optionLabel, sentence, textOf } from '../studio/properties/text';
import '../studio/properties/properties.css';
import type { MergedField, BasisSummary } from './canvas/multiSelect';
import type { LayoutOp } from './ops';
import Select from './Select';

// Only free-placed widgets can be aligned; a container places the others.
const ALIGN: { edge: AlignEdge; text: string; label: string }[] = [
	{ edge: 'left', text: 'Left', label: 'Align left' },
	{ edge: 'centre', text: 'Center', label: 'Align centres' },
	{ edge: 'right', text: 'Right', label: 'Align right' },
	{ edge: 'top', text: 'Top', label: 'Align top' },
	{ edge: 'middle', text: 'Middle', label: 'Align middles' },
	{ edge: 'bottom', text: 'Bottom', label: 'Align bottom' }
];
const DISTRIBUTE: { axis: DistributeAxis; text: string; label: string }[] = [
	{ axis: 'horizontal', text: 'Space across', label: 'Distribute horizontally' },
	{ axis: 'vertical', text: 'Space down', label: 'Distribute vertically' }
];

type Props = {
	canSaveSelection?: boolean;
	onArrange?: () => void;
	items: { id: string; label: string }[]; // every selected node (click to focus just it)
	fields: MergedField[]; // config fields shared across the selected WIDGETS
	basis: BasisSummary | null; // shared sizing of the selected flow leaves, or null if not all flow
	onFocus: (id: string) => void;
	onPatchConfig: (key: string, value: unknown) => void;
	onSetBasis: (basis: 'fixed' | 'content' | 'grow') => void;
	onDelete: () => void;
	docked?: boolean;
	// The selected FLOATING widget ids: 2 or more can be aligned, 3 or more spaced out.
	floatingIds?: string[];
	onOp?: (op: LayoutOp) => void;
};

// Lists and trees have their own editors, one widget at a time: a text box would overwrite them.
const STRUCTURED = new Set([
	'macro',
	'monitorSources',
	'place',
	'usageProviders',
	'readings',
	'launcher',
	'icon'
]);
const MIXED = { value: '', label: 'Mixed' };

function SharedField({
	merged: { field, value, mixed },
	onPatch
}: {
	merged: MergedField;
	onPatch: (key: string, value: unknown) => void;
}) {
	const { key, label } = field;
	const shown = mixed ? '' : textOf(value);
	return (
		<Field label={sentence(label)} help={mixed && field.kind === 'toggle' && 'Mixed'}>
			{field.kind === 'toggle' ? (
				<Switch
					aria-label={label}
					ref={(el) => {
						if (el) el.indeterminate = mixed;
					}}
					checked={!mixed && !!value}
					onChange={(e) => onPatch(key, e.currentTarget.checked)}
				/>
			) : field.kind === 'select' ? (
				<Select
					value={shown}
					options={[
						...(mixed ? [MIXED] : []),
						...field.options.map((o) => ({ value: o, label: optionLabel(o) }))
					]}
					onChange={(v) => onPatch(key, v)}
					aria-label={label}
				/>
			) : (
				<Input
					type={field.kind === 'number' ? 'number' : 'text'}
					aria-label={label}
					value={shown}
					placeholder={mixed ? 'Mixed' : undefined}
					onInput={(e) => {
						if (field.kind !== 'number') return onPatch(key, e.currentTarget.value);
						const number = typedNumber(e.currentTarget);
						if (number !== null) onPatch(key, number);
					}}
				/>
			)}
		</Field>
	);
}

export default function MultiInspector({
	canSaveSelection = false,
	onArrange,
	items,
	fields,
	basis,
	onFocus,
	onPatchConfig,
	onSetBasis,
	onDelete,
	docked = false,
	floatingIds = [],
	onOp
}: Props) {
	const canAlign = floatingIds.length >= 2;
	const shared = fields.filter((merged) => !STRUCTURED.has(merged.field.kind));
	return (
		<section
			aria-label="Properties"
			className={['st', 'st-props', 'inspector', docked && 'docked'].filter(Boolean).join(' ')}
		>
			<Head title={`${items.length} selected`}>
				<MoreMenu
					name="Selection actions"
					items={[
						{
							label: 'Duplicate',
							onSelect: () => onOp?.({ op: 'duplicate', ids: items.map((item) => item.id) })
						},
						!!onArrange && { label: 'Arrange…', onSelect: onArrange },
						{
							label: 'Save to My widgets',
							disabled: !canSaveSelection,
							title: canSaveSelection
								? 'Save these items as one reusable widget'
								: 'Select floating widgets or items in the same container',
							onSelect: () =>
								onOp?.({ op: 'saveSelectionWidget', ids: items.map((item) => item.id) })
						},
						{ label: `Remove ${items.length}`, danger: true, onSelect: onDelete }
					]}
				/>
			</Head>
			<div className="st-scroll">
				{shared.length > 0 ? (
					shared.map((merged) => (
						<SharedField key={merged.field.key} merged={merged} onPatch={onPatchConfig} />
					))
				) : (
					<Note>These have no settings in common.</Note>
				)}
				{(canAlign || basis) && (
					<Part title="Position" startOpen>
						{canAlign && (
							<div className="st-align" role="group" aria-label="Align">
								{ALIGN.map(({ edge, text, label }) => (
									<Action
										key={edge}
										tone="quiet"
										aria-label={label}
										onClick={() => onOp?.({ op: 'alignSelected', ids: floatingIds, edge })}
									>
										{text}
									</Action>
								))}
							</div>
						)}
						{floatingIds.length >= 3 && (
							<div className="st-tabs" role="group" aria-label="Distribute">
								{DISTRIBUTE.map(({ axis, text, label }) => (
									<Action
										key={axis}
										tone="quiet"
										aria-label={label}
										onClick={() => onOp?.({ op: 'distributeSelected', ids: floatingIds, axis })}
									>
										{text}
									</Action>
								))}
							</div>
						)}
						{basis && (
							<Field label="Size">
								<Select
									value={basis === 'mixed' ? '' : basis}
									options={[
										...(basis === 'mixed' ? [MIXED] : []),
										{ value: 'fixed', label: 'Fixed' },
										{ value: 'content', label: 'Fit content' },
										{ value: 'grow', label: 'Fill' }
									]}
									onChange={(v) => onSetBasis(v as 'fixed' | 'content' | 'grow')}
									aria-label="size along the row / column"
								/>
							</Field>
						)}
					</Part>
				)}
				<Part title="Selection" startOpen>
					{items.map((it) => (
						<Item key={it.id} name={sentence(it.label)} onClick={() => onFocus(it.id)} />
					))}
				</Part>
			</div>
		</section>
	);
}
