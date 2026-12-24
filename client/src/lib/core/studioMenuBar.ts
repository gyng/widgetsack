// The macOS menu bar as an agent edits it: lists that replace what is there, checked before anything is
// saved. Pure. The tool is studio_menu_bar in llm/studioTools.ts.
import { didYouMean } from './closest';
import { agentUnitRefusal, sanitizeAssistantConfig } from './llm';
import {
	MAX_MENU_BAR_ITEMS,
	MAX_MENU_BAR_WIDGETS,
	MENU_BAR_WIDGETS,
	panelFit,
	type MenuBarConfig,
	type MenuBarWidget
} from './menuBar';
import { createWidget, type ReadSensor } from './widget';

type Data = Record<string, unknown>;
const record = (value: unknown): value is Data =>
	typeof value === 'object' && value !== null && !Array.isArray(value);
const FIELDS = ['enabled', 'items', 'widgets'];

/** The menu bar after `request`. Throws with every problem found, and nothing half-valid gets through. */
export function editMenuBar(now: MenuBarConfig, request: Data, read?: ReadSensor): MenuBarConfig {
	const errors: string[] = [];
	const known = (value: Data, names: string[], at: string) => {
		for (const key of Object.keys(value))
			if (!names.includes(key))
				errors.push(`${at} has no field "${key}".${didYouMean(key, names)}`);
	};
	const list = (name: 'items' | 'widgets', most: number): Data[] => {
		const value = request[name];
		if (!Array.isArray(value) || value.length > most || !value.every(record)) {
			errors.push(`"${name}" must be a list of at most ${most} objects`);
			return [];
		}
		return value;
	};
	const item = (value: Data, i: number) => {
		const at = `items[${i}]`;
		known(value, ['sensor', 'label'], at);
		const { sensor, label = '' } = value;
		if (typeof sensor !== 'string' || !sensor) errors.push(`${at}.sensor must be a sensor id`);
		if (typeof label !== 'string') errors.push(`${at}.label must be text`);
		return { sensor: String(sensor), label: String(label) };
	};
	const widget = (value: Data, i: number): MenuBarWidget[] => {
		const at = `widgets[${i}]`;
		known(value, ['type', 'config', 'sensor', 'height'], at);
		const type = String(value.type);
		if (!MENU_BAR_WIDGETS.has(type)) {
			const types = [...MENU_BAR_WIDGETS];
			errors.push(
				`${at}.type "${type}" does not fit the panel.${didYouMean(type, types)} Types: ${types.join(', ')}`
			);
			return [];
		}
		const { config, errors: refused } = sanitizeAssistantConfig(type, value.config);
		errors.push(...refused.map((why) => `${at}: ${why}`));
		const unit = createWidget(type, at);
		const unsafe = agentUnitRefusal({ ...unit, config: { ...unit.config, ...config } });
		if (unsafe) errors.push(`${at}: ${unsafe}`);
		const { sensor, height } = value;
		if (sensor !== undefined && typeof sensor !== 'string')
			errors.push(`${at}.sensor must be a sensor id`);
		if (height !== undefined && !(typeof height === 'number' && height >= 16 && height <= 1000))
			errors.push(`${at}.height must be from 16 to 1000`);
		const next: MenuBarWidget = {
			type,
			config,
			height: Number(height ?? unit.rect.h),
			...(sensor ? { sensor: String(sensor) } : {})
		};
		return [{ ...next, height: panelFit(next, read) ?? next.height }];
	};

	known(request, FIELDS, 'The menu bar');
	const { enabled = now.enabled } = request;
	if (typeof enabled !== 'boolean') errors.push('"enabled" must be true or false');
	const next = {
		enabled: enabled === true,
		items: 'items' in request ? list('items', MAX_MENU_BAR_ITEMS).map(item) : now.items,
		widgets:
			'widgets' in request ? list('widgets', MAX_MENU_BAR_WIDGETS).flatMap(widget) : now.widgets
	};
	if (errors.length) throw new Error(`Nothing was changed:\n${errors.join('\n')}`);
	return next;
}
