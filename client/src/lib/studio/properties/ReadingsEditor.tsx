// The rows of a Readings widget: a compact list with each row's reading, one of them open for editing.
import { useContext, useMemo, useRef, useState } from 'react';
import {
	addReading,
	drawsCores,
	MAX_READINGS,
	moveReading,
	READING_DISPLAYS,
	READING_FORMATS,
	readingLabel,
	readingRows,
	readingText,
	removeReading,
	updateReading,
	type ReadingDisplay,
	type ReadingRow
} from '../../core/readings';
import type { TelemetryHub } from '../../core/telemetry';
import { useFormulaFields } from '../../formula/useFormula';
import ColorField from '../../widgets/ColorField';
import Select, { type SelectOption } from '../../widgets/Select';
import { TelemetryHubContext } from '../../widgets/telemetryContext';
import { useSensor } from '../../widgets/useSensor';
import { Action, Actions, Field, Input, Item, Label, Note, Switch } from '../kit';
import FormulaRow, { type Formula } from './FormulaRow';

const DISPLAY_NAMES: Record<ReadingDisplay, string> = {
	number: 'Number',
	bar: 'Bar',
	graph: 'Graph',
	cores: 'CPU cores',
	threads: 'CPU threads'
};
const FORMAT_NAMES: Record<string, string> = {
	integer: 'Whole number',
	percent: 'Percent',
	rate: 'Rate',
	'rate-short': 'Short rate',
	bytes: 'Size',
	duration: 'Duration'
};
const FORMULA_FIELD = [{ key: 'formula', result: 'number' as const, target: 'value' }];
const BLANK = ':blank';
/** The kit's "fx" control edits a setting by its key; here that key belongs to a row. */
const FORMULA_SETTING: Formula = {
	kind: 'expr',
	key: 'formula',
	label: 'Formula',
	result: 'number',
	target: 'sensor'
};
const NOTHING: ReadonlySet<string> = new Set();

function FormulaValue({ hub, row }: { hub: TelemetryHub; row: ReadingRow }) {
	const config = useMemo(() => ({ formula: row.formula }), [row.formula]);
	return <>{readingText(row, useFormulaFields(hub, FORMULA_FIELD, config).overrides.value)}</>;
}

function RowValue({ row }: { row: ReadingRow }) {
	const hub = useContext(TelemetryHubContext);
	const { value } = useSensor(hub, row.sensor ?? '', !!row.sensor && !row.formula);
	if (drawsCores(row)) return null;
	if (row.formula && hub) return <FormulaValue hub={hub} row={row} />;
	return <>{readingText(row, value)}</>;
}

const rowName = (row: ReadingRow): string =>
	drawsCores(row) ? DISPLAY_NAMES[row.show] : readingLabel(row) || (row.formula ?? '') || 'New row';

export default function ReadingsEditor({
	value,
	options,
	onChange
}: {
	value: unknown;
	options: SelectOption[];
	/** `typed`: one key press of many, so the edits fold into one undo step. */
	onChange: (rows: ReadingRow[], typed?: boolean) => void;
}) {
	const rows = useMemo(() => readingRows(value), [value]);
	const [open, setOpen] = useState<string | null>(null);
	const [over, setOver] = useState<string | null>(null);
	const dragged = useRef<string | null>(null);

	const add = (choice: string) => {
		const next = addReading(rows, choice);
		const { id } = next[rows.length];
		if (choice === 'cores' || choice === 'threads') next[rows.length] = { id, show: choice };
		else if (choice === BLANK) next[rows.length] = { id, show: 'number' };
		setOpen(id);
		onChange(next);
	};
	const endDrag = () => {
		dragged.current = null;
		setOver(null);
	};
	const from = rows.findIndex(({ id }) => id === dragged.current);

	return (
		<>
			{rows.length === 0 && <Note>No rows yet. Add one below.</Note>}
			<ul className="st-readings" aria-label="Rows">
				{rows.map((row, i) => {
					const name = rowName(row);
					return (
						<li
							key={row.id}
							data-drop={
								over === row.id && from !== i ? (from < i ? 'after' : 'before') : undefined
							}
							onDragOver={(e) => {
								if (dragged.current === null) return;
								e.preventDefault();
								setOver(row.id);
							}}
							onDrop={(e) => {
								if (dragged.current === null) return;
								e.preventDefault();
								if (from !== i) onChange(moveReading(rows, dragged.current, i));
								endDrag();
							}}
						>
							<Item
								name={name}
								meta={<RowValue row={row} />}
								on={open === row.id}
								aria-expanded={open === row.id}
								draggable
								onDragStart={() => {
									dragged.current = row.id;
								}}
								onDragEnd={endDrag}
								onClick={() => setOpen(open === row.id ? null : row.id)}
							/>
							{open === row.id && (
								<div className="st-sub" role="group" aria-label={name}>
									<RowFields
										row={row}
										options={options}
										onPatch={(patch, typed) => onChange(updateReading(rows, row.id, patch), typed)}
									/>
									<Actions>
										<Action
											tone="quiet"
											aria-label="Move row up"
											disabled={i === 0}
											onClick={() => onChange(moveReading(rows, row.id, i - 1))}
										>
											Up
										</Action>
										<Action
											tone="quiet"
											aria-label="Move row down"
											disabled={i === rows.length - 1}
											onClick={() => onChange(moveReading(rows, row.id, i + 1))}
										>
											Down
										</Action>
										<Action
											tone="quiet"
											aria-label="Remove row"
											onClick={() => onChange(removeReading(rows, row.id))}
										>
											Remove
										</Action>
									</Actions>
								</div>
							)}
						</li>
					);
				})}
			</ul>
			<Select
				value=""
				placeholder={rows.length < MAX_READINGS ? 'Add a row…' : `At most ${MAX_READINGS} rows`}
				disabled={rows.length >= MAX_READINGS}
				searchable
				options={[
					{ value: BLANK, label: 'Blank row' },
					{ value: 'cores', label: DISPLAY_NAMES.cores },
					{ value: 'threads', label: DISPLAY_NAMES.threads },
					...options
				]}
				onChange={add}
				aria-label="Add a row"
			/>
		</>
	);
}

