// One setting from a widget's config schema, drawn as the control its kind asks for.
import type { ReactNode } from 'react';
import { resolveUsageLayout } from '../../core/aiUsageSettings';
import type { WidgetInstance } from '../../core/layoutTree';
import { normalizeMacro } from '../../core/macro';
import { parsePlace, placeText } from '../../core/weatherPlace';
import type { ConfigField } from '../../core/widget';
import ColorField from '../../widgets/ColorField';
import MacroEditor from '../../widgets/MacroEditor';
import PlaceSearch from '../../widgets/plugins/PlaceSearch';
import MonitorSourcesEditor from '../../widgets/meters/MonitorSourcesEditor';
import Select, { type SelectOption } from '../../widgets/Select';
import UsageProvidersEditor from '../../widgets/UsageProvidersEditor';
import { Action, Field, Input, Label, Switch, TextArea } from '../kit';
import { differs } from './dirty';
import IconField from './IconField';
import FormulaRow, { type Formula } from './FormulaRow';
import LauncherEditor from './LauncherEditor';
import ReadingsEditor from './ReadingsEditor';
import SensorsEditor from './SensorsEditor';
import { optionLabel, sentence, textOf } from './text';

type Device = { id: string; name: string };
export type ConfigContext = {
	dirty: Set<string>;
	showHelp: boolean;
	sensors: string[];
	/** The same sensors with their names, for pickers. */
	sensorChoices: SelectOption[];
	/** Home Assistant entities for the action editor. */
	entities: string[];
	/** Choices known only at run time, by catalog name. */
	catalogs: Record<string, { none: string; items: Device[] }>;
	defaultOf: (field: ConfigField) => unknown;
	/** `typed`: one key press of many, so the edits fold into one undo step. */
	setConfig: (key: string, value: unknown, typed?: boolean) => void;
};

export default function ConfigFieldRow({
	widget,
	field,
	formula,
	context
}: {
	widget: WidgetInstance;
	field: ConfigField;
	/** A formula that can stand in for this setting. */
	formula?: Formula;
	context: ConfigContext;
}) {
	const { setConfig, showHelp } = context;
	const { key } = field;
	const value = widget.config[key];
	const text = textOf(value);
	const fallback = context.defaultOf(field);
	const dirty = context.dirty.has('config.' + key);
	const label = sentence(field.label);
	const help = sentence([field.help, field.details].filter(Boolean).join(' '));
	const canReset = fallback !== undefined && differs(value ?? fallback, fallback);

	const explained = showHelp && help;

	const row = (control: ReactNode, extra?: { stack?: boolean }) =>
		formula ? (
			<FormulaRow
				label={label}
				name={field.label}
				dirty={dirty}
				formula={formula}
				config={widget.config}
				context={context}
				help={explained}
			>
				{control}
			</FormulaRow>
		) : (
			<Field label={label} dirty={dirty} stack={extra?.stack} help={explained}>
				{control}
			</Field>
		);
	// An editor with several controls of its own: a named group, not one labelled control.
	const block = (editor: ReactNode) => (
		<div role="group" aria-label={field.label}>
			<Label>
				{label}
				{dirty && ' •'}
			</Label>
			{editor}
			{showHelp && help && <p className="st-prop-help">{help}</p>}
		</div>
	);
	const typed = (next: string) => setConfig(key, next || undefined, true);

	function control(): ReactNode {
		switch (field.kind) {
			case 'usageProviders':
				return block(
					<UsageProvidersEditor
						value={value}
						defaults={widget.config}
						onChange={(next) => setConfig(key, next)}
					/>
				);
			case 'macro':
				return block(
					<MacroEditor
						value={normalizeMacro(value)}
						onChange={(next) => setConfig(key, next)}
						entities={context.entities}
					/>
				);
			case 'readings':
				return block(
					<ReadingsEditor
						value={value}
						options={context.sensorChoices}
						onChange={(next, typed) => setConfig(key, next, typed)}
					/>
				);
			case 'launcher':
				return block(
					<LauncherEditor value={value} onChange={(next, typed) => setConfig(key, next, typed)} />
				);
			case 'sensors':
				return block(
					<SensorsEditor
						value={text}
						max={field.max}
						options={context.sensorChoices}
						onChange={(next) => setConfig(key, next)}
					/>
				);
			case 'monitorSources':
				return block(
					<MonitorSourcesEditor
						value={text}
						monitor={textOf(widget.config.monitor)}
						onChange={(spec) => setConfig(key, spec || undefined)}
					/>
				);
			case 'place':
				return (
					<PlaceSearch
						key={text}
						chosen={parsePlace(value)?.name ?? text}
						onPick={(place) => setConfig(key, placeText(place))}
					/>
				);
			case 'icon':
				return row(
					<IconField label={field.label} value={text} onChange={(next) => setConfig(key, next)} />
				);
			case 'toggle':
				return row(
					<Switch
						aria-label={field.label}
						checked={!!value}
						onChange={(e) => setConfig(key, e.currentTarget.checked)}
					/>
				);
			case 'color':
				return row(
					<ColorField
						value={text}
						placeholder={textOf(fallback) || 'From theme'}
						ariaLabel={field.label}
						clearTitle="Clear (use the default)"
						onChange={(next) => setConfig(key, next || undefined)}
					/>
				);
			case 'number':
				return row(
					<Input
						type="number"
						aria-label={field.label}
						min={field.min}
						max={field.max}
						step={field.step ?? 'any'}
						value={text}
						placeholder={textOf(fallback)}
						onInput={(e) =>
							setConfig(
								key,
								e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value),
								true
							)
						}
					/>
				);
			case 'select': {
				const catalog = field.catalog ? context.catalogs[field.catalog] : undefined;
				const options: SelectOption[] = catalog
					? [
							{ value: '', label: catalog.none },
							...catalog.items.map((item) => ({ value: item.id, label: item.name }))
						]
					: field.options.map((o) => ({ value: o, label: optionLabel(o) }));
				return row(
					<Select
						value={
							widget.type === 'aiusage' && key === 'layout'
								? resolveUsageLayout(widget.config)
								: text
						}
						defaultValue={textOf(fallback) || undefined}
						options={options}
						placeholder="Default"
						onChange={(next) => setConfig(key, next)}
						aria-label={field.label}
					/>
				);
			}
			/* v8 ignore next 2 -- FormulaRow draws these, with the setting they replace. */
			case 'expr':
				return null;
			case 'text':
				return field.multiline
					? row(
							<TextArea
								code
								rows={6}
								aria-label={field.label}
								value={text}
								onInput={(e) => typed(e.currentTarget.value)}
							/>,
							{ stack: true }
						)
					: row(
							<Input
								aria-label={field.label}
								value={text}
								onInput={(e) => typed(e.currentTarget.value)}
							/>
						);
		}
	}

	return (
		<div className="st-prop" title={help || undefined}>
			{control()}
			{canReset && (
				<span className="st-prop-reset">
					<Action
						tone="quiet"
						title="Reset to default"
						aria-label={`Reset ${field.label}`}
						onClick={() => setConfig(key, fallback)}
					>
						Reset
					</Action>
				</span>
			)}
		</div>
	);
}
