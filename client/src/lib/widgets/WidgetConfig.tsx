// The settings of a widget that is not in a layout: one in the menu bar's panel or in the tray.
import { panelConfig } from '../core/menuBar';
import { fieldGroups, getMeta } from '../core/widget';
import ConfigFieldRow from '../studio/properties/ConfigFieldRow';
import type { SelectOption } from './Select';

const NOTHING = new Set<string>();

export default function WidgetConfig({
	id,
	type,
	config,
	sensors = [],
	skip,
	onChange
}: {
	id: string;
	type: string;
	config: Record<string, unknown>;
	sensors?: SelectOption[];
	/** A setting that makes no sense here. */
	skip?: string;
	onChange: (config: Record<string, unknown>) => void;
}) {
	const meta = getMeta(type);
	const full = panelConfig({ type, config, height: 0 });
	return fieldGroups(meta?.configFields ?? [], full)
		.flatMap((group) => group.fields)
		.filter((field) => field.kind !== 'expr' && field.key !== skip)
		.map((field) => (
			<ConfigFieldRow
				key={field.key}
				widget={{ id, type, rect: { x: 0, y: 0, w: 0, h: 0 }, config: full }}
				field={field}
				context={{
					dirty: NOTHING,
					showHelp: false,
					sensors: sensors.map(({ value }) => value),
					sensorChoices: sensors,
					entities: [],
					catalogs: {},
					defaultOf: ({ key, default: fallback }) => fallback ?? meta!.defaultConfig?.[key],
					setConfig: (key, value) => onChange({ ...config, [key]: value })
				}}
			/>
		));
}
