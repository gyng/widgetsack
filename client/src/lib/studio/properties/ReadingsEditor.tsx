// The readings of a widget: a compact list with what each one says now, one of them open for editing.
import { t } from '../../core/i18n';
import { useContext, useMemo, useState } from 'react';
import {
	addReading,
	drawsCores,
	MAX_READINGS,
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
import { moveItem } from '../../core/reorder';
import type { TelemetryHub } from '../../core/telemetry';
import { useFormulaFields } from '../../formula/useFormula';
import ColorField from '../../widgets/ColorField';
import Select, { type SelectOption } from '../../widgets/Select';
import { TelemetryHubContext } from '../../widgets/telemetryContext';
import { useSensor } from '../../widgets/useSensor';
import { Field, Input, Label, Note, Switch } from '../kit';
import FormulaRow, { type Formula } from './FormulaRow';
import ReorderList from './ReorderList';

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
/** The kit's "fx" control edits a setting by its key; here that key belongs to a reading. */
const FORMULA_SETTING: Formula = {
	kind: 'expr',
	key: 'formula',
	label: 'Formula',
	result: 'number',
	target: 'sensor'
};
type Only = 'sensor' | 'named';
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
	drawsCores(row)
		? DISPLAY_NAMES[row.show]
		: readingLabel(row) || (row.formula ?? '') || 'New reading';

export default function ReadingsEditor({
	value,
	options,
	only,
	max = MAX_READINGS,
	onChange
}: {
	value: unknown;
	options: SelectOption[];
	/** Offer less, for something with one look for all of them: just sensors, or sensors with a label. */
	only?: Only;
	max?: number;
	/** `typed`: one key press of many, so the edits fold into one undo step. */
	onChange: (rows: ReadingRow[], typed?: boolean) => void;
}) {
	const rows = useMemo(() => readingRows(value), [value]);
	const [open, setOpen] = useState<string | null>(null);

	const add = (choice: string) => {
		const next = addReading(rows, choice);
		const { id } = next[rows.length];
		if (choice === 'cores' || choice === 'threads') next[rows.length] = { id, show: choice };
		else if (choice === BLANK) next[rows.length] = { id, show: 'number' };
		setOpen(id);
		onChange(next);
	};
	const adding = only === 'sensor' ? 'Add a sensor…' : 'Add a reading…';
	const noun = only === 'sensor' ? t('sensor') : t('reading');
	const used = new Set(only === 'sensor' ? rows.map(({ sensor }) => sensor) : []);

	return (
		<>
			{rows.length === 0 && (
				<Note>
					{only === 'sensor' ? 'No sensors yet. Add one below.' : 'No readings yet. Add one below.'}
				</Note>
			)}
			<ReorderList
				label={only === 'sensor' ? 'Sensors' : 'Readings'}
				noun={noun}
				items={rows.map((row) => ({
					id: row.id,
					name: rowName(row),
					meta: <RowValue row={row} />
				}))}
				open={open}
				onOpen={setOpen}
				onMove={(id, index) => onChange(moveItem(rows, id, index))}
				onRemove={(id) => onChange(removeReading(rows, id))}
			>
				{(id) => (
					<RowFields
						row={rows.find((row) => row.id === id)!}
						only={only}
						options={options}
						onPatch={(patch, typed) => onChange(updateReading(rows, id, patch), typed)}
					/>
				)}
			</ReorderList>
			<Select
				value=""
				placeholder={
					rows.length < max
						? adding
						: only === 'sensor'
							? `At most ${max} sensors`
							: `At most ${max} readings`
				}
				disabled={rows.length >= max}
				searchable
				options={
					only
						? options.filter((option) => !used.has(option.value))
						: [
								{ value: BLANK, label: 'Blank reading' },
								{ value: 'cores', label: DISPLAY_NAMES.cores },
								{ value: 'threads', label: DISPLAY_NAMES.threads },
								...options
							]
				}
				onChange={add}
				aria-label={adding.replace('…', '')}
			/>
		</>
	);
}

function RowFields({
	row,
	options,
	only,
	onPatch
}: {
	row: ReadingRow;
	only?: Only;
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
				aria-label={`Reading ${key}`}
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
							aria-label="Reading format"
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
					ariaLabel="Reading color"
					clearTitle="Clear (use the theme's color)"
					onChange={(color) => onPatch({ color: color || undefined })}
				/>
			</Field>
		</>
	);
	const sensor = (
		<Select
			value={row.sensor ?? ''}
			options={options}
			placeholder="None"
			allowCustom
			commitOn="blur"
			selectAllOnFocus
			onChange={(sensor) => onPatch({ sensor: sensor.trim() || undefined })}
			aria-label={only ? 'Sensor' : 'Reading sensor'}
		/>
	);
	if (only)
		return (
			<>
				<Field label="Sensor">{sensor}</Field>
				{only === 'named' && text('label', 'Label', 'None')}
			</>
		);
	// Core charts have nothing to read or to warn about.
	if (cores) return look;
	return (
		<>
			<Label>Source</Label>
			<FormulaRow
				label="Sensor"
				name="reading"
				formula={FORMULA_SETTING}
				config={row}
				context={{
					dirty: NOTHING,
					showHelp: false,
					sensors: options.map((option) => option.value),
					setConfig: (key, value, typed) => onPatch({ [key]: value }, typed)
				}}
			>
				{sensor}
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
