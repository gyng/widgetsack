import { useContext, useMemo } from 'react';
import { displaySensorValue } from '../../core/sensorList';
import type { TelemetryHub } from '../../core/telemetry';
import { TelemetryHubContext } from '../../widgets/telemetryContext';
import { toReadings } from '../../core/readings';
import type { Cells } from '../../core/cells';
import type { AlignH, AlignV, Length, WidgetInstance } from '../../core/layoutTree';
import { bySubject, relabel, sensorName, sensorSubject, sensorWords } from '../../core/sensorNames';
import { fieldGroups, getMeta, type ConfigField } from '../../core/widget';
import Select, { type SelectOption } from '../../widgets/Select';
import { Action, Actions, Field, Note, TextArea } from '../kit';
import AppearanceFields, { overrideCount } from './AppearanceFields';
import CodeSection, { type Code } from './CodeSection';
import ConfigFieldRow, { type ConfigContext } from './ConfigFieldRow';
import {
	LeafAlignFields,
	LeafBoxFields,
	CellFields,
	RectFields,
	WidgetSizeField,
	type OnOp
} from './fields';
import FormulaRow, { type Formula } from './FormulaRow';
import Part from './Part';
import Reading from './Reading';
import type { useConfigDraft } from './useConfigDraft';

export type SensorMeta = Record<string, { label?: string; unit?: string }>;

/** Sensors to choose from: plain names by subject. Searching also finds their ids. */
export function sensorOptions(
	sensors: string[],
	meta: SensorMeta,
	hub?: TelemetryHub | null
): SelectOption[] {
	return bySubject(sensors, (id) => id).map((id) => {
		const { label, unit } = meta[id] ?? {};
		const group = sensorSubject(id);
		if (label && label !== id)
			return { value: id, label: unit ? `${label} (${unit})` : label, hint: id, group };
		const name = sensorName(id);
		if (!name) return { value: id, label: id, group };
		// Only what some widget already reads has a value: listing a sensor must not start its source.
		const now = () => {
			const value = hub?.sensor(id).getSnapshot().value;
			return value ? displaySensorValue(id, value) : '';
		};
		return { value: id, label: name, hint: id, now, group, words: sensorWords(id) };
	});
}

