// The macOS menu bar as an agent edits it: lists that replace what is there, checked before anything is
// saved. Pure. The tool is studio_menu_bar in llm/studioTools.ts.
import { didYouMean } from './closest';
import { agentUnitRefusal, sanitizeAssistantConfig } from './llm';
import {
	DEFAULT_MENU_BAR_LOOK,
	MAX_MENU_BAR_ITEMS,
	MAX_MENU_BAR_WIDGETS,
	MAX_SEPARATOR,
	MENU_BAR_FONTS,
	MENU_BAR_ICONS,
	MENU_BAR_PANEL,
	MENU_BAR_TEXT,
	MENU_BAR_WEIGHTS,
	MENU_BAR_WIDGETS,
	panelFit,
	type MenuBarConfig,
	type MenuBarLook,
	type MenuBarWidget
} from './menuBar';
import { themeNamed } from './studioTheme';
import { createWidget, type ReadSensor } from './widget';

type Data = Record<string, unknown>;
const record = (value: unknown): value is Data =>
	typeof value === 'object' && value !== null && !Array.isArray(value);
const FIELDS = ['enabled', 'items', 'widgets', 'look'];
const MAX_IMAGE_SOURCE = 200_000;
const values = (choices: readonly { value: string }[]) => choices.map(({ value }) => value);

/** The menu bar after `request`. A new `look.image` is still the agent's own text (menuBarImageFrom). Throws with every problem found, and nothing half-valid gets through. */
/** What an agent is told in place of the icon's image. */
export const IMAGE_SET = 'set';

export function editMenuBar(
	now: MenuBarConfig,
	request: Data,
	read?: ReadSensor,
	userThemes: string[] = []
): MenuBarConfig {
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

	const restyled = (value: unknown): MenuBarLook => {
		if (!record(value)) {
			errors.push('"look" must be an object');
			return now.look;
		}
		known(value, Object.keys(DEFAULT_MENU_BAR_LOOK), 'look');
		const next = { ...now.look, ...value } as Record<keyof MenuBarLook, unknown>;
		// How a reading of the menu bar says there is an image: sent back, it changes nothing.
		if (value.image === IMAGE_SET) next.image = now.look.image;
		else if (value.image) {
			if (
				typeof value.image !== 'string' ||
				value.image.length > MAX_IMAGE_SOURCE ||
				!/^\s*<(svg|\?xml)\b|^data:image\//.test(value.image)
			)
				errors.push('look.image must be SVG code or a data:image/… URL, up to 200 kB');
			if (!('icon' in value)) next.icon = 'custom';
		}
		const oneOf = (key: 'icon' | 'font' | 'weight', names: string[]) => {
			if (!names.includes(next[key] as string))
				errors.push(
					`look.${key} "${String(next[key])}" is not known.${didYouMean(String(next[key]), names)} Use: ${names.join(', ')}`
				);
		};
		const within = (key: 'size' | 'width', { min, max }: { min: number; max: number }) => {
			const size = next[key];
			if (!(typeof size === 'number' && size >= min && size <= max))
				errors.push(`look.${key} must be from ${min} to ${max}`);
		};

		oneOf('icon', values(MENU_BAR_ICONS));
		if (next.icon === 'custom' && !next.image) errors.push('look.icon "custom" needs look.image');
		oneOf('font', values(MENU_BAR_FONTS));
		oneOf('weight', values(MENU_BAR_WEIGHTS));
		if (next.size !== 0) within('size', MENU_BAR_TEXT);
		within('width', MENU_BAR_PANEL);
		if (typeof next.tint !== 'boolean') errors.push('look.tint must be true or false');
		if (typeof next.separator !== 'string' || [...next.separator].length > MAX_SEPARATOR)
			errors.push(`look.separator must be text of at most ${MAX_SEPARATOR} characters`);
		if ('theme' in value) {
			try {
				next.theme = themeNamed(String(value.theme), userThemes);
			} catch (err) {
				errors.push((err as Error).message);
			}
		}
		return next as MenuBarLook;
	};

	known(request, FIELDS, 'The menu bar');
	const { enabled = now.enabled } = request;
	if (typeof enabled !== 'boolean') errors.push('"enabled" must be true or false');
	const next = {
		enabled: enabled === true,
		items: 'items' in request ? list('items', MAX_MENU_BAR_ITEMS).map(item) : now.items,
		widgets:
			'widgets' in request ? list('widgets', MAX_MENU_BAR_WIDGETS).flatMap(widget) : now.widgets,
		look: 'look' in request ? restyled(request.look) : now.look
	};
	if (errors.length) throw new Error(`Nothing was changed:\n${errors.join('\n')}`);
	return next;
}
