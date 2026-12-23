// One setting from a widget's config schema, drawn as the control its kind asks for.
import type { ReactNode } from 'react';
import { resolveUsageLayout } from '../../core/aiUsageSettings';
import type { WidgetInstance } from '../../core/layoutTree';
import { normalizeMacro } from '../../core/macro';
import { exprRefs, templateRefs } from '../../core/textTemplate';
import type { ConfigField } from '../../core/widget';
import ColorField from '../../widgets/ColorField';
import MacroEditor from '../../widgets/MacroEditor';
import MonitorSourcesEditor from '../../widgets/meters/MonitorSourcesEditor';
import Select, { type SelectOption } from '../../widgets/Select';
import UsageProvidersEditor from '../../widgets/UsageProvidersEditor';
import { Action, Field, Input, Label, Switch, TextArea } from '../kit';
import { differs } from './dirty';
import { optionLabel, sentence, textOf } from './text';

type Device = { id: string; name: string };
export type ConfigContext = {
	dirty: Set<string>;
	showHelp: boolean;
	sensors: string[];
	/** Home Assistant entities for the action editor. */
	entities: string[];
	/** Choices known only at run time, by catalog name. */
	catalogs: Record<string, { none: string; items: Device[] }>;
	defaultOf: (field: ConfigField) => unknown;
	/** `typed`: one key press of many, so the edits fold into one undo step. */
	setConfig: (key: string, value: unknown, typed?: boolean) => void;
};

/** The sensors a formula reads. One that is not in the catalog is marked, as it may be a typo. */
function FormulaSensors({ sensors, known }: { sensors: string[]; known: string[] }) {
	return (
		<span data-refs>
			Reads{' '}
			{sensors.map((id, i) => (
				<span key={id} data-unknown={!known.includes(id) || undefined}>
					{i > 0 && ', '}
					{id}
					{!known.includes(id) && ' (not found)'}
				</span>
			))}
		</span>
	);
}

export default function ConfigFieldRow({
	widget,
	field,
	context
}: {
	widget: WidgetInstance;
	field: ConfigField;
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

	const row = (control: ReactNode, extra?: { stack?: boolean; note?: ReactNode }) => (
		<Field
			label={label}
			dirty={dirty}
			stack={extra?.stack}
			help={
				(extra?.note || (showHelp && help)) && (
					<>
						{extra?.note} {showHelp && help}
					</>
				)
			}
		>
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
			case 'monitorSources':
				return block(
					<MonitorSourcesEditor
						value={text}
						monitor={textOf(widget.config.monitor)}
						onChange={(spec) => setConfig(key, spec || undefined)}
					/>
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
						value={text}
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
			case 'expr': {
				const refs = field.result === 'text' ? templateRefs(text) : exprRefs(text);
				return row(
					<TextArea
						code
						rows={2}
						aria-label={field.label}
						value={text}
						placeholder={field.result === 'text' ? 'text + {expression}' : 'expression'}
						onInput={(e) => typed(e.currentTarget.value)}
					/>,
					{
						stack: true,
						note: refs.length > 0 && <FormulaSensors sensors={refs} known={context.sensors} />
					}
				);
			}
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