export default function WidgetProperties({
	widget,
	saved,
	fields,
	context,
	sensorMeta,
	placement,
	cells,
	basis,
	halign,
	valign,
	draft,
	code,
	fixedType,
	onOp
}: {
	widget: WidgetInstance;
	saved: WidgetInstance | null;
	fields: ConfigField[];
	context: Omit<ConfigContext, 'defaultOf' | 'setConfig' | 'sensorChoices'>;
	sensorMeta: SensorMeta;
	placement: 'flow' | 'floating' | null;
	/** Set in grid mode. */
	cells?: Cells | null;
	basis?: Length;
	halign?: AlignH;
	valign?: AlignV;
	draft: ReturnType<typeof useConfigDraft>;
	code: Code;
	/** Options of the shared widget being edited change this one, so it must stay what it is. */
	fixedType?: boolean;
	onOp: OnOp;
}) {
	const { id, sensor } = widget;
	const { dirty, sensors } = context;
	const meta = getMeta(widget.type);
	const hub = useContext(TelemetryHubContext);
	const options = useMemo(
		() => sensorOptions(sensors, sensorMeta, hub),
		[sensors, sensorMeta, hub]
	);
	const patch = (change: Partial<WidgetInstance>, key?: string) =>
		onOp({
			op: 'patchWidget',
			id,
			patch: change,
			// The reducer folds edits that share this key into one undo step.
			...(key ? { coalesce: `patchWidget:${id}:${key}` } : {})
		});
	const rowContext: ConfigContext = {
		...context,
		sensorChoices: options,
		defaultOf: (field) =>
			field.default !== undefined ? field.default : meta?.defaultConfig?.[field.key],
		setConfig: (key, value, typed) =>
			onOp({
				op: 'setConfig',
				id,
				key,
				value,
				...(typed ? { coalesce: `setConfig:${id}:${key}` } : {})
			})
	};
	const groups = fieldGroups(fields, widget.config);
	const all = groups.flatMap((group) => group.fields);
	const formulas = all.filter((field): field is Formula => field.kind === 'expr');
	// A formula shows with the setting it replaces. One for the value itself goes with the sensor.
	const valueFormula = formulas.find((field) => !fields.some((f) => f.key === field.target));
	const rows = (list: ConfigField[]) =>
		list.map((field) => (
			<ConfigFieldRow
				key={field.key}
				widget={widget}
				field={field}
				formula={formulas.find((formula) => formula.target === field.key)}
				context={rowContext}
			/>
		));
	const looks = groups
		.filter((group) => group.group === 'Appearance')
		.flatMap((group) => group.fields.filter((field) => field.kind !== 'expr'));
	const own = all.filter((field) => field.kind !== 'expr' && !looks.includes(field));

	const readings = toReadings(widget);

	return (
		<>
			{/* A widget that reads its own source has no sensor to pick. */}
			{meta?.binds !== 'none' && (
				<FormulaRow
					label="Sensor"
					name="value"
					dirty={dirty.has('sensor')}
					formula={valueFormula}
					config={widget.config}
					context={rowContext}
					help={
						sensor &&
						(sensors.length > 0 && !sensors.includes(sensor) ? (
							<span role="status">Unknown sensor. The widget shows – until it appears.</span>
						) : (
							<Reading sensor={sensor} />
						))
					}
				>
					<Select
						value={sensor ?? ''}
						options={options}
						onChange={(next) => {
							const to = next.trim() || undefined;
							const from = { sensor: meta?.defaultSensor, config: meta?.defaultConfig };
							const nameOf = (id: string) => sensorMeta[id]?.label ?? sensorName(id) ?? id;
							const named = to ? relabel(widget, to, from, nameOf) : {};
							patch({
								sensor: to,
								...(Object.keys(named).length ? { config: { ...widget.config, ...named } } : {})
							});
						}}
						menuMinWidth={320}
						placeholder="None"
						allowCustom
						commitOn="blur"
						selectAllOnFocus
						aria-label="sensor"
					/>
				</FormulaRow>
			)}
			{rows(own)}
			{readings && (
				<>
					<Actions>
						<Action
							disabled={fixedType}
							title="Turn this into a Readings widget with the same look, to add, reorder and change its rows"
							onClick={() => patch({ type: readings.type, config: readings.config })}
						>
							Edit readings
						</Action>
					</Actions>
					{fixedType && (
						<Note>Rows can’t be edited here: this shared widget has options that change them.</Note>
					)}
				</>
			)}
			{placement && (
				<Part title="Position" startOpen>
					{cells && placement === 'floating' && widget.type !== 'zone' ? (
						<CellFields
							key={widget.id}
							rect={widget.rect}
							cells={cells}
							onChange={(rect) => patch({ rect }, 'rect.cells')}
						/>
					) : (
						<RectFields
							free={placement === 'floating'}
							value={(key) => widget.rect[key]}
							dirty={dirty}
							onChange={(key, value) =>
								patch({ rect: { ...widget.rect, [key]: value } }, `rect.${key}`)
							}
						/>
					)}
					{placement === 'flow' && (
						<>
							<WidgetSizeField id={id} basis={basis} onOp={onOp} />
							<LeafAlignFields id={id} halign={halign} valign={valign} onOp={onOp} />
						</>
					)}
				</Part>
			)}
			<Part title="Appearance" meta={overrideCount(widget)}>
				{rows(looks)}
				{placement === 'flow' && <LeafBoxFields id={id} node={code.node} onOp={onOp} />}
				<AppearanceFields
					unit={widget}
					saved={saved}
					cssDirty={dirty.has('css')}
					cssLabel="widget css"
					onCss={(css) => patch({ css })}
					onOp={onOp}
				/>
			</Part>
			<CodeSection code={code}>
				<Field
					label="Config (JSON)"
					stack
					dirty={[...dirty].some((key) => key.startsWith('config.'))}
				>
					<TextArea
						code
						rows={6}
						aria-label="Config (JSON)"
						aria-invalid={draft.error}
						value={draft.text}
						onChange={(e) => draft.edit(e.currentTarget.value)}
						onBlur={draft.commit}
					/>
				</Field>
			</CodeSection>
		</>
	);
}
