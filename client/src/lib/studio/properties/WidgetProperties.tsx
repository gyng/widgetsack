import { useMemo, type ReactNode } from 'react';
import type { AlignH, AlignV, Length, WidgetInstance } from '../../core/layoutTree';
import { fieldGroups, getMeta, type ConfigField } from '../../core/widget';
import Select, { type SelectOption } from '../../widgets/Select';
import { Action, Actions, Field, TextArea } from '../kit';
import AppearanceFields, { overrideCount } from './AppearanceFields';
import CodeSection, { type Code } from './CodeSection';
import ConfigFieldRow, { type ConfigContext } from './ConfigFieldRow';
import { LeafAlignFields, LeafBoxFields, RectFields, WidgetSizeField, type OnOp } from './fields';
import Part from './Part';
import type { useConfigDraft } from './useConfigDraft';

export type SensorMeta = Record<string, { label?: string; unit?: string }>;

export function sensorOptions(sensors: string[], meta: SensorMeta): SelectOption[] {
	return sensors.map((id) => {
		const { label, unit } = meta[id] ?? {};
		if (!label || label === id) return { value: id, label: id };
		return { value: id, label: unit ? `${label} (${unit})` : label, hint: id };
	});
}

export default function WidgetProperties({
	widget,
	saved,
	fields,
	context,
	sensorMeta,
	placement,
	basis,
	halign,
	valign,
	draft,
	code,
	arrange,
	helpAction,
	onOp
}: {
	widget: WidgetInstance;
	saved: WidgetInstance | null;
	fields: ConfigField[];
	context: Omit<ConfigContext, 'defaultOf' | 'setConfig'>;
	sensorMeta: SensorMeta;
	placement: 'flow' | 'floating' | null;
	basis?: Length;
	halign?: AlignH;
	valign?: AlignV;
	draft: ReturnType<typeof useConfigDraft>;
	code: Code;
	arrange: ReactNode;
	helpAction: ReactNode;
	onOp: OnOp;
}) {
	const { id, sensor } = widget;
	const { dirty, sensors } = context;
	const meta = getMeta(widget.type);
	const options = useMemo(() => sensorOptions(sensors, sensorMeta), [sensors, sensorMeta]);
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
		defaultOf: (field) =>
			field.default !== undefined ? field.default : meta?.defaultConfig?.[field.key],
		setConfig: (key, value, typed) =>
			patch({ config: { ...widget.config, [key]: value } }, typed ? key : undefined)
	};
	const rows = (list: ConfigField[]) =>
		list.map((field) => (
			<ConfigFieldRow key={field.key} widget={widget} field={field} context={rowContext} />
		));
	const groups = fieldGroups(fields, widget.config);
	const all = groups.flatMap((group) => group.fields);
	const formulas = all.filter((field) => field.kind === 'expr');
	const looks = groups
		.filter((group) => group.group === 'Appearance')
		.flatMap((group) => group.fields.filter((field) => field.kind !== 'expr'));
	const own = all.filter((field) => field.kind !== 'expr' && !looks.includes(field));

	return (
		<>
			{/* A widget that reads its own source has no sensor to pick. */}
			{meta?.binds !== 'none' && (
				<Field
					label="Sensor"
					dirty={dirty.has('sensor')}
					help={
						sensor && sensors.length > 0 && !sensors.includes(sensor) ? (
							<span role="status">Unknown sensor. The widget shows – until it appears.</span>
						) : undefined
					}
				>
					<Select
						value={sensor ?? ''}
						options={options}
						onChange={(next) => patch({ sensor: next.trim() || undefined })}
						placeholder="None"
						allowCustom
						commitOn="blur"
						selectAllOnFocus
						aria-label="sensor"
					/>
				</Field>
			)}
			{rows(own)}
			{placement && (
				<Part title="Position" startOpen>
					<RectFields
						free={placement === 'floating'}
						value={(key) => widget.rect[key]}
						dirty={dirty}
						onChange={(key, value) => patch({ rect: { ...widget.rect, [key]: value } })}
					/>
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
			{formulas.length > 0 && <Part title="Formulas">{rows(formulas)}</Part>}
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
			<Actions>
				<Action tone="quiet" onClick={() => onOp({ op: 'makeWidget', id })}>
					Save to My widgets
				</Action>
				{placement === 'floating' && (
					<Action tone="quiet" onClick={() => onOp({ op: 'dock', id })}>
						Snap into layout
					</Action>
				)}
				{placement === 'flow' && (
					<Action tone="quiet" onClick={() => onOp({ op: 'float', id })}>
						Float
					</Action>
				)}
				{arrange}
				<Action
					tone="quiet"
					title="Restore this widget's default settings, CSS and sensor"
					onClick={() => onOp({ op: 'resetWidget', id })}
				>
					Reset
				</Action>
				{helpAction}
				<Action tone="danger" onClick={() => onOp({ op: 'remove', id })}>
					Remove
				</Action>
			</Actions>
		</>
	);
}