function RowFields({
	row,
	options,
	onPatch
}: {
	row: ReadingRow;
	options: SelectOption[];
	onPatch: (patch: Partial<ReadingRow>, typed?: boolean) => void;
}) {
	const cores = drawsCores(row);
	const number = (key: 'min' | 'max' | 'warn' | 'alert', label: string, placeholder: string) => (
		<Field label={label}>
			<Input
				aria-label={label}
				type="number"
				step="any"
				value={row[key] ?? ''}
				placeholder={placeholder}
				onInput={(e) =>
					onPatch(
						{ [key]: e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value) },
						true
					)
				}
			/>
		</Field>
	);
	const text = (key: 'label' | 'unit', label: string, placeholder: string) => (
		<Field label={label}>
			<Input
				aria-label={`Row ${key}`}
				value={row[key] ?? ''}
				placeholder={placeholder}
				onChange={(e) => onPatch({ [key]: e.currentTarget.value || undefined }, true)}
			/>
		</Field>
	);
	const look = (
		<>
			<Field label="Show as">
				<Select
					value={row.show}
					// Only sensors have history to graph.
					options={READING_DISPLAYS.filter((show) => !(row.formula && show === 'graph')).map(
						(show) => ({ value: show, label: DISPLAY_NAMES[show] })
					)}
					onChange={(show) => onPatch({ show: show as ReadingDisplay })}
					aria-label="Show as"
				/>
			</Field>
			{!cores && (
				<>
					<Field label="Format">
						<Select
							value={row.format ?? ''}
							options={[
								{ value: '', label: 'Automatic' },
								...READING_FORMATS.map((format) => ({ value: format, label: FORMAT_NAMES[format] }))
							]}
							onChange={(format) => onPatch({ format: format || undefined })}
							aria-label="Row format"
						/>
					</Field>
					{text('unit', 'Unit', 'Automatic')}
					{row.show !== 'number' && (
						<>
							{number('min', 'Lowest', 'Automatic')}
							{number('max', 'Highest', 'Automatic')}
						</>
					)}
				</>
			)}
			<Field label="Color">
				<ColorField
					value={row.color ?? ''}
					placeholder="From theme"
					ariaLabel="Row color"
					clearTitle="Clear (use the theme's color)"
					onChange={(color) => onPatch({ color: color || undefined })}
				/>
			</Field>
		</>
	);
	// Core charts have nothing to read or to warn about.
	if (cores) return look;
	return (
		<>
			<Label>Source</Label>
			<FormulaRow
				label="Sensor"
				name="row"
				formula={FORMULA_SETTING}
				config={row}
				context={{
					dirty: NOTHING,
					showHelp: false,
					sensors: options.map((option) => option.value),
					setConfig: (key, value, typed) => onPatch({ [key]: value }, typed)
				}}
			>
				<Select
					value={row.sensor ?? ''}
					options={options}
					placeholder="None"
					allowCustom
					commitOn="blur"
					selectAllOnFocus
					onChange={(sensor) => onPatch({ sensor: sensor.trim() || undefined })}
					aria-label="Row sensor"
				/>
			</FormulaRow>
			{text('label', 'Label', readingLabel({ ...row, label: undefined }))}
			<Label>Display</Label>
			{look}
			<Label>Warnings</Label>
			{number('warn', 'Warn at', 'Off')}
			{number('alert', 'Alert at', 'Off')}
			{(row.warn !== undefined || row.alert !== undefined) && (
				<Field label="Warn below">
					<Switch
						aria-label="Warn below"
						checked={!!row.below}
						onChange={(e) => onPatch({ below: e.currentTarget.checked || undefined })}
					/>
				</Field>
			)}
		</>
	);
}
